import { expect, test, type Page } from "@playwright/test";
import { loadVisualFonts, mockInlineTutor } from "./inline-zyra-fixture";

const route = "/visual-fixtures/structured-article?mode=student&section=bilangan-real-dan-representasi";
test.use({ actionTimeout: 10_000 });

async function selectText(page: Page, length: number) {
  return page.locator("main p").filter({ hasText: "Bilangan real mencakup" }).first().evaluate((element, count) => {
    const node = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    range.setStart(node, 0);
    range.setEnd(node, count);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
    return selection.toString();
  }, length);
}

for (const scenario of ["light", "dark", "breakpoint"] as const) {
test(`article selection opens inline Zyra ${scenario}`, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const mobile = testInfo.project.name === "mobile-380";
  if (scenario === "breakpoint") await page.setViewportSize({ width: mobile ? 767 : 768, height: 864 });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.addInitScript(theme => { if (window.top === window) localStorage.setItem("theme", theme); }, scenario === "dark" ? "dark" : "light");
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: scenario === "dark" ? "dark" : "light" });
  const mock = await mockInlineTutor(page, "/visual-fixtures/structured-article", "visual-student");
  await page.route("**/api/student/articles/visual-article/progress", route => route.fulfill({ json: { maxReadPercent: 50, completed: false, timeSpentSeconds: 120 } }));
  const response = await page.goto(route);
  expect(response?.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe("/visual-fixtures/structured-article");
  const paragraph = page.locator("main p").filter({ hasText: "Bilangan real mencakup" }).first();
  await expect(paragraph).toBeVisible();
  await page.waitForLoadState("networkidle");
  await paragraph.scrollIntoViewIfNeeded();
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await loadVisualFonts(page);
  await page.evaluate(() => document.fonts.ready);
  const bar = page.locator('[data-slot="zyra-mobile-selection"]');
  const capture = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`screenshots/${name}.png`), animations: "disabled" });
  };
  const quote = await selectText(page, 54);
  // Native selection events are not replayed if they precede client hydration.
  await expect.poll(async () => {
    await selectText(page, 54);
    if (!mobile) await paragraph.dispatchEvent("mouseup");
    return page.locator(mobile ? '[data-slot="zyra-mobile-selection"]' : '[data-slot="popover-content"]').isVisible();
  }).toBe(true);
  if (mobile) {
    await expect(bar).toBeVisible();
    await expect(page.locator('[data-slot="popover-content"]')).toHaveCount(0);
    if (scenario === "light") await capture("selection");
    await bar.getByRole("button", { name: "Tutup Tanya Zyra" }).click();
    await expect(bar).toHaveCount(0);
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(quote);
    await selectText(page, 54);
    await expect(bar).toBeVisible();
    // Native selection can disappear between touch-down and click.
    await bar.getByRole("button", { name: /Tanya Zyra/ }).dispatchEvent("pointerdown");
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await bar.getByRole("button", { name: /Tanya Zyra/ }).tap();
    await expect(bar).toHaveCount(0);
    const mobileSheet = page.locator('[data-slot="zyra-mobile-ask-sheet"]');
    await expect(mobileSheet).toBeVisible();
    await expect(mobileSheet.getByRole("button", { name: "Jelaskan" })).toBeVisible();
    await expect(mobileSheet.getByRole("button", { name: "Bedah langkah" })).toBeVisible();
    await expect(mobileSheet.getByRole("button", { name: "Buat visual" })).toBeVisible();
    await mobileSheet.getByRole("button", { name: "Jelaskan" }).click();
    await expect(mobileSheet).toHaveCount(0);
  } else {
    await paragraph.dispatchEvent("mouseup");
    const popover = page.locator('[data-slot="popover-content"]');
    await expect(popover).toBeVisible();
    await expect(bar).toHaveCount(0);
    if (scenario === "light") await capture("selection");
    await popover.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
  }
  const inline = page.locator("#inline-zyra-visual-article-real-1 [data-inline-zyra]");
  await expect(page.locator("[data-inline-zyra]")).toHaveCount(1);
  await expect(inline).toBeVisible();
  await expect(inline.locator("blockquote")).toContainText(quote);
  const composer = inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" });
  if (!mobile) {
    await expect(composer).toBeFocused();
    expect(mock.requests).toHaveLength(0);
    await expect(page.getByRole("complementary", { name: "Asisten belajar Zyra" })).toHaveCount(0);
    await expect(inline.getByRole("group", { name: "Mode Zyra" })).toHaveCount(0);
    await expect(inline.getByRole("button", { name: /^(Tutor|Python)$/ })).toHaveCount(0);
    await composer.scrollIntoViewIfNeeded();
    await capture("inline-composer");
    await inline.getByRole("button", { name: "Jelaskan", exact: true }).click();
  }
  await expect(inline.locator("[data-ai-ui-root]")).toContainText("Mulai dari informasi");
  await inline.getByRole("button", { name: "Periksa langkah" }).click();
  await expect(inline).toContainText("Tentukan nilai awal");
  await composer.scrollIntoViewIfNeeded();
  await capture("inline-answer");
  expect(mock.requests).toHaveLength(1);
  expect(mock.requests[0].selectionContext).toMatchObject({ snippet: quote, chapterTitle: expect.any(String), sectionTitle: expect.any(String) });
  await composer.fill("Mengapa langkah ini benar?");
  await composer.press("Enter");
  await expect(inline.locator("[data-inline-zyra-turn]")).toHaveCount(2);
  await expect(inline.locator("[data-inline-zyra-turn]").last()).toContainText("Mulai dari informasi");
  expect(mock.saveCalls).toBe(0);
  expect(mock.requests[1].sessionId).toBe("inline-session");
  expect(mock.requests[1].inlineConversationId).toBe(mock.requests[0].inlineConversationId);
  await inline.getByRole("button", { name: "Tutup percakapan Zyra" }).click();
  await expect(inline).toBeHidden();
  await expect(paragraph).toBeVisible();
  await paragraph.scrollIntoViewIfNeeded();
  if (scenario !== "breakpoint") await capture("inline-closed");
  await expect.poll(async () => {
    await selectText(page, 54);
    if (!mobile) await paragraph.dispatchEvent("mouseup");
    return page.locator(mobile ? '[data-slot="zyra-mobile-selection"]' : '[data-slot="popover-content"]').isVisible();
  }).toBe(true);
  const reopenedToolbar = page.locator(mobile ? '[data-slot="zyra-mobile-selection"]' : '[data-slot="popover-content"]');
  if (mobile) {
    await reopenedToolbar.getByRole("button", { name: /Tanya Zyra/ }).click();
    const reopenedSheet = page.locator('[data-slot="zyra-mobile-ask-sheet"]');
    await expect(reopenedSheet).toBeVisible();
    await reopenedSheet.getByRole("textbox", { name: "Pertanyaan untuk Zyra" }).fill("Bagaimana jika nilai awalnya berubah?");
    await reopenedSheet.getByRole("button", { name: "Kirim pertanyaan" }).click();
    await expect(reopenedSheet).toHaveCount(0);
  } else {
    await reopenedToolbar.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
    await expect(composer).toBeFocused();
    await expect(inline.locator("[data-inline-zyra-turn]")).toHaveCount(2);
    await expect(page.locator("[data-inline-zyra]")).toHaveCount(1);
    expect(mock.requests).toHaveLength(2);
    await composer.fill("Bagaimana jika nilai awalnya berubah?");
    await composer.press("Enter");
  }
  await expect(inline.locator("[data-inline-zyra-turn]")).toHaveCount(3);
  await expect(inline.locator("[data-inline-zyra-turn]").last()).toContainText("Mulai dari informasi");
  expect(mock.requests[2].inlineConversationId).toBe(mock.requests[0].inlineConversationId);
  expect(mock.requests[2].sessionId).toBe("inline-session");
  await composer.scrollIntoViewIfNeeded();
  if (scenario !== "breakpoint") await capture("inline-reopened");
  if (scenario === "light" && !mobile) {
    // A direct toolbar preset answers without opening the keyboard. Reopening
    // the same quote with Ask preserves history and does not mark it changed.
    await composer.press("Escape");
    await expect(inline).toBeHidden();
    await paragraph.scrollIntoViewIfNeeded();
    await selectText(page, 54);
    await paragraph.dispatchEvent("mouseup");
    await page.locator('[data-slot="popover-content"]').getByRole("button", { name: "Jelaskan", exact: true }).click();
    await expect(inline.locator("[data-inline-zyra-turn]")).toHaveCount(4);
    await expect(inline.locator("[data-inline-zyra-turn]").last()).toContainText("Mulai dari informasi");
    await expect(composer).not.toBeFocused();
    expect(mock.requests[3].selectionContext).toMatchObject({ snippet: quote, intent: "clarify" });
    await inline.getByRole("button", { name: "Tutup percakapan Zyra" }).click();
    await expect(inline).toBeHidden();
    await paragraph.scrollIntoViewIfNeeded();
    await selectText(page, 54);
    await paragraph.dispatchEvent("mouseup");
    await page.locator('[data-slot="popover-content"]').getByRole("button", { name: "Tanya Zyra", exact: true }).click();
    await expect(composer).toBeFocused();
    await expect(page.locator("[data-inline-zyra]")).toHaveCount(1);
    await expect(inline.getByText("Kode atau kutipan berubah setelah pertanyaan ini dikirim.")).toHaveCount(0);
    expect(mock.requests).toHaveLength(4);
  }
  expect(errors).toEqual([]);
});
}
