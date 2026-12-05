import { expect, test, type Page } from "@playwright/test";

const fixture = "/visual-fixtures/course-summary";

async function open(page: Page, query = "") {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const response = await page.goto(`${fixture}${query}`, { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBeLessThan(400);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
}

async function capture(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

test("course summary shows stats, quick actions, review queue, and chapter completeness", async ({ page }) => {
  await open(page);
  await expect(page.getByText("Tingkat lulus")).toBeVisible();
  await expect(page.getByText("76%")).toBeVisible();
  await expect(page.getByRole("link", { name: /Kelola bab/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Review materi/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Memahami limit fungsi/ })).toBeVisible();
  await expect(page.getByText("Bab 4 · Integral")).toBeVisible();
  await expect(page.getByText("Terakhir diperbarui")).toBeVisible();
  await expect(page.getByRole("link", { name: /Diktat Limit dan Kontinuitas/ })).toBeVisible();
  await capture(page);
});
