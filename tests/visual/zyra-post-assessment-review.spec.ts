import { expect, test, type Page } from "@playwright/test";
import { buildFixture } from "./fixtures/interactive-document-build";
import { loadVisualFonts } from "./inline-zyra-fixture";
import { zyraSceneExamples } from "@/prompts/zyra/scene-3d";
const origin = "http://zyra-assessment-review.invalid";
let bundle: Awaited<ReturnType<typeof buildFixture>>;
const browserErrors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  browserErrors.set(page, errors);
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
});
test.afterEach(async ({ page }) => {
  expect(browserErrors.get(page)).toEqual([]);
});
test.beforeAll(async () => {
  test.setTimeout(120_000);
  bundle = await buildFixture("tests/visual/fixtures/zyra-post-assessment-review.tsx");
});
for (const state of ["released","essay","held"]) {
  test(`Zyra post-submit review: ${state}`, async ({page},info) => {
    await page.route(origin + "/**", route => route.fulfill({contentType:"text/html",
      body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>'}));
    expect((await page.goto(origin + "/?state=" + state))?.ok()).toBe(true);
    expect(page.url()).toBe(origin + "/?state=" + state);
    await page.addStyleTag({content:bundle.styles});
    await loadVisualFonts(page);
    await page.addScriptTag({content:bundle.script});
    const panel = page.getByRole("region", {name: state === "held" ? "Zyra review" : "Ulasan Zyra"});
    await expect(panel).toBeVisible();
    if (state === "held") {
      await expect(panel.getByText(/release schedule/)).toBeVisible();
      await expect(panel.getByRole("link")).toHaveCount(0);
      await expect(panel.getByRole("button", { name: /Chart data/ })).toHaveCount(0);
      await expect(panel.getByText(/Volume tetap/)).toHaveCount(0);
    } else {
      await expect(panel.getByText("Lampiran diterima:")).toBeVisible();
      await expect(panel.getByText("Tidak ada jawaban terkirim:")).toBeVisible();
      await expect(panel.getByRole("link",{name:"Soal 3",exact:true})).toHaveAttribute("href","/review?q=3#assessment-answer-review");
      if (state === "released") {
        await expect(panel.getByText("B. Volume tetap")).toBeVisible();
        await expect(panel.getByRole("link",{name:"Bahas soal 2"})).toBeVisible();
      } else {
        const name = "Data grafik (Hasil penilaian)";
        const data = panel.getByRole("button", { name });
        await expect(data).toHaveAttribute("aria-expanded", "false");
        await data.press("Enter");
        await expect(data).toBeFocused();
        await expect(panel.getByRole("table", { name }).getByRole("row", { name: "Benar 0" })).toBeVisible();
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({path:info.outputPath("zyra-review-"+state+".png"),animations:"disabled"});
  });
}

for (const theme of ["light", "dark"] as const) {
  test(`inline review without authored visuals in ${theme}`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.route(origin + "/**", route => route.fulfill({ contentType: "text/html",
      body: `<!doctype html><html class="${theme === "dark" ? "dark" : ""}"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>` }));
    let calls = 0;
    await page.route(origin + "/api/zyra/explanation-inline", async (route) => {
      const n = ++calls;
      const request = route.request().postDataJSON();
      expect(request.context).toMatchObject({ intent: "visualize", responseLocale: "id" });
      const input = { mode: "replace", spec: { version: 1, blocks: [{ id: "washer", type: "scene_3d", spec: zyraSceneExamples.washer }] } };
      const responseText = n === 1 ? "Zyra belum bisa membuat visual baru. Coba sebutkan fungsi atau sumbu." : "Amati luas cincin saat batas atas berubah.";
      const events = [
        { type: "start", messageId: `reply-${n}` },
        ...(n === 2 ? [
          { type: "tool-input-available", toolCallId: "washer-tool", toolName: "render_helper_ui", input },
          { type: "tool-output-available", toolCallId: "washer-tool", output: { ok: true, ...input } },
        ] : []),
        { type: "text-start", id: "answer" }, { type: "text-delta", id: "answer", delta: responseText },
        { type: "text-end", id: "answer" }, { type: "finish", finishReason: "stop" },
      ];
      await route.fulfill({
        headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
        body: events.map(event => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n",
      });
    });
    expect((await page.goto(origin + "/?state=inline"))?.ok()).toBe(true);
    expect(page.url()).toBe(origin + "/?state=inline");
    await page.addStyleTag({ content: bundle.styles });
    await loadVisualFonts(page);
    await page.addScriptTag({ content: bundle.script });
    await expect(page.locator("[data-assessment-scene-3d]")).toHaveCount(0);
    await page.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Buat visualisasi" }).click();
    const thread = page.getByRole("region", { name: "Penjelasan Zyra" });
    await expect(thread.getByText(/Zyra belum bisa membuat visual baru/)).toBeVisible();
    await expect(thread.locator("[data-zyra-inline-ui]")).toHaveCount(0);
    await thread.screenshot({ path: info.outputPath("visual-fallback.png"), animations: "disabled" });
    await thread.getByRole("textbox", { name: "Pertanyaan lanjutan untuk Zyra" }).fill("Buat adegan 3D cincin terhadap sumbu x");
    await thread.getByRole("button", { name: "Kirim pertanyaan lanjutan" }).click();
    await expect(thread.getByText("Amati luas cincin saat batas atas berubah.")).toBeVisible();
    const scene = thread.locator("[data-assessment-scene-3d]");
    await expect(scene).toBeVisible();
    const bound = scene.getByRole("slider", { name: "Batas atas" });
    const initial = await bound.inputValue();
    await bound.press("ArrowLeft");
    await expect(bound).not.toHaveValue(initial);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await thread.screenshot({ path: info.outputPath("visual-generated.png"), animations: "disabled" });
  });
}
