import { expect, test } from "@playwright/test";

test("desktop camera falls back to choosing a file if camera access is denied", async ({ page }, info) => {
  test.skip(info.project.name !== "laptop-fhd-125");
  await page.addInitScript(() => {
    Object.defineProperty(window, "__TAURI_INTERNALS__", {
      configurable: true, value: { invoke: async () => undefined },
    });
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true,
      value: async () => { throw new DOMException("Camera denied", "NotAllowedError"); },
    });
  });
  await page.goto("/visual-fixtures/discussions?question=study");
  await page.getByRole("textbox", { name: "Tulis pesan" }).fill("Draf kamera");
  expect(await page.evaluate(() => [window.isSecureContext, typeof navigator.mediaDevices?.getUserMedia, Boolean(window.__TAURI_INTERNALS__)])).toEqual([true, "function", true]);
  await page.getByRole("button", { name: "Foto soal", exact: true }).click();
  const camera = page.getByRole("dialog", { name: "Ambil foto" });
  await expect(camera.getByRole("alert")).toContainText("Kamera tidak tersedia");
  const fileChooser = page.waitForEvent("filechooser");
  await camera.getByRole("button", { name: "Pilih gambar" }).click();
  expect((await fileChooser).isMultiple()).toBe(true);
  await expect(camera).toBeHidden();
});
