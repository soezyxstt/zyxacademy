import { expect, test } from "@playwright/test";

test.setTimeout(180_000);
test("tryout question selection and bank pagination", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.goto("/visual-fixtures/tutor-tryouts");
  async function capture(name: string) {
    const path = info.outputPath(`screenshots/${name}.png`);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  }
  await expect(page.getByText("Draf (disembunyikan)")).toBeVisible();
  await capture("tryout-list");
  const tryoutActions = page.getByRole("button", { name: /^Edit \/ Hapus:/ });
  await tryoutActions.click();
  await capture("tryout-actions");
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  await expect(page.getByLabel("Status publikasi")).toBeVisible();
  await capture("tryout-edit");
  await page.getByRole("dialog").getByRole("button", { name: "Batal" }).click();
  await tryoutActions.click();
  await page.getByRole("menuitem", { name: "Hapus", exact: true }).click();
  await capture("delete-tryout");
  await page.getByRole("dialog").getByRole("button", { name: "Batal" }).click();
  await page.getByRole("button", { name: "Kelola soal" }).click();
  await capture("questions");
  const questionPages = page.getByRole("navigation", { name: "Halaman soal tryout" });
  await expect(page.getByText("Pertanyaan tryout 21", { exact: true })).toHaveCount(0);
  await questionPages.getByRole("button", { name: "Berikutnya" }).click();
  await expect(page.getByText("Pertanyaan tryout 21", { exact: true })).toBeVisible();
  await capture("questions-second-page");
  await questionPages.getByRole("button", { name: "Sebelumnya" }).click();
  await page.getByRole("button", { name: "Edit pertanyaan nomor 1", exact: true }).click();
  await page.getByRole("menuitem", { name: "Hapus pertanyaan nomor 1", exact: true }).click();
  await capture("delete-question");
  await page.getByRole("dialog").getByRole("button", { name: "Batal" }).click();
  await page.getByRole("button", { name: "Tambah pertanyaan" }).click();
  const editor = page.getByRole("dialog");
  await expect(editor.getByLabel("Tipe soal")).toBeVisible();
  const option = editor.getByRole("button", { name: "Tandai opsi B sebagai jawaban benar" });
  await option.click();
  await expect(option).toHaveAttribute("aria-pressed", "true");
  await capture("answer-selected");
  await editor.getByRole("button", { name: "Batal" }).click();
  const importFromBank = page.getByRole("button", { name: "Ambil dari bank soal" });
  const addQuestion = page.getByRole("button", { name: "Tambah pertanyaan" });
  expect(Math.abs((await importFromBank.boundingBox())!.y - (await addQuestion.boundingBox())!.y)).toBeLessThan(2);
  await importFromBank.focus();
  await expect(page.getByRole("tooltip", { name: "Ambil dari bank soal" })).toBeVisible();
  await importFromBank.press("Enter");
  const bank = page.getByRole("dialog");
  const first = bank.getByRole("checkbox", { name: /Pertanyaan bank 1$/ });
  await first.check();
  await capture("bank-selected");
  await bank.getByRole("button", { name: "Berikutnya" }).click();
  await expect(bank.getByRole("checkbox", { name: /Pertanyaan bank 21$/ })).toBeVisible();
  await bank.getByRole("button", { name: "Sebelumnya" }).click();
  await expect(first).toBeChecked();
  await bank.getByRole("button", { name: "Berikutnya" }).click();
  await bank.getByRole("button", { name: "Batal" }).click();
  await expect(importFromBank).toBeFocused();
  await importFromBank.click();
  await expect(bank.getByRole("checkbox", { name: /Pertanyaan bank 1$/ })).not.toBeChecked();
  expect(errors).toEqual([]);
});

test("tryout answer preview is readable in dark mode", async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem("theme", "dark"));
  await page.goto("/visual-fixtures/tutor-tryouts");
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "Kelola soal" }).click();
  const path = info.outputPath("screenshots/questions-dark.png");

  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
