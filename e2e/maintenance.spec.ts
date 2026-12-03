import { expect, test, type Browser, type Page } from "@playwright/test";
import { login, PASSWORD, USER } from "./helpers";

// Next keeps left routes hidden in the DOM (Activity): only the visible one
const bannerOf = (page: Page) => page.getByTestId("maintenance-banner").filter({ visible: true });

// The maintenance notice (shared with the Streamlit app): announced by an
// admin, shown on the login page and in the app, blocks logins of users who
// are not admins. Writes data.db (a signup) and UPLOAD_DIR/config: run it
// against the API started by playwright.config.ts, never a production one.
test.describe.serial("maintenance notice", () => {
  const name = `e2e-maint-${Date.now().toString(36)}`;
  let admin: Page;

  async function freshLogin(browser: Browser) {
    const page = await browser.newPage();
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    return page;
  }

  test.beforeAll(async ({ browser }) => {
    admin = await browser.newPage();
    await login(admin);
    await admin.request.delete("/api/v2/admin/maintenance");
    const signup = await admin.request.post("/api/v2/signup", { data: { username: name, password: "maint-pw" } });
    expect(signup.status()).toBe(201);
  });

  test.afterAll(async () => {
    await admin?.request.delete("/api/v2/admin/maintenance");
    await admin?.close();
  });

  test("an admin announces a maintenance; the login page shows it", async ({ browser }) => {
    await admin.goto("/admin/maintenance");
    await expect(admin.getByText("No maintenance announced")).toBeVisible();
    await admin.getByLabel("Message").fill("Update of the analyzer.");
    // datetime-local, read in the browser's time zone
    await admin.getByLabel("Start").fill("2031-03-01T10:00");
    await admin.getByLabel("End").fill("2031-03-01T12:00");
    await admin.getByLabel("Block logins of users who are not admins").check();
    await admin.getByRole("button", { name: "Save maintenance" }).click();
    await expect(admin.getByText("Maintenance saved")).toBeVisible();
    await expect(admin.getByTestId("maintenance-phase")).toHaveText("scheduled");
    // the banner of the page the admin is on follows at once
    const banner = bannerOf(admin);
    await expect(banner).toHaveAttribute("data-phase", "scheduled");
    await expect(banner).toContainText("Update of the analyzer.");
    await expect(banner).toContainText("Logins will be disabled during the maintenance.");

    const visitor = await freshLogin(browser);
    await expect(bannerOf(visitor)).toContainText("Scheduled maintenance: Sat, 01 Mar 2031");
    // scheduled, not running: users may still log in
    await visitor.getByLabel("Username").fill(name);
    await visitor.getByLabel("Password").fill("maint-pw");
    await visitor.getByRole("button", { name: "Sign in" }).click();
    await expect(visitor).toHaveURL(/\/overview/);
    await visitor.close();
  });

  test("while it runs, users cannot log in, admins can", async ({ browser }) => {
    const now = Date.now();
    const saved = await admin.request.put("/api/v2/admin/maintenance", {
      data: {
        message: "Update of the analyzer.",
        start: new Date(now - 5 * 60_000).toISOString(),
        end: new Date(now + 60 * 60_000).toISOString(),
        block_logins: true,
      },
    });
    expect(saved.ok()).toBe(true);

    const visitor = await freshLogin(browser);
    await expect(bannerOf(visitor)).toHaveAttribute("data-phase", "active");
    await expect(bannerOf(visitor)).toContainText("Logins are disabled.");
    await visitor.getByLabel("Username").fill(name);
    await visitor.getByLabel("Password").fill("maint-pw");
    await visitor.getByRole("button", { name: "Sign in" }).click();
    const refusal = visitor.getByTestId("login-error");
    await expect(refusal).toContainText("Login is disabled during the maintenance. It is planned to end on");
    await expect(refusal).toContainText("Update of the analyzer.");
    await expect(visitor).toHaveURL(/\/login/);

    // the admin gets in
    await visitor.getByLabel("Username").fill(USER);
    await visitor.getByLabel("Password").fill(PASSWORD);
    await visitor.getByRole("button", { name: "Sign in" }).click();
    await expect(visitor).toHaveURL(/\/overview/);
    await expect(bannerOf(visitor)).toContainText("Maintenance in progress until");
    await visitor.close();
  });

  test("an admin deletes the maintenance; the notice is gone", async ({ browser }) => {
    await admin.goto("/admin/maintenance");
    await expect(admin.getByTestId("maintenance-phase")).toHaveText("in progress");
    await admin.getByRole("button", { name: "Delete maintenance" }).click();
    await admin.getByTestId("confirm-delete-maintenance").click();
    await expect(admin.getByText("Maintenance deleted")).toBeVisible();
    await expect(admin.getByText("No maintenance announced")).toBeVisible();
    await expect(bannerOf(admin)).toHaveCount(0);

    const visitor = await freshLogin(browser);
    await expect(bannerOf(visitor)).toHaveCount(0);
    await visitor.close();
  });
});
