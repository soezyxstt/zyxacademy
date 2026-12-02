import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { Client } from "pg";
import { stubVisualTelemetry } from "./telemetry-stubs";
import { waitForVisualReadiness } from "./visual-readiness";

const password = "synthetic password for browser checks";
const newPassword = "replacement password for browser checks";
const fixtureEnabled = process.env.CREDENTIAL_VISUAL_FIXTURES === "1";

async function seedVerifiedSession(createdAt = new Date()) {
  const connectionString = process.env.DATABASE_URL;
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!connectionString || !secret) throw new Error("The local credential fixture is required");
  const target = new URL(connectionString);
  if (target.hostname !== "127.0.0.1" || target.pathname !== "/zyx_credential_test") throw new Error("Unexpected credential fixture database");
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const { rows } = await client.query("SELECT current_database() AS name");
    if (rows[0].name !== "zyx_credential_test") throw new Error("Unexpected credential fixture identity");
    const id = randomUUID();
    const token = randomBytes(24).toString("hex");
    await client.query(`INSERT INTO "user" (id, name, email, email_verified) VALUES ($1, 'Credential fixture', $2, true)`, [id, `${id}@example.invalid`]);
    await client.query("INSERT INTO pengguna (id) VALUES ($1)", [id]);
    await client.query("INSERT INTO peran (id, code) VALUES ('credential-fixture-murid', 'murid') ON CONFLICT (code) DO NOTHING");
    await client.query("INSERT INTO pengguna_peran (id, pengguna_id, peran_id, source) SELECT $1, $2, id, 'fixture' FROM peran WHERE code = 'murid'", [randomUUID(), id]);
    await client.query("INSERT INTO session (id, token, user_id, created_at, expires_at) VALUES ($1, $2, $3, $4, now() + interval '1 hour')", [randomUUID(), token, id, createdAt]);
    const signature = createHmac("sha256", secret).update(token).digest("base64");
    return { username: `fixture.${id.slice(0, 8)}`, cookie: encodeURIComponent(`${token}.${signature}`) };
  } finally {
    await client.end();
  }
}

async function capture(page: Page, info: TestInfo, name: string) {
  await waitForVisualReadiness(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(await page.evaluate(() => innerWidth));
  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
}

for (const theme of ["light", "dark"] as const) {
  test.describe(theme, () => {
    test.use({ colorScheme: theme, serviceWorkers: "block" });
    test.skip(!fixtureEnabled, "Requires an isolated local credential browser fixture");

    test("set up credentials, recover from an invalid sign-in, and sign in", async ({ page, context, baseURL }, info) => {
      test.setTimeout(90_000);
      if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1") throw new Error("Use the local credential app fixture");
      await stubVisualTelemetry(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript(() => { Reflect.deleteProperty(Navigator.prototype, "serviceWorker"); });
      const runtime: string[] = [];
      const errors: string[] = [];
      page.on("pageerror", error => runtime.push(error.message));
      page.on("console", message => {
        if (message.type() !== "error") return;
        const text = message.text();
        // Radix's existing settings switch serializes its hidden input styles differently in dev.
        if (text.includes("hydrated but some attributes") && text.includes("SwitchBubbleInput")) return;
        if (message.location().url.endsWith("/api/auth/sign-in/username") && text.includes("401")) return;
        runtime.push(text);
      });
      page.on("response", response => {
        if (response.status() >= 400 && !(response.status() === 401 && new URL(response.url()).pathname === "/api/auth/sign-in/username")) {
          errors.push(`${response.status()} ${new URL(response.url()).pathname}`);
        }
      });

      const fixture = await seedVerifiedSession();
      await context.addCookies([
        { name: "better-auth.session_token", value: fixture.cookie, url: baseURL, httpOnly: true },
        { name: "zyx_locale", value: "en", url: baseURL },
      ]);
      await page.goto("/settings");
      await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
      await expect(page.getByText("Unknown device (This device)")).toBeVisible();
      const setup = page.getByRole("button", { name: "Set up password sign-in" });
      await expect(setup).toBeVisible();
      await capture(page, info, "preferences-empty");
      await setup.click();
      const dialog = page.getByRole("dialog", { name: "Set up password sign-in" });
      const usernameField = dialog.getByLabel("Username", { exact: true });
      await expect(usernameField).toBeFocused();
      await capture(page, info, "preferences-setup");
      await usernameField.fill(fixture.username);
      await dialog.getByLabel("Password", { exact: true }).fill(password);
      await dialog.getByRole("button", { name: "Save", exact: true }).click();
      const changePassword = page.getByRole("button", { name: "Change password" });
      await expect(changePassword).toBeVisible();
      await expect(page.getByText(fixture.username, { exact: true })).toBeVisible();
      await capture(page, info, "preferences-configured");
      await changePassword.click();
      await expect(page.getByLabel("Current password", { exact: true })).toBeFocused();
      await capture(page, info, "preferences-change-password");
      await page.keyboard.press("Escape");
      await expect(changePassword).toBeFocused();
      await changePassword.click();
      await page.getByLabel("Current password", { exact: true }).fill(password);
      await page.getByLabel("New password", { exact: true }).fill(newPassword);
      await page.getByRole("dialog").getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByText("Password updated.")).toBeVisible();

      await page.goto("about:blank");
      await context.clearCookies();
      await page.goto("/en/about");
      const publicSignIn = page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Sign in", exact: true });
      await expect(publicSignIn).toHaveAttribute("href", "/sign-in?locale=en");
      await capture(page, info, "public-sign-in-link");
      await publicSignIn.click();
      await expect(page).toHaveURL(/\/sign-in\?locale=en$/);
      await expect(page.getByLabel("Username", { exact: true })).toBeVisible();
      await page.goto("/sign-in?locale=en&next=%2Fsettings%3Ftab%3Dgeneral");
      await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeVisible();
      await capture(page, info, "sign-in-empty");
      await page.getByLabel("Username", { exact: true }).fill(fixture.username.toUpperCase());
      await page.getByLabel("Password", { exact: true }).fill("incorrect fixture password");
      const submit = page.getByRole("main").getByRole("button", { name: "Sign in", exact: true });
      let resume!: () => void;
      const release = new Promise<void>(resolve => { resume = resolve; });
      await page.route("**/api/auth/sign-in/username", async route => { await release; await route.continue(); }, { times: 1 });
      try {
        await submit.click();
        await expect(submit).toBeDisabled();
        await capture(page, info, "sign-in-pending");
      } finally { resume(); }
      await expect(page.getByRole("alert").filter({ hasText: "Check your username and password" })).toBeVisible();
      await capture(page, info, "sign-in-invalid");
      await page.getByLabel("Password", { exact: true }).fill(newPassword);
      await submit.click();
      await expect(page).toHaveURL(/\/settings\?tab=general$/);
      await expect(changePassword).toBeVisible();
      expect(runtime).toEqual([]);
      expect(errors).toEqual([]);
    });

    test("older sessions see the sign-in requirement before credentials are saved", async ({ page, context, baseURL }, info) => {
      test.setTimeout(60_000);
      if (!baseURL || new URL(baseURL).hostname !== "127.0.0.1") throw new Error("Use the local credential app fixture");
      await stubVisualTelemetry(page);
      await page.addInitScript(() => { Reflect.deleteProperty(Navigator.prototype, "serviceWorker"); });
      const fixture = await seedVerifiedSession(new Date(Date.now() - 15 * 60_000));
      await context.addCookies([
        { name: "better-auth.session_token", value: fixture.cookie, url: baseURL, httpOnly: true },
        { name: "zyx_locale", value: "en", url: baseURL },
      ]);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/settings");
      await expect(page.getByText("Unknown device (This device)")).toBeVisible();
      await page.getByRole("button", { name: "Set up password sign-in" }).click();
      await page.getByLabel("Username", { exact: true }).fill(fixture.username);
      await page.getByLabel("Password", { exact: true }).fill(password);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("Sign out and sign in again with Google to set a password.");
      await capture(page, info, "preferences-sign-in-required");
    });
  });
}
