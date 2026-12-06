import { test, expect } from "@playwright/test";
import { mockTerminal } from "./terminal-fixture";

test("Playground terminal, delayed input, repeated input and autocomplete", async ({ page }, info) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await mockTerminal(page);
  await page.goto("/visual-fixtures/coding?terminal=1");
  const editor = page.getByRole("textbox", { name: "Kode Python" });
  await editor.fill('nama=input("Nama: ")\nkota=input("Kota: ")\nprint(nama,kota)');

  await page.getByRole("button", { name: "Jalankan" }).click();
  const terminal = page.locator('pre[aria-live="polite"]');
  const input = page.getByRole("textbox", { name: "Input terminal" });
  await expect(terminal).toContainText("Nama:");
  await expect(input).toBeVisible();

  await expect.poll(async () => input.evaluate((element) => document.activeElement === element), { timeout: 10_000 }).toBe(true);
  await input.fill("Áyu");
  await expect(input).toBeFocused();
  expect(await input.evaluate(element => getComputedStyle(element).outlineStyle)).toBe("none");

  await page.locator("html").evaluate(element => element.classList.add("dark"));

  await page.locator("html").evaluate(element => element.classList.remove("dark"));
  await input.press("Enter");
  await expect(terminal).toContainText("Kota:");
  await input.fill("Bandung"); await input.press("Enter");
  await expect(terminal).toContainText("Halo Áyu dari Bandung");
  await expect(page.getByText("Eksekusi selesai")).toBeVisible();

  await editor.fill("pri"); await editor.press("Control+Space");
  await expect(page.getByRole("listbox")).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test("Playground stop and error states", async ({ page }, info) => {
  await mockTerminal(page); await page.goto("/visual-fixtures/coding?terminal=1");
  const editor = page.getByRole("textbox", { name: "Kode Python" });
  await editor.fill('print("mulai")\nwhile True: pass');
  await page.getByRole("button", { name: "Jalankan" }).click();
  await expect(page.locator('pre[aria-live="polite"]')).toContainText("mulai");
  await page.getByRole("button", { name: "Hentikan" }).click();
  await expect(page.getByText("Eksekusi dihentikan")).toBeVisible();

  await editor.fill('raise ValueError("contoh")');
  await page.getByRole("button", { name: "Jalankan" }).click();
  await expect(page.getByText("Terjadi kesalahan saat menjalankan kode", { exact: false })).toBeVisible();

});
