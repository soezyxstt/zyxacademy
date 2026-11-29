import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { loadVisualFonts, mockInlineTutor, tutorEvents } from "./inline-zyra-fixture";
import { mockTerminal } from "./terminal-fixture";

const articleRoute = "/visual-fixtures/structured-article?mode=student&section=bilangan-real-dan-representasi";
test.use({ actionTimeout: 10_000 });

async function prepare(page: Page, theme: "light" | "dark", pathname: string) {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.addInitScript(value => { if (window.top === window) localStorage.setItem("theme", value); }, theme);
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
  await mockInlineTutor(page, pathname, "visual-student");
  await page.route("**/api/student/articles/visual-article/progress", route => route.fulfill({ json: { maxReadPercent: 50, completed: false, timeSpentSeconds: 120 } }));
  return errors;
}

async function finishLoad(page: Page, pathname: string) {
  expect((await page.goto(pathname))?.status()).toBe(200);
  await page.waitForLoadState("networkidle");
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await loadVisualFonts(page);
}

async function openArticleInline(page: Page, mobile: boolean) {
  const paragraph = page.locator("main p").filter({ hasText: "Bilangan real mencakup" }).first();
  await paragraph.scrollIntoViewIfNeeded();
  const toolbar = page.locator(mobile ? '[data-slot="zyra-mobile-selection"]' : '[data-slot="popover-content"]');
  await expect.poll(async () => {
    await paragraph.evaluate(element => {
      const node = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
      const range = document.createRange();
      range.setStart(node, 0); range.setEnd(node, 54);
      const selection = window.getSelection()!;
      selection.removeAllRanges(); selection.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
    });
    if (!mobile) await paragraph.dispatchEvent("mouseup");
    return toolbar.isVisible();
  }).toBe(true);
  await toolbar.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
  const inline = page.locator("#inline-zyra-visual-article-real-1 [data-inline-zyra]");
  await expect(inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" })).toBeFocused();
  return inline;
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath(`screenshots/${name}.png`), animations: "disabled" });
}

for (const theme of ["light", "dark"] as const) {
  test(`article AI snippets keep the saved source draft ${theme}`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await mockTerminal(page);
    const errors = await prepare(page, theme, "/visual-fixtures/structured-article");
    const draftReads: string[] = [], draftWrites: Record<string, unknown>[] = [];
    await page.route("**/api/coding/drafts**", async route => {
      if (route.request().method() === "GET") {
        draftReads.push(new URL(route.request().url()).searchParams.get("draftKey")!);
        await route.fulfill({ json: { draft: { code: "source_saved = 7\nprint(source_saved)", stdin: "", revision: 4 } } });
      } else {
        draftWrites.push(route.request().postDataJSON());
        await route.fulfill({ json: { revision: 5 } });
      }
    });
    let answer = 0;
    await page.route("**/api/zyra/chat", route => {
      answer++;
      return route.fulfill({ contentType: "text/event-stream", body: tutorEvents([
        { type: "data-session", sessionId: "inline-session" },
        { type: "text-delta", textDelta: `Periksa hasil pembagian ke-${answer}.\n\n\`\`\`python\nanswer_${answer} = ${answer} / 4\n` },
        { type: "text-delta", textDelta: `print(answer_${answer})\n\`\`\`` },
        ...(answer === 2 ? [{ type: "data-ui", uiSpec: { version: 1, blocks: [{ id: "python-ui", type: "markdown", content: "Bandingkan hasilnya.\n\n```python\nui_result = 0.5\nprint(ui_result)\n```" }] } }] : []),
        { type: "data-history", saved: true },
      ]) });
    });
    await finishLoad(page, `${articleRoute}&inlineCode=1`);
    const sourceEditor = page.getByRole("textbox", { name: "Kode Python", exact: true });
    await expect(sourceEditor).toHaveCount(1);
    await expect(sourceEditor).toContainText("source_saved = 7");
    const readsBefore = draftReads.length;
    await sourceEditor.fill("source_saved = 9\nprint(source_saved)");
    // Restoring the server draft may already have queued a save before this edit.
    await expect.poll(() => draftWrites.at(-1)?.code).toBe("source_saved = 9\nprint(source_saved)");
    const writesBefore = draftWrites.length;
    await sourceEditor.scrollIntoViewIfNeeded();
    await capture(page, testInfo, "article-source-draft");

    const inline = await openArticleInline(page, testInfo.project.name === "mobile-380");
    const composer = inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" });
    for (const [index, question] of ["Jelaskan pembagiannya.", "Beri contoh lain."].entries()) {
      await composer.fill(question); await composer.press("Enter");
      await expect(inline.locator("[data-inline-zyra-turn]")).toHaveCount(index + 1);
      await expect(inline.locator("[data-inline-zyra-turn]").last().locator("pre").first()).toContainText(`print(answer_${index + 1})`);
    }
    await expect(inline.locator("pre")).toHaveCount(3);
    await expect(inline.locator("pre").nth(0)).toContainText("answer_1 = 1 / 4");
    await expect(inline.locator("pre").nth(1)).toContainText("answer_2 = 2 / 4");
    await expect(inline.locator("pre").nth(2)).toContainText("ui_result = 0.5");
    await expect(inline.getByRole("textbox", { name: "Kode Python", exact: true })).toHaveCount(0);
    await expect(inline.getByRole("button", { name: "Jalankan", exact: true })).toHaveCount(0);
    await expect(sourceEditor).toContainText("source_saved = 9");
    expect(draftReads).toHaveLength(readsBefore);
    expect(new Set(draftReads).size).toBe(1);
    expect(draftWrites).toHaveLength(writesBefore);
    await inline.locator("[data-inline-zyra-turn]").first().scrollIntoViewIfNeeded();
    await capture(page, testInfo, "article-distinct-ai-code");
    await composer.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
    await capture(page, testInfo, "article-ai-code-follow-up");
    expect(errors).toEqual([]);
  });

  test(`learning UI keeps graph units and dashed reference ${theme}`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const pathname = "/visual-fixtures/learning-ui/graph-metadata";
    const errors = await prepare(page, theme, pathname);
    await finishLoad(page, pathname);
    for (const surface of ["article", "diktat-web"] as const) {
      const section = page.locator(`#${surface}`);
      await expect(section.locator('path[data-series-id="reference"]')).toHaveAttribute("stroke-dasharray", "8 6");
      await expect(section.locator('path[data-series-id="distance"]')).not.toHaveAttribute("stroke-dasharray");
      expect((await section.locator("annotation").allTextContents()).filter(text => text.includes("\\pu{m}"))).toHaveLength(2);
      await section.getByRole("heading").first().evaluate(element => element.scrollIntoView({ block: "start", behavior: "instant" }));
      await capture(page, testInfo, `${surface}-units-reference`);
    }
    const printed = page.locator("#diktat-print");
    await expect(printed.locator('svg path[stroke-dasharray="8 6"]')).toHaveCount(1);
    await printed.getByRole("heading").evaluate(element => element.scrollIntoView({ block: "start", behavior: "instant" }));
    await capture(page, testInfo, "diktat-print-reference");
    expect(errors).toEqual([]);
  });

  test(`inline AI offers the right recovery for each request state ${theme}`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const errors = await prepare(page, theme, "/visual-fixtures/structured-article");
    let disposition: "same_request" | "new_request" | "unavailable" | "uncertain" | undefined = "same_request";
    const requests: Record<string, unknown>[] = [];
    await page.route("**/api/zyra/chat", route => {
      requests.push(route.request().postDataJSON());
      const events = requests.length === 1
        ? [{ type: "data-error", data: { message: "Request status", retryDisposition: disposition, retryable: disposition === "same_request" || disposition === "new_request" } }]
        : [{ type: "data-session", sessionId: "inline-session" }, { type: "text-delta", textDelta: "Pembagian satu dengan empat memberi nilai 0,25." }, { type: "data-history", saved: true }];
      return route.fulfill({ contentType: "text/event-stream", body: tutorEvents(events) });
    });
    const states = [
      { disposition: "same_request", text: "Permintaan ini masih diproses.", action: "Periksa lagi" },
      { disposition: "new_request", text: "Permintaan ini gagal.", action: "Kirim ulang" },
      { disposition: "unavailable", text: "Zyra tidak dapat memuat jawaban untuk permintaan ini." },
      { disposition: "uncertain", text: "Status permintaan belum pasti." },
      { disposition: undefined, text: "Zyra tidak dapat menuntaskan permintaan ini." },
    ] as const;
    for (const state of states) {
      disposition = state.disposition;
      requests.length = 0;
      await finishLoad(page, articleRoute);
      const inline = await openArticleInline(page, testInfo.project.name === "mobile-380");
      const composer = inline.getByRole("textbox", { name: "Pertanyaan untuk Zyra" });
      await composer.fill("Jelaskan pembagian ini."); await composer.press("Enter");
      const alert = inline.getByRole("alert");
      await expect(alert).toContainText(state.text);
      await expect(alert).not.toContainText("Konteks materi atau penilaian berubah");
      expect(requests).toHaveLength(1);
      await expect(inline.getByRole("button", { name: "Hentikan jawaban" })).toHaveCount(0);
      if ("action" in state) {
        const retry = alert.getByRole("button", { name: state.action, exact: true });
        await expect(retry).toBeEnabled();
        await retry.focus();
        await expect(retry).toBeFocused();
      } else {
        await expect(alert.getByRole("button")).toHaveCount(0);
        await composer.focus();
      }
      await alert.scrollIntoViewIfNeeded();
      await capture(page, testInfo, `inline-${state.disposition ?? "terminal"}`);
      if ("action" in state) {
        await alert.getByRole("button", { name: state.action, exact: true }).click();
        await expect(inline.locator("[data-ai-ui-root]")).toContainText("Pembagian satu dengan empat");
        await expect(alert).toHaveCount(0);
        expect(requests).toHaveLength(2);
        expect(requests[1].question).toBe(requests[0].question);
        expect(requests[1].selectionContext).toEqual(requests[0].selectionContext);
        expect(requests[1].inlineConversationId).toBe(requests[0].inlineConversationId);
        if (state.disposition === "same_request") expect(requests[1].requestId).toBe(requests[0].requestId);
        else expect(requests[1].requestId).not.toBe(requests[0].requestId);
        await expect(inline.locator("[data-inline-zyra-turn]")).toHaveCount(1);
      }
    }
    expect(errors).toEqual([]);
  });
}
