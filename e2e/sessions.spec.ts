import { expect, test, type Page } from "@playwright/test";
import { login, USER } from "./helpers";

// Next keeps left routes hidden in the DOM (Activity): only the visible one
const rowOf = (page: Page, user: string) =>
  page.getByTestId("session-row").filter({ visible: true }).and(page.locator(`[data-user="${user}"]`));

// Admin > Active Sessions (shared with the Streamlit app): who is logged in
// right now. Writes data.db (a signup) and UPLOAD_DIR/config: run it against
// the API started by playwright.config.ts, never a production one.
test.describe.serial("active sessions", () => {
  const name = `e2e-sess-${Date.now().toString(36)}`;
  let admin: Page;

  test.beforeAll(async ({ browser }) => {
    admin = await browser.newPage();
    await login(admin);
    const signup = await admin.request.post("/api/v2/signup", { data: { username: name, password: "sess-pw" } });
    expect(signup.status()).toBe(201);
  });

  test.afterAll(async () => {
    await admin?.close();
  });

  test("a logged-in user is listed until the logout", async ({ browser }) => {
    const user = await browser.newPage();
    await user.goto("/login");
    await user.getByLabel("Username").fill(name);
    await user.getByLabel("Password").fill("sess-pw");
    await user.getByRole("button", { name: "Sign in" }).click();
    await expect(user).toHaveURL(/\/overview/);

    await admin.goto("/admin/sessions");
    await expect(rowOf(admin, name)).toContainText("Web frontend");
    // the admin's own session is there, too
    await expect(rowOf(admin, USER).first()).toBeVisible();

    await user.getByTestId("logout").click();
    await expect(user).toHaveURL(/\/login/);
    await user.close();

    await admin.getByRole("button", { name: "Refresh" }).click();
    await expect(rowOf(admin, name)).toHaveCount(0);
  });

  test("the time span is a setting", async () => {
    await admin.goto("/admin/settings");
    await expect(admin.getByText("Active within (minutes)")).toBeVisible();
  });
});
