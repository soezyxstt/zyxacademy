import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { waitForVisualReadiness } from "./visual-readiness";

test.setTimeout(120_000);

const COURSE_CONTEXT = { id: "ma1101", slug: "ma1101", title: "Matematika I", category: "TPB" };
const COURSE_LIST = [
  { id: "ma1101", title: "Matematika I", category: "TPB" },
  { id: "fi1101", title: "Fisika Dasar I", category: "TPB" },
];

async function mockSession(page: Page) {
  const nowIso = new Date().toISOString();
  await page.route("**/api/auth/get-session*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        user: {
          id: "admin-1",
          name: "Admin Demo",
          email: "admin.demo@example.com",
          emailVerified: true,
          role: "admin",
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        session: {
          id: "sess-1",
          userId: "admin-1",
          token: "mock-token",
          expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      }),
    })
  );
}

async function mockCourseActions(page: Page) {
  await page.route("**/visual-fixtures/admin-redesign-preview*", async (route) => {
    if (!route.request().headers()["next-action"]) return route.fallback();
    const body = route.request().postData() ?? "";
    const result = body.includes("ma1101") ? COURSE_CONTEXT : COURSE_LIST;
    await route.fulfill({
      contentType: "text/x-component",
      body: `0:{"a":"$@1","f":"","b":"development"}\n1:${JSON.stringify(result)}\n`,
    });
  });
}

async function mockAdminApis(page: Page) {
  const nowIso = new Date().toISOString();
  await page.route("**/api/admin/ops", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        checkedAt: nowIso,
        gemini: { reqToday: 0, freeLimit: 250, cacheHitToday: 0, cacheHitPct: 0 },
        kv: { writesToday: 14, limit: 1000, remaining: 986 },
        budgets: { tutorPerDay: 30, feedbackPerSubmission: 1, summariesPerDayPerUser: 5 },
        usageByFeature: [],
        jobFailures24h: 0,
        syncQueueDepth: 12,
        jobHealth: {
          recommendationsLastAt: new Date(Date.now() - 18 * 60_000).toISOString(),
          snapshotsLastAt: new Date(Date.now() - 45 * 60_000).toISOString(),
          pathsLastAt: new Date(Date.now() - 120 * 60_000).toISOString(),
        },
      }),
    })
  );

  await page.route("**/api/admin/ai-analytics", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        totalRequests: 148,
        successfulRequests: 145,
        failedRequests: 3,
        gatewayRequests: 139,
        directRequests: 9,
        gatewaySuccessRate: 98.6,
        directSuccessRate: 88.9,
        averageLatencyMs: 640,
        recentLogs: [],
      }),
    })
  );

  await page.route("**/api/admin/ai-analytics/usage*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: {
          users: [
            { userId: "u-1", name: "Raka Contoh", email: "raka.demo@example.com", requests: 64, inputTokens: 48200, outputTokens: 31400, totalTokens: 79600 },
          ],
          daily: [{ date: "2026-11-20", requests: 24, inputTokens: 1100, outputTokens: 480 }],
        },
      }),
    })
  );

  await page.route("**/api/admin/key-diagnostics", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        checkedAt: nowIso,
        totalRequestsToday: 42,
        rpdLimits: { "gemini-2.5-flash": 250 },
        usageByModel: [{ model: "gemini-2.5-flash", count: 34, totalTokens: 68200 }],
        geminiKeys: [],
      }),
    })
  );
}

async function openRedesign(page: Page, theme: "light" | "dark", query: string) {
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await mockSession(page);
  await mockCourseActions(page);
  const response = await page.goto(`/visual-fixtures/admin-redesign-preview?${query}`, { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${theme}\\b`));
}

async function capture(page: Page, info: TestInfo, name: string) {
  await waitForVisualReadiness(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => document.documentElement.clientWidth)
  );
  await page.screenshot({ path: info.outputPath(`screenshots/${name}.png`), fullPage: false });
}

async function expectCourseDocuments(page: Page) {
  const sidebar = page.locator("aside[data-desktop-sidebar]").first();
  await expect(sidebar.getByText("Matematika I", { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await expect(sidebar.getByText(/ma1101\s*·\s*TPB/).first()).toBeVisible();
  await expect(sidebar.locator('a[href="/courses/ma1101"]').first()).toBeVisible();
  await expect(page.getByText("Bilangan Real dan Fungsi").first()).toBeVisible();
  await expect(page.getByText("Bab 1: Bilangan real dan fungsi").first()).toBeVisible();
}

test("course documents desktop dark expanded", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop-fhd-125", "Desktop capture");
  await openRedesign(page, "dark", "view=course-documents");
  await expectCourseDocuments(page);
  await capture(page, info, "course-documents-desktop-dark");
});

test("course documents desktop light expanded", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop-fhd-125", "Desktop capture");
  await openRedesign(page, "light", "view=course-documents");
  await expectCourseDocuments(page);
  await capture(page, info, "course-documents-desktop-light");
});

test("course documents desktop dark collapsed", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop-fhd-125", "Desktop capture");
  await openRedesign(page, "dark", "view=course-documents&collapsed=1");
  const sidebar = page.locator("aside[data-desktop-sidebar]").first();
  await expect(sidebar).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Bilangan Real dan Fungsi").first()).toBeVisible();
  const box = await sidebar.boundingBox();
  expect(box?.width ?? 999).toBeLessThan(120);
  await capture(page, info, "course-documents-collapsed-dark");
});

test("course documents mobile dark", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile-380", "Mobile capture");
  await openRedesign(page, "dark", "view=course-documents");
  await expect(page.getByRole("button", { name: /Matematika I/ }).first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("Bilangan Real dan Fungsi").first()).toBeVisible();
  await capture(page, info, "course-documents-mobile-dark");
});

test("admin home desktop dark", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop-fhd-125", "Desktop capture");
  await openRedesign(page, "dark", "view=admin-home");
  await expect(page.getByRole("heading", { name: "Akademik" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Publikasi dan konten" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sistem" })).toBeVisible();
  await capture(page, info, "admin-home-desktop-dark");
});

test("admin home desktop light", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop-fhd-125", "Desktop capture");
  await openRedesign(page, "light", "view=admin-home");
  await expect(page.getByRole("heading", { name: "Akademik" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Publikasi dan konten" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sistem" })).toBeVisible();
  await capture(page, info, "admin-home-desktop-light");
});

test("course review desktop dark shows inline kind select", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop-fhd-125", "Desktop capture");
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  const response = await page.goto("/visual-fixtures/course-review", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await expect(page.getByTestId("course-review-kind-select")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("course-review-kind-select")).toContainText("Ide (2)", { timeout: 20_000 });
  await expect(page.getByTestId("course-review-status-select")).toContainText("Perlu review", { timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Bab 2 · Limit dan Turunan" })).toBeVisible();
  await capture(page, info, "course-review-desktop-dark");
});

test("admin ops feature usage desktop dark shows stat strip trailing select", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop-fhd-125", "Desktop capture");
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await mockSession(page);
  await mockAdminApis(page);
  const response = await page.goto("/visual-fixtures/admin-ops-rework?view=feature-usage", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await expect(page.getByText("Pertumbuhan tercepat").first()).toBeVisible({ timeout: 20_000 });
  await capture(page, info, "admin-ops-feature-usage-dark");
});

test("admin ops monitor desktop dark shows stat strip trailing status", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop-fhd-125", "Desktop capture");
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await mockSession(page);
  await mockAdminApis(page);
  const response = await page.goto("/visual-fixtures/admin-ops-rework?view=ops", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await expect(page.getByText("Akses cepat pemantauan").first()).toBeVisible({ timeout: 20_000 });
  await capture(page, info, "admin-ops-monitor-dark");
});
