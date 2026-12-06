import { expect, test, type Page, type TestInfo } from "@playwright/test";

const fixture = "/visual-fixtures/course-review";

async function open(page: Page, query = "") {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const response = await page.goto(`${fixture}${query}`, { waitUntil: "load" });
  expect(response?.status()).toBeLessThan(400);
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
}

async function selectKind(page: Page, name: RegExp) {
  await page.getByTestId("course-review-kind-select").click();
  await page.getByRole("option", { name }).click();
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath(`screenshots/${name}.png`), fullPage: false });
}

test("review queue lists ideas by chapter and opens the reading detail", async ({ page }, testInfo) => {
  await open(page);
  await expect(page.getByRole("heading", { name: "Bab 2 · Limit dan Turunan" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Kalkulus · limit-fungsi/ })).toBeVisible();
  await expect(page.getByText("Draf bundle lama")).toBeVisible();
  await capture(page, testInfo, "review-list");

  await page.getByRole("button", { name: /Kalkulus · limit-fungsi/ }).click();
  await expect(page.getByRole("heading", { name: "Kalkulus · limit-fungsi" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Terbitkan" })).toBeVisible();
  await expect(page.getByText(/Bukti sumber/)).toBeVisible();
  await capture(page, testInfo, "review-detail");

  await page.getByRole("button", { name: "Kembali ke daftar review" }).click();
  await expect(page.getByRole("button", { name: /Kalkulus · limit-fungsi/ })).toBeVisible();
});

test("publishing the idea fixture removes the publish action", async ({ page }, testInfo) => {
  await open(page);
  await page.getByRole("button", { name: /Kalkulus · limit-fungsi/ }).click();
  await expect(page.getByRole("button", { name: "Terbitkan" })).toBeVisible();
  await page.getByRole("button", { name: "Terbitkan" }).click();
  await expect(page.getByRole("button", { name: "Terbitkan" })).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Kembalikan ke draf" })).toBeVisible();
  await capture(page, testInfo, "review-published");
});

test("kind select switches between entity lists", async ({ page }, testInfo) => {
  await open(page);
  await selectKind(page, /Artikel/);
  await expect(page.getByRole("button", { name: /Memahami limit fungsi/ })).toBeVisible();
  await capture(page, testInfo, "review-kind-article-list");

  await page.getByRole("button", { name: /Memahami limit fungsi/ }).click();
  await expect(page.getByRole("heading", { name: "Memahami limit fungsi" })).toBeVisible();
  await capture(page, testInfo, "review-kind-article-detail");

  await page.getByRole("button", { name: "Kembali ke daftar review" }).click();
  await selectKind(page, /Flashcard/);
  await page.getByRole("button", { name: /Limit dasar/ }).click();
  await expect(page.getByRole("heading", { name: "Limit dasar" })).toBeVisible();
  await expect(page.getByText("Kedua limit satu sisi ada dan sama.")).toBeVisible();
  await capture(page, testInfo, "review-kind-flashcard-detail");

  await page.getByRole("button", { name: "Kembali ke daftar review" }).click();
  await selectKind(page, /Diktat/);
  await page.getByRole("button", { name: /Diktat Limit dan Kontinuitas/ }).click();
  await expect(page.getByRole("heading", { name: "Diktat Limit dan Kontinuitas" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Limit dan kontinuitas", exact: true })).toBeVisible();
  await capture(page, testInfo, "review-kind-diktat-detail");

  await page.getByRole("button", { name: "Kembali ke daftar review" }).click();
  await selectKind(page, /Pembahasan/);
  await page.getByRole("button", { name: /Pembahasan limit fungsi rasional/ }).click();
  await expect(page.getByRole("heading", { name: "Pembahasan limit fungsi rasional" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Limit fungsi rasional saat x menuju 2/ })).toBeVisible();
  await expect(page.getByText(/Faktorkan pembilang/)).toBeVisible();
  await capture(page, testInfo, "review-kind-solution-detail");
});
