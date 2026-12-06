import { expect, test } from "@playwright/test";

const ROUTE = "/visual-fixtures/video-player";

test.describe("Video Player and Dual-Mode Admin Visuals", () => {
  test("capture player modal, playlist drawer, and dual-mode admin dialogs", async ({ page }, testInfo) => {
    // Navigate to visual fixture
    await page.goto(ROUTE, { waitUntil: "domcontentloaded", timeout: 90_000 });
    await expect(page.locator("[data-fixture-ready='true']")).toBeVisible();

    // 1. Capture default player modal appearance
    const dialog = page.locator("[data-slot='dialog-content']");
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/[?&]dialog=/);
    const playerUrl = page.url();
    await expect(page.getByText("Bagian A - Soal 1 s.d. 5")).toBeVisible();
    await page.waitForTimeout(1000);

    // 2. Open Playlist Drawer
    const drawerTrigger = dialog.getByRole("button", { name: /Daftar Video/i }).first();
    await expect(drawerTrigger).toBeVisible();
    await drawerTrigger.click();

    const drawer = page.locator("aside[aria-label='Daftar video']");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText("Putar otomatis berikutnya")).toBeVisible();
    await page.waitForTimeout(600);

    await page.evaluate(() => history.back());
    await expect(drawer).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(playerUrl);

    // Close player modal
    const closeBtn = page.getByRole("button", { name: "Tutup pemutar video" });
    if (await closeBtn.isVisible()) {
      await closeBtn.click();
    } else {
      await page.keyboard.press("Escape");
    }
    await expect(dialog).toBeHidden();
    await expect(page).not.toHaveURL(/[?&]dialog=/);

    // 3. Open Admin Video Dialog (Add new video - YouTube mode default)
    await page.locator("[data-testid='btn-open-admin-add']").click();
    const adminDialog = page.locator("[role='dialog']");
    await expect(adminDialog).toBeVisible();
    await expect(page.getByText("Tambah Video Mata Kuliah")).toBeVisible();
    await page.waitForTimeout(500);

    // 4. Switch to "Unggah Berkas" mode
    const uploadTab = adminDialog.getByRole("tab", { name: /Unggah Berkas/i });
    await expect(uploadTab).toBeVisible();
    await uploadTab.click();
    await expect(page.getByText("Pilih berkas video dari perangkat")).toBeVisible();
    await page.waitForTimeout(500);

    // Close admin dialog
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);

    // 5. Open Admin Video Dialog editing existing R2 video
    await page.locator("[data-testid='btn-open-admin-r2']").click();
    await expect(adminDialog).toBeVisible();
    await expect(page.getByText("Edit Video")).toBeVisible();
    await expect(page.getByText("courses/ma1101/videos/sample.mp4")).toBeVisible();
    await page.waitForTimeout(500);

  });
});

test("mobile video search keeps the selected chapter visible", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 380, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/visual-fixtures/less-cards?screen=5", { timeout: 90_000 });
  const chapter = page.getByRole("combobox", { name: "Semua bab" });
  await chapter.click();
  await page.getByRole("option", { name: /Sistem Bilangan/ }).click();
  await page.getByRole("button", { name: "Cari video atau bab..." }).click();
  const search = page.getByRole("textbox", { name: "Cari video atau bab..." });
  await search.fill("Sistem");
  await expect(chapter).toBeVisible();
  await expect(chapter).toContainText("Sistem Bilangan");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

});
