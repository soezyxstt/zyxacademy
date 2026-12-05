import { expect, test, type Page, type TestInfo } from "@playwright/test";

const fixture = "/visual-fixtures/desktop-sidebar-cases?case=admin-course";

async function open(page: Page, query = "") {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const response = await page.goto(`${fixture}${query}`, { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
}

async function capture(page: Page, info: TestInfo, state: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const path = info.outputPath(`screenshots/${state}.png`);
  await page.screenshot({ path, fullPage: false, animations: "disabled" });
  await info.attach(state, { path, contentType: "image/png" });
}

test("admin course sidebar shows pipeline sections and siapkan strip lists bab documents videos", async ({ page }, info) => {
  await open(page, "&section=siapkan");
  if (page.viewportSize()!.width >= 1024) {
    const sidebar = page.locator("aside[data-desktop-sidebar]").first();
    await expect(sidebar.getByRole("link", { name: "Ringkasan" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Siapkan" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Tulis" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Nilai" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Pantau" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Pengaturan" })).toBeVisible();
    await expect(sidebar.getByRole("link", { name: "Video" })).toHaveCount(0);
    await expect(page.locator("main").getByRole("link", { name: /Video/ })).toBeVisible();
    await expect(page.locator("main").getByRole("link", { name: /^Bab/ })).toBeVisible();
  }
  await expect(page.locator("main").getByRole("link", { name: /Dokumen/ })).toBeVisible();
  await capture(page, info, "course-section-siapkan");
});

test("nilai strip contains quiz insights and pantau strip contains results and ranking", async ({ page }, info) => {
  await open(page, "&section=nilai");
  await expect(page.locator("main").getByRole("link", { name: /Kuis/ }).first()).toBeVisible();
  if (page.viewportSize()!.width >= 1024) {
    await expect(page.locator("main").getByRole("link", { name: /Insight kuis/ })).toBeVisible();
    await expect(page.locator("main").getByRole("link", { name: /Soal/ })).toBeVisible();
  }
  await capture(page, info, "course-section-nilai");

  await open(page, "&section=pantau");
  await expect(page.locator("main").getByRole("link", { name: /Hasil/ })).toBeVisible();
  if (page.viewportSize()!.width >= 1024) {
    await expect(page.locator("main").getByRole("link", { name: /Peringkat/ })).toBeVisible();
  }
  await capture(page, info, "course-section-pantau");
});
