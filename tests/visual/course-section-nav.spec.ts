import { expect, test, type Page, type TestInfo } from "@playwright/test";

const fixture = "/visual-fixtures/desktop-sidebar-cases?case=admin-course";

async function open(page: Page, query = "") {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const response = await page.goto(`${fixture}${query}`, { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath(`screenshots/${name}.png`), fullPage: false });
}

test("admin course sidebar lists grouped direct destinations", async ({ page }, testInfo) => {
  await open(page);
  if (page.viewportSize()!.width >= 1024) {
    const sidebar = page.locator("aside[data-desktop-sidebar]").first();
    for (const name of [
      "Ringkasan",
      "Bab",
      "Dokumen",
      "Video",
      "Review materi",
      "Flashcard",
      "Kuis",
      "Tryout",
      "Soal",
      "Insight kuis",
      "Hasil",
      "Papan peringkat",
      "Pengaturan",
    ]) {
      await expect(sidebar.getByRole("link", { name }).first()).toBeVisible();
    }
    await expect(sidebar.getByRole("link", { name: "Siapkan" })).toHaveCount(0);
    await expect(sidebar.getByRole("link", { name: "Tulis" })).toHaveCount(0);
    await expect(sidebar.getByRole("link", { name: "Nilai" })).toHaveCount(0);
    await expect(sidebar.getByRole("link", { name: "Pantau" })).toHaveCount(0);
  }
  await capture(page, testInfo, "admin-course-sidebar");
});

test("admin course page content has no in-page section strip", async ({ page }, testInfo) => {
  await open(page, "&section=siapkan");
  await expect(page.locator("main").getByRole("link", { name: /Dokumen/ })).toHaveCount(0);
  await capture(page, testInfo, "admin-course-no-section-strip");
});
