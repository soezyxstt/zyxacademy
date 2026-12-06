import { expect, test } from "@playwright/test";

test("Zyra article rendering and local graph exploration", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => { document.addEventListener("DOMContentLoaded", () => { const style = document.createElement("style"); style.textContent = "nextjs-portal { display: none !important; }"; document.head.appendChild(style); }); });
  const response = await page.goto("/visual-fixtures/zyra-learning");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL(/\/visual-fixtures\/zyra-learning$/);
  await expect(page.locator('[data-zyra-hydrated="true"]')).toBeVisible();
  await expect(page.getByText("Bab 1: Sistem bilangan", { exact: false })).toBeVisible();
  await expect(page.getByText("Bagian materi yang dipilih")).toBeVisible();
  await expect(page.locator(".katex-display").first()).toBeVisible();
  await expect(page.locator("main")).not.toContainText("article-article");
  await expect(page.locator("main")).not.toContainText("selection-179");
  await expect(page.getByTestId("limit-steps").locator('[data-math-scroll]')).toHaveCount(3);
  await expect(page.getByTestId("limit-steps").locator('.katex-error')).toHaveCount(0);
  await page.evaluate(async () => { await document.fonts.ready; });

  await page.getByRole("button", { name: "Ubah rumus", exact: true }).click();
  const expression = page.getByRole("textbox", { name: "Formula Garis" });
  await expression.fill("a*x+2");
  await expression.press("Tab");
  await page.getByRole("slider", { name: "Ubah nilai Kemiringan" }).fill("-1");
  await page.getByRole("button", { name: "Nilai grafik", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sembunyikan nilai grafik" })).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("table").locator("tbody tr").nth(3).locator("td").nth(1).locator("annotation")).toHaveText("2");

  await expression.fill("alert(1)");
  await expression.press("Tab");
  await expect(page.getByText("Rumus belum dapat dibaca.", { exact: false })).toBeVisible();
  await expect(page.getByRole("cell", { name: "N/A", exact: true })).toHaveCount(7);

  const size = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(size.scroll).toBeLessThanOrEqual(size.client);
  expect(errors).toEqual([]);
});
