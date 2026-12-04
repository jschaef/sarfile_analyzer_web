"""Who is logged in: one state with the Streamlit app
(sarfile_analyzer_ng's presence.py, $UPLOAD_DIR/config/presence.sqlite)."""

import time

import presence
import pytest
import sql_stuff
from conftest import login

API = "/api/v2"


@pytest.fixture(scope="module")
def user():
    sql_stuff.add_userdata("presence-user", "secret-1", "user")
    return "presence-user"


def user_token(client, username, password="secret-1"):
    response = client.post(f"{API}/token", json={"username": username, "password": password})
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def sessions_of(client, auth, username):
    response = client.get(f"{API}/admin/sessions", headers=auth)
    assert response.status_code == 200, response.text
    return [s for s in response.json()["sessions"] if s["username"] == username]


def test_login_shows_up_as_web_session(client, auth, user):
    user_token(client, user)
    found = sessions_of(client, auth, user)
    assert found and all(s["source"] == "web" for s in found)
    entry = found[0]
    assert entry["login_at"].endswith("Z") and entry["last_seen"].endswith("Z")
    assert set(entry) == {"username", "source", "login_at", "last_seen"}  # no token id


def test_window_is_the_admin_setting(client, auth):
    body = client.get(f"{API}/admin/sessions", headers=auth).json()
    assert body["minutes"] == 15
    names = [s["name"] for s in client.get(f"{API}/admin/settings", headers=auth).json()["settings"]]
    assert "active_session_minutes" in names


def test_logout_removes_the_session(client, auth):
    sql_stuff.add_userdata("presence-logout", "secret-1", "user")
    headers = user_token(client, "presence-logout")
    assert sessions_of(client, auth, "presence-logout")
    assert client.post(f"{API}/logout", headers=headers).status_code == 200
    assert sessions_of(client, auth, "presence-logout") == []


def test_using_a_token_counts_as_activity(client, auth):
    sql_stuff.add_userdata("presence-active", "secret-1", "user")
    headers = user_token(client, "presence-active")
    # forget the session without revoking the token, as if it had gone idle
    for key in [k for k in presence._written if "web-" in k[1]]:
        presence.end(key[1])
    assert sessions_of(client, auth, "presence-active") == []
    assert client.get(f"{API}/users/me", headers=headers).status_code == 200
    assert sessions_of(client, auth, "presence-active")


def test_streamlit_sessions_are_listed_too(client, auth):
    presence.touch("streamlit-test", "presence-streamlit", presence.STREAMLIT)
    try:
        found = sessions_of(client, auth, "presence-streamlit")
        assert [s["source"] for s in found] == ["streamlit"]
    finally:
        presence.end("streamlit-test")


def test_idle_sessions_drop_out(client, auth):
    idle = time.time() - 16 * 60
    presence.touch("streamlit-idle", "presence-idle", presence.STREAMLIT, now=idle)
    try:
        assert sessions_of(client, auth, "presence-idle") == []
    finally:
        presence.end("streamlit-idle")


def test_only_admins(client, user):
    headers = user_token(client, user)
    assert client.get(f"{API}/admin/sessions", headers=headers).status_code == 403
    assert client.get(f"{API}/admin/sessions").status_code == 401


def test_admin_login_is_listed(client):
    headers = login(client)
    assert sessions_of(client, headers, "admin")
