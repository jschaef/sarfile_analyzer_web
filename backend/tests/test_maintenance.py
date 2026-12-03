"""Maintenance notice: one state with the Streamlit app and /api/v1
(sarfile_analyzer_ng's maintenance.py, $UPLOAD_DIR/config/maintenance.json)."""

import datetime as dt
import json

import maintenance
import pytest
import sql_stuff
from conftest import login

API = "/api/v2"


def iso(value: dt.datetime) -> str:
    return value.isoformat()


def now() -> dt.datetime:
    return dt.datetime.now(dt.timezone.utc)


@pytest.fixture(autouse=True)
def no_maintenance():
    # the other tests log in, so never leave a maintenance behind
    maintenance.clear()
    yield
    maintenance.clear()


@pytest.fixture(scope="module")
def user():
    sql_stuff.add_userdata("maint-user", "secret-1", "user")
    return "maint-user"


def token(client, username, password="secret-1"):
    return client.post(f"{API}/token", json={"username": username, "password": password})


def put(client, auth, **body):
    return client.put(f"{API}/admin/maintenance", headers=auth, json=body)


def active(client, auth, block_logins=True, message="OS update"):
    response = put(
        client, auth, message=message, start=iso(now() - dt.timedelta(minutes=5)),
        end=iso(now() + dt.timedelta(hours=1)), block_logins=block_logins,
    )
    assert response.status_code == 200, response.text
    return response.json()["maintenance"]


def test_status_is_public_and_empty_by_default(client):
    assert client.get(f"{API}/maintenance").json() == {"maintenance": None}


def test_admin_endpoints_need_an_admin(client, user):
    headers = {"Authorization": f"Bearer {token(client, user).json()['access_token']}"}
    start, end = now() + dt.timedelta(hours=1), now() + dt.timedelta(hours=2)
    assert client.get(f"{API}/admin/maintenance", headers=headers).status_code == 403
    assert put(client, headers, message="x", start=iso(start), end=iso(end)).status_code == 403
    assert client.delete(f"{API}/admin/maintenance", headers=headers).status_code == 403
    assert client.get(f"{API}/admin/maintenance").status_code == 401


def test_scheduled_maintenance_is_announced_in_utc(client, auth, user):
    response = put(
        client, auth, message="  OS update  ", start="2030-01-01T10:00:00+01:00",
        end="2030-01-01T12:00:00+01:00", block_logins=True,
    )
    assert response.status_code == 200, response.text
    body = client.get(f"{API}/maintenance").json()["maintenance"]
    assert body["message"] == "OS update"
    assert (body["start"], body["end"]) == ("2030-01-01T09:00:00Z", "2030-01-01T11:00:00Z")
    assert body["phase"] == "scheduled"
    assert body["block_logins"] is True and body["logins_blocked"] is False
    assert body["updated_by"] == "admin"
    # not yet running: everybody may log in
    assert token(client, user).status_code == 200


@pytest.mark.parametrize(
    "start, end, error",
    [
        ("2030-01-01T10:00:00", "2030-01-01T12:00:00Z", "time zone"),
        ("2030-01-01T12:00:00Z", "2030-01-01T10:00:00Z", "after the start"),
        ("2020-01-01T10:00:00Z", "2020-01-01T12:00:00Z", "in the future"),
        ("tomorrow", "2030-01-01T12:00:00Z", "ISO 8601"),
    ],
)
def test_invalid_times_are_refused(client, auth, start, end, error):
    response = put(client, auth, message="x", start=start, end=end)
    assert response.status_code == 400
    assert error in response.json()["detail"]
    assert client.get(f"{API}/maintenance").json() == {"maintenance": None}


def test_empty_message_is_refused(client, auth):
    response = put(client, auth, message="   ", start="2030-01-01T10:00:00Z", end="2030-01-01T12:00:00Z")
    assert response.status_code == 400


def test_blocked_login_explains_why_and_until_when(client, auth, user):
    body = active(client, auth)
    assert body["phase"] == "active" and body["logins_blocked"] is True
    response = token(client, user)
    assert response.status_code == 503
    assert "OS update" in response.json()["detail"]
    assert "until" in response.json()["detail"]
    assert 0 < int(response.headers["Retry-After"]) <= 3600
    # a wrong password stays a wrong password
    assert token(client, user, "wrong").status_code == 401


def test_admins_may_log_in_during_maintenance(client, auth):
    active(client, auth)
    login(client)


def test_existing_sessions_keep_working(client, auth, user):
    headers = {"Authorization": f"Bearer {token(client, user).json()['access_token']}"}
    active(client, auth)
    assert client.get(f"{API}/users/me", headers=headers).status_code == 200


def test_signup_is_blocked_during_maintenance(client, auth):
    active(client, auth)
    response = client.post(f"{API}/signup", json={"username": "maint-new", "password": "secret-1"})
    assert response.status_code == 503
    assert "maint-new" not in sql_stuff.view_all_users(kind="list")


def test_maintenance_without_block_allows_logins(client, auth, user):
    body = active(client, auth, block_logins=False)
    assert body["logins_blocked"] is False
    assert token(client, user).status_code == 200


def test_a_change_from_streamlit_or_api_v1_shows_at_once(client, auth, user):
    # the other processes write the same file through the same module
    maintenance.save("from Streamlit", now() - dt.timedelta(minutes=1), now() + dt.timedelta(hours=1), True)
    assert client.get(f"{API}/maintenance").json()["maintenance"]["message"] == "from Streamlit"
    assert token(client, user).status_code == 503


def test_over_is_hidden_but_admins_see_it(client, auth, user):
    active(client, auth)
    path = maintenance.path()
    with open(path) as handle:
        stored = json.load(handle)
    stored["start"], stored["end"] = iso(now() - dt.timedelta(hours=2)), iso(now() - dt.timedelta(seconds=1))
    with open(path, "w") as handle:
        json.dump(stored, handle)
    assert client.get(f"{API}/maintenance").json() == {"maintenance": None}
    assert client.get(f"{API}/admin/maintenance", headers=auth).json()["maintenance"]["phase"] == "over"
    assert token(client, user).status_code == 200


def test_delete(client, auth):
    active(client, auth)
    assert client.delete(f"{API}/admin/maintenance", headers=auth).json() == {"deleted": True}
    assert client.get(f"{API}/maintenance").json() == {"maintenance": None}
    assert client.delete(f"{API}/admin/maintenance", headers=auth).json() == {"deleted": False}
