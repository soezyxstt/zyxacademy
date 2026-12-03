import { expect, type Locator, type Page } from "@playwright/test";
import { zyraSceneExamples } from "../../prompts/zyra/scene-3d";
import { loadVisualFonts, mockFixtureBackground, mockInlineTutor, tutorEvents } from "./inline-zyra-fixture";
import { mockTerminal, mockZyraDrawer } from "./terminal-fixture";
import { openSceneReadouts, sceneCanvas, selectSceneSvg } from "./scene-3d-fixture";

type Placement = "quiz" | "tryout" | "article" | "sheet";
type Capture = (scene: Locator, filename: string) => Promise<unknown>;

function ui(id: "heat" | "washer" | "collision") {
  return { version: 1, layout: "compact", blocks: [{ type: "scene_3d", id, spec: zyraSceneExamples[id] }] };
}

async function open(page: Page, path: string) {
  const response = await page.goto(path, { timeout: 60_000 });
  expect(response?.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe(path.split("?")[0]);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await loadVisualFonts(page);
}

async function checkScene(scene: Locator, label: string, capture: Capture, verifyAnimation = false) {
  await expect(scene).toHaveAttribute("data-scene-view", "3d");
  const slider = scene.getByRole("slider", { name: label });
  const viewport = await selectSceneSvg(scene);
  const svg = viewport.locator("svg");
  const readouts = (await openSceneReadouts(scene)).getByRole("definition").nth(verifyAnimation ? 1 : 0);
  const initial = await slider.inputValue();
  const firstReadout = await readouts.textContent();
  const geometry = await svg.innerHTML();
  await viewport.press("ArrowRight");
  await expect.poll(() => svg.innerHTML()).not.toBe(geometry);
  await slider.press("ArrowRight");
  const changed = await slider.inputValue();
  expect(changed).not.toBe(initial);
  if (!verifyAnimation) await expect(readouts).not.toHaveText(firstReadout ?? "");
  await scene.scrollIntoViewIfNeeded();
  await scene.getByRole("button", { name: "Aktifkan 3D WebGL" }).click();
  await expect(scene.locator(sceneCanvas)).toBeVisible({ timeout: 15_000 });
  await capture(scene, "3d");

  await scene.getByText("2D", { exact: true }).click();
  await expect(scene).toHaveAttribute("data-scene-view", "2d");
  await expect(slider).toHaveValue(changed);
  await expect(readouts).toBeVisible();
  await scene.scrollIntoViewIfNeeded();
  await capture(scene, "2d");

  if (verifyAnimation) {
    await scene.getByRole("slider", { name: "Waktu animasi" }).press("End");
    await expect(readouts).not.toHaveText(firstReadout ?? "");
  }
  await scene.getByText("3D", { exact: true }).click();
  await expect(slider).toHaveValue(changed);
}

export async function verifyZyraScenes(page: Page, placement: Placement, theme: "light" | "dark", capture: Capture) {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.addInitScript(value => { if (window.top === window) localStorage.setItem("theme", value); }, theme);
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await mockFixtureBackground(page);
  await page.route("**/api/auth/get-session**", route => route.fulfill({ json: null }));

  if (placement === "quiz" || placement === "tryout") {
    await page.route("**/api/zyra/explanation-inline", route => {
      expect(route.request().postDataJSON().context).toMatchObject({
        assessmentKind: placement,
        assessmentId: "fixture-assessment",
        questionId: "q1",
        attemptId: "fixture-attempt",
        intent: "visualize",
      });
      const input = { mode: "replace", spec: ui("collision") };
      return route.fulfill({
        headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
        body: tutorEvents([
          { type: "start", messageId: "helper-message" },
          { type: "start-step" },
          { type: "tool-input-available", toolCallId: "scene", toolName: "render_helper_ui", input },
          { type: "tool-output-available", toolCallId: "scene", output: { ok: true, ...input } },
          { type: "finish-step" },
          { type: "finish", finishReason: "stop" },
        ]),
      });
    });
    await open(page, `/visual-fixtures/zyra-learning?assessment=${placement}`);
    await expect(page.locator("[data-zyra-hydrated=true]")).toBeVisible();
    await checkScene(page.locator("[data-assessment-scene-3d]").first(), "Batas atas", (scene, view) => capture(scene, `authored-${view}`));
    await page.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Buat visualisasi" }).click();
    await checkScene(page.locator("[data-zyra-inline-ui] [data-assessment-scene-3d]"), "Pergeseran awal", (scene, view) => capture(scene, `helper-${view}`), true);
  } else {
    if (placement === "article") {
      await mockInlineTutor(page, "/visual-fixtures/structured-article", "visual-student");
      await page.route("**/api/student/articles/visual-article/progress**", route => route.fulfill({ json: { maxReadPercent: 0, completed: false, timeSpentSeconds: 0 } }));
    } else {
      await mockTerminal(page);
      await mockZyraDrawer(page);
      await page.addInitScript(() => {
        if (window.top === window) localStorage.setItem("zyra_tutor_sidebar_width", "360");
      });
      await page.route("**/coding/runtime-frame**", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Terminal fixture</title>" }));
    }
    await page.route("**/api/zyra/chat", route => route.fulfill({ contentType: "text/event-stream", body: tutorEvents([
      { type: "data-session", sessionId: "inline-session" },
      { type: "text-delta", textDelta: "Geser ketebalan batang dan bandingkan laju kalor." },
      { type: "data-ui", uiSpec: ui("heat") },
      { type: "data-history", saved: true },
    ]) }));
    if (placement === "article") {
      await open(page, "/visual-fixtures/structured-article?mode=student&section=bilangan-real-dan-representasi");
      const paragraph = page.locator("main p").filter({ hasText: "Bilangan real mencakup" }).first();
      await paragraph.scrollIntoViewIfNeeded();
      const mobile = (page.viewportSize()?.width ?? 0) === 380;
      const toolbar = page.locator(mobile ? '[data-slot="zyra-mobile-selection"]' : '[data-slot="popover-content"]');
      await expect.poll(async () => {
        await paragraph.evaluate(element => {
          const node = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
          const range = document.createRange();
          range.setStart(node, 0);
          range.setEnd(node, 54);
          window.getSelection()!.removeAllRanges();
          window.getSelection()!.addRange(range);
          document.dispatchEvent(new Event("selectionchange"));
        });
        if (!mobile) await paragraph.dispatchEvent("mouseup");
        return toolbar.isVisible();
      }).toBe(true);
      await toolbar.getByRole("button", { name: "Tanya Zyra", exact: true }).click();
      const input = page.getByRole("textbox", { name: "Pertanyaan untuk Zyra" });
      await input.fill("Buat visualisasi 3D.");
      await input.press("Enter");
    } else {
      await open(page, "/visual-fixtures/coding?terminal=1");
      await page.getByRole("button", { name: "Buka Zyra" }).click();
      const sheet = page.getByRole("complementary", { name: "Asisten belajar Zyra" });
      await sheet.getByRole("radio", { name: "Tutor", exact: true }).click();
      const input = sheet.getByRole("textbox", { name: "Tanyakan materi atau rumus..." });
      await input.fill("Buat visualisasi 3D.");
      await input.press("Enter");
    }
    await checkScene(page.locator("[data-ai-ui-root] [data-assessment-scene-3d]"), "Ketebalan", capture);
  }
  expect(errors).toEqual([]);
}
