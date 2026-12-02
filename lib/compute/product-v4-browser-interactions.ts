import type { Locator, Page } from "playwright-core";
import type { VisualSpec } from "@/lib/materials/visual-contract";
import { deriveEpsilonDelta } from "@/lib/materials/epsilon-delta";

export async function fontsReady(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const used = new Map<string, string>();
    for (const element of document.querySelectorAll("main, main p, main button, main input, main h1, main h2, main h3, main h4, main h5, main h6, main dt, main dd, main th, main td, main li, main label, main summary, main strong, main em, main .katex span")) {
      const style = getComputedStyle(element);
      const family = style.fontFamily.split(",")[0];
      used.set(`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${family}`, element.textContent?.slice(0, 200) || "x");
    }
    // Unused local fallback faces can be absent on Linux; required rendered fonts must load.
    await Promise.all([...used].map(async ([font, text]) => {
      await document.fonts.load(font, text);
      if (!document.fonts.check(font, text)) throw new Error("VERIFICATION_REQUIRED_FONT_UNAVAILABLE");
    }));
  });
}
export async function waitForProductV4Visuals(page: Page, visuals: readonly VisualSpec[], requireAll = true): Promise<void> {
  const pending = new Map(visuals.filter(visual => visual.kind === "interactive_scene").map(visual => [visual.id, visual]));
  for (const figure of await page.locator("main figure").all()) {
    await figure.scrollIntoViewIfNeeded();
    const id = await figure.getAttribute("id");
    const scene = id ? pending.get(id) : undefined;
    if (!scene || scene.kind !== "interactive_scene") continue;
    try {
      await page.waitForFunction(({ id, controls, playback }) => {
        const figure = [...document.querySelectorAll("main figure")].find(element => element.id === id);
        const root = figure?.querySelector("[data-interactive-scene]");
        if (!root?.querySelector(":scope > svg[role='group']")) return false;
        const namedAction = (action: string) => {
          const button = root.querySelector(`button[data-scene-action="${action}"]`);
          return Boolean(button?.getAttribute("aria-label")?.trim() || button?.textContent?.trim());
        };
        return root.querySelectorAll("[role='slider'], [data-scene-control]").length === controls &&
          namedAction("reset") && namedAction("alternative") && (!playback || namedAction("playback"));
      }, { id: scene.id, controls: scene.parameters.length, playback: Boolean(scene.time) }, { timeout: 15000 });
    } catch {
      throw new Error(`VERIFICATION_INTERACTIVE_SCENE_NOT_READY:${scene.id}`);
    }
    pending.delete(scene.id);
  }
  if (requireAll && pending.size) throw new Error(`VERIFICATION_INTERACTIVE_SCENE_NOT_READY:${pending.keys().next().value}`);
}

const resetButtonName = /^Reset(?: parameters?| visual(?:ization)?)?$/;

async function clickSceneReset(reset: Locator) {
  if (!await reset.count() || !await reset.isEnabled()) throw new Error("VERIFICATION_RESET_FAILED");
  await reset.click();
}

function resetForSceneParameter(parameter: Locator) {
  return parameter.locator("xpath=ancestor::div[@data-interactive-scene][1]").locator('button[data-scene-action="reset"]');
}

export async function exerciseProductV4WebState(page: Page, state: string): Promise<boolean> {
  const interactiveStates = ["changed", "reset", "keyboard"];
  if (interactiveStates.includes(state)) {
    const parameters = page.getByRole("button", { name: /^Parameters?$/ });
    if (await parameters.count() && await parameters.getAttribute("aria-expanded") !== "true") await parameters.click();
    if (!await page.getByRole("slider").count()) {
      const activate = page.getByRole("button", { name: /^(Interaksi grafik|Graph interaction)$/ });
      if (await activate.count()) await activate.click();
    }
  }
  const epsilon = page.getByRole("slider", { name: "Toleransi epsilon", exact: true });
  const slider = await epsilon.count() ? epsilon : page.getByRole("slider").first();
  if (["changed", "epsilon-minimum", "epsilon-maximum", "resolution-limited", "reset", "keyboard"].includes(state)) {
    if (!await slider.count()) {
      if (!["changed", "reset", "keyboard"].includes(state)) return false;
      const control = page.locator("main [data-interactive-scene] [data-scene-control]").first();
      if (await control.count()) {
        const before = await control.textContent();
        const pressed = await control.getAttribute("aria-pressed");
        await control.focus();
        if (pressed !== null) await control.press("Space");
        else { await control.press("Space"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); }
        const changed = pressed !== null ? await control.getAttribute("aria-pressed") !== pressed : await control.textContent() !== before;
        if (!changed) return false;
        if (state === "reset") {
          await clickSceneReset(resetForSceneParameter(control));
          if ((pressed !== null ? await control.getAttribute("aria-pressed") !== pressed : await control.textContent() !== before)) throw new Error("VERIFICATION_RESET_FAILED");
        }
        return true;
      }
      const plot = page.locator("main svg[tabindex='0']").first();
      if (!await plot.count()) return false;
      const before = await plot.innerHTML();
      await plot.focus();
      await plot.press("ArrowRight");
      if (await plot.innerHTML() === before) return false;
      if (state === "reset") { await plot.press("0"); if (await plot.innerHTML() !== before) throw new Error("VERIFICATION_RESET_FAILED"); }
      return true;
    }
    const original = await slider.inputValue().catch(async () => await slider.getAttribute("aria-valuenow") ?? "");
    if (["epsilon-minimum", "epsilon-maximum", "resolution-limited"].includes(state)) {
      await slider.focus();
      await slider.press(state === "epsilon-maximum" ? "End" : "Home");
    } else {
      await slider.focus();
      await slider.press("ArrowRight");
    }
    let changed = await slider.inputValue().catch(async () => await slider.getAttribute("aria-valuenow") ?? "");
    if (["changed", "keyboard", "reset"].includes(state) && changed === original) { await slider.press("ArrowLeft"); changed = await slider.inputValue().catch(async () => await slider.getAttribute("aria-valuenow") ?? ""); }
    if (["changed", "keyboard", "reset"].includes(state) && changed === original) return false;
    if (state === "reset") {
      const sceneReset = resetForSceneParameter(slider);
      if (await sceneReset.count()) await clickSceneReset(sceneReset);
      else {
        const reset = page.getByRole("button", { name: resetButtonName }).first();
        if (!await reset.count()) return false;
        await reset.click();
      }
      const restored = await slider.inputValue().catch(async () => await slider.getAttribute("aria-valuenow") ?? "");
      if (restored !== original) throw new Error("VERIFICATION_RESET_FAILED");
    }
    if (state === "resolution-limited" && !await page.getByText(/Delta belum dapat dijamin/).count()) return false;
  }
  if (state === "fallback") {
    const visibleFallback = page.locator("main [data-visual-fallback]:visible");
    if (await visibleFallback.count()) return true;
    const alternative = page.locator('main [data-interactive-scene] button[data-scene-action="alternative"]').first();
    const fallback = await alternative.count() ? alternative : page.getByRole("button", { name: /Tampilkan tabel nilai|Show value table/ }).first();
    if (!await fallback.count()) return false;
    await fallback.click();
    if (!await page.locator("main [data-visual-fallback]:visible").count() && !await page.getByRole("table").count()) return false;
  }
  if (state === "keyboard-and-text-zoom") {
    await page.evaluate(async () => {
      const sample = document.querySelector("main p") ?? document.querySelector("main");
      const originalSize = sample ? parseFloat(getComputedStyle(sample).fontSize) : 0;
      // Pixel typography tokens need explicit text scaling; diagram coordinates retain their own zoom controls.
      const sizes = [...document.querySelectorAll<HTMLElement>("main, main *")].filter(element => !element.closest(".katex, svg, .jxgbox")).map(element => {
        const style = getComputedStyle(element);
        return { element, fontSize: parseFloat(style.fontSize), lineHeight: parseFloat(style.lineHeight) };
      });
      for (const { element, fontSize, lineHeight } of sizes) {
        element.style.fontSize = `${fontSize * 2}px`;
        if (Number.isFinite(lineHeight)) element.style.lineHeight = `${lineHeight * 2}px`;
      }
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      if (sample && parseFloat(getComputedStyle(sample).fontSize) < originalSize * 1.99) throw new Error(`VERIFICATION_TEXT_ZOOM_NOT_APPLIED:${originalSize}:${getComputedStyle(sample).fontSize}:${sample.getAttribute("style")}`);
    });
    const control = page.locator("main button,main input,main [tabindex='0']").first();
    if (await control.count()) { await control.focus(); await page.keyboard.press("Tab"); }
  }
  return true;
}

export function inspectProductV4WebDocument() {
  const issues: string[] = [];
  if (document.querySelector(".katex-error")) issues.push("MATH_RENDER_ERROR");
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth) issues.push("PAGE_OVERFLOW");
  const width = document.documentElement.clientWidth;
  const elements = [...document.querySelectorAll("main [data-article-parts], main [data-part-id], main .markdown-article, main p, main dl, main dd")];
  if (elements.some(element => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && (box.left < -1 || box.right > width + 1);
  })) issues.push("CONTENT_CLIPPED_BY_VIEWPORT");
  if ([...document.images].some(image => !image.complete || image.naturalWidth === 0)) issues.push("IMAGE_NOT_READY");
  for (const scene of document.querySelectorAll<SVGSVGElement>("[data-interactive-scene] > svg")) {
    if (!scene.getClientRects().length) continue;
    const viewport = scene.getBoundingClientRect();
    const outside = (box: DOMRect, bounds: DOMRect) =>
      box.left < bounds.left - 1 || box.top < bounds.top - 1 || box.right > bounds.right + 1 || box.bottom > bounds.bottom + 1;
    let clipped = false;
    const labels = [...scene.querySelectorAll("[data-scene-label]")]
      .map(label => {
        const wrapper = label.localName === "foreignObject" ? label.firstElementChild : null;
        const box = (wrapper ?? label).getBoundingClientRect();
        if (wrapper) {
          type Edges = Pick<DOMRect, "left" | "top" | "right" | "bottom">;
          const edges = { left: box.left, top: box.top, right: box.right, bottom: box.bottom };
          const include = (rect: DOMRect, clip: Edges) => {
            const left = Math.max(rect.left, clip.left), right = Math.min(rect.right, clip.right);
            const top = Math.max(rect.top, clip.top), bottom = Math.min(rect.bottom, clip.bottom);
            if (left >= right || top >= bottom) return;
            edges.left = Math.min(edges.left, left);
            edges.top = Math.min(edges.top, top);
            edges.right = Math.max(edges.right, right);
            edges.bottom = Math.max(edges.bottom, bottom);
          };
          // Measure visible paint after KaTeX's inner clips, before the scene or label frame can clip it.
          const clipsOverflow = /^(hidden|clip|scroll|auto)$/;
          const range = document.createRange();
          const measure = (element: Element, clip: Edges) => {
            if (element.matches(".katex-mathml, .sr-only, [hidden]")) return;
            const style = getComputedStyle(element);
            if (style.display === "none" || style.visibility !== "visible" || Number(style.opacity) === 0) return;
            const rect = element.getBoundingClientRect();
            include(rect, clip);
            const clipX = clipsOverflow.test(style.overflowX), clipY = clipsOverflow.test(style.overflowY);
            const childClip = {
              left: clipX ? Math.max(clip.left, rect.left) : clip.left,
              right: clipX ? Math.min(clip.right, rect.right) : clip.right,
              top: clipY ? Math.max(clip.top, rect.top) : clip.top,
              bottom: clipY ? Math.min(clip.bottom, rect.bottom) : clip.bottom,
            };
            for (const child of element.childNodes) {
              if (child instanceof Element) measure(child, childClip);
              else if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) {
                range.selectNodeContents(child);
                for (const textRect of range.getClientRects()) include(textRect, childClip);
              }
            }
          };
          measure(wrapper, { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity });
          box.x = edges.left;
          box.y = edges.top;
          box.width = edges.right - edges.left;
          box.height = edges.bottom - edges.top;
        }
        if (box.width > 0 && box.height > 0 && (outside(box, viewport) ||
          (label.localName === "foreignObject" && getComputedStyle(label).overflow !== "visible" && outside(box, label.getBoundingClientRect())))) clipped = true;
        return box;
      })
      .filter(box => box.width > 0 && box.height > 0);
    if (clipped) issues.push("INTERACTIVE_SCENE_LABEL_CLIPPED");
    if (!labels.length) continue;
    const strokes = [...scene.querySelectorAll<SVGGeometryElement>("line, polyline, path")].flatMap(stroke => {
      if (stroke.closest("[data-scene-label]")) return [];
      const style = getComputedStyle(stroke);
      const matrix = stroke.getScreenCTM();
      if (!matrix || !stroke.getClientRects().length || style.visibility !== "visible" ||
        style.stroke === "none" || Number(style.strokeOpacity) === 0 || Number(style.opacity) === 0) return [];
      const scale = Math.hypot(matrix.a, matrix.b);
      const radius = parseFloat(style.strokeWidth) * scale / 2;
      if (!(radius > 0)) return [];
      const segment = (start: DOMPoint, end: DOMPoint) =>
        ({ start: start.matrixTransform(matrix), end: end.matrixTransform(matrix), radius });
      if (stroke.localName === "line") {
        const line = stroke as SVGLineElement;
        return [segment(new DOMPoint(line.x1.baseVal.value, line.y1.baseVal.value), new DOMPoint(line.x2.baseVal.value, line.y2.baseVal.value))];
      }
      if (stroke.localName === "polyline") {
        const { points } = stroke as SVGPolylineElement;
        return Array.from({ length: Math.max(0, points.numberOfItems - 1) }, (_, index) => segment(points.getItem(index), points.getItem(index + 1)));
      }
      const path = stroke as SVGPathElement;
      const length = path.getTotalLength();
      if (!Number.isFinite(length) || length <= 0) return [];
      const steps = Math.min(512, Math.max(1, Math.ceil(length * scale / 2)));
      const step = length / steps;
      let previous = path.getPointAtLength(0);
      const segments: ReturnType<typeof segment>[] = [];
      for (let index = 1; index <= steps; index++) {
        const point = path.getPointAtLength(index * step);
        // A path can jump to a new subpath without adding any stroke length.
        if (Math.hypot(point.x - previous.x, point.y - previous.y) <= step * 1.01) segments.push(segment(previous, point));
        previous = point;
      }
      return segments;
    });
    if (labels.some((box, index) => labels.slice(0, index).some(other =>
      box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top))) {
      issues.push("INTERACTIVE_SCENE_LABEL_OVERLAP");
    }
    if (labels.some(box => strokes.some(({ start, end, radius }) => {
      const left = box.left - radius, right = box.right + radius;
      const top = box.top - radius, bottom = box.bottom + radius;
      if (Math.max(start.x, end.x) < left || Math.min(start.x, end.x) > right ||
          Math.max(start.y, end.y) < top || Math.min(start.y, end.y) > bottom) return false;
      const dx = end.x - start.x, dy = end.y - start.y;
      const sides = [left, right].flatMap(x => [top, bottom].map(y => dx * (y - start.y) - dy * (x - start.x)));
      return Math.min(...sides) <= 0 && Math.max(...sides) >= 0;
    }))) issues.push("INTERACTIVE_SCENE_LABEL_LINE_OVERLAP");
  }
  return { issues, inspectedElements: elements.length, partCount: document.querySelectorAll("main [data-part-id]").length, mathCount: document.querySelectorAll("main .katex").length, imageCount: document.images.length };
}

export interface VisualSmokeObservation { state: string; exercised: true; document: ReturnType<typeof inspectProductV4WebDocument> }
export async function exerciseProductV4GraphSmoke(page: Page, visual: VisualSpec, ports = {
  exercise: exerciseProductV4WebState,
  inspect: async (page: Page) => {
    await fontsReady(page);
    const math = await page.evaluate(inspectProductV4DisplayMath, "visual-smoke");
    const document = await page.evaluate(inspectProductV4WebDocument);
    if (math.length || document.issues.length) throw new Error([...math, ...document.issues].join(","));
    return document;
  },
  restore: async (page: Page) => {
    const sceneReset = page.locator('main [data-interactive-scene] button[data-scene-action="reset"]').first();
    if (await sceneReset.count()) {
      await clickSceneReset(sceneReset);
      return;
    }
    const reset = page.getByRole("button", { name: resetButtonName }).first();
    if (await reset.count()) await reset.click();
    else {
      const plot = page.locator("main svg[tabindex='0']").first();
      if (!await plot.count()) throw new Error("VERIFICATION_RESET_UNSUPPORTED");
      await plot.focus(); await plot.press("0");
    }
  },
}) {
  const interactive = visual.kind === "epsilon_delta_graph" || ("interactive" in visual && visual.interactive);
  const epsilonStates = visual.kind === "epsilon_delta_graph" ? ["epsilon-minimum", "epsilon-maximum", ...([visual.defaultEpsilon * 0.1 || visual.defaultEpsilon, visual.defaultEpsilon, Math.min(visual.bounds.yMax - visual.limitValue, visual.limitValue - visual.bounds.yMin, visual.defaultEpsilon * 2.2)].some(value => deriveEpsilonDelta(visual, value).status === "resolution_limited") ? ["resolution-limited"] : [])] : [];
  const states = ["default", ...(interactive ? ["changed", "reset", "keyboard"] : []), ...epsilonStates, "fallback"];
  const observations: VisualSmokeObservation[] = [];
  for (const state of states) {
    if (!await ports.exercise(page, state)) throw new Error(`VERIFICATION_VISUAL_STATE_UNSUPPORTED:${state}`);
    observations.push({ state, exercised: true, document: await ports.inspect(page) });
    // The reset exercise already verifies that the parameter returned to its initial value.
    if (!["default", "fallback", "reset"].includes(state)) await ports.restore(page);
  }
  return observations;
}

export function inspectProductV4DisplayMath(state: string): string[] {
  for (const formula of document.querySelectorAll<HTMLElement>("main .katex-display, main .katex-display .katex-html")) {
    for (let element: HTMLElement | null = formula; element && element.tagName !== "MAIN"; element = element.parentElement) {
      if (element.clientWidth === 0 || element.scrollWidth <= element.clientWidth + 1) continue;
      const style = getComputedStyle(element);
      if (style.overflowX === "visible") continue;
      if (state === "reading-order-and-math") return ["DISPLAY_MATH_OVERFLOW"];
      if (!["auto", "scroll"].includes(style.overflowX) || element.tabIndex < 0 || !element.getAttribute("aria-label")?.trim() || style.scrollbarWidth === "none") return [`DISPLAY_MATH_SCROLL_INACCESSIBLE:${element.closest?.("[data-part-id]")?.id ?? element.tagName}:${style.overflowX}`];
    }
  }
  return [];
}

export async function exerciseProductV4MathScroll(page: Page): Promise<void> {
  for (const formula of await page.locator("main .katex-display").all()) {
    const overflowing = await formula.evaluate(element => {
      for (let current: HTMLElement | null = element as HTMLElement; current && current.tagName !== "MAIN"; current = current.parentElement) {
        if (current.clientWidth > 0 && current.scrollWidth > current.clientWidth + 1 && ["auto", "scroll"].includes(getComputedStyle(current).overflowX)) {
          current.focus();
          current.scrollLeft = 0;
          return true;
        }
      }
      return false;
    });
    if (!overflowing) continue;
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => document.activeElement instanceof HTMLElement && document.activeElement.scrollLeft > 0);
    await formula.evaluate(element => {
      for (let current: HTMLElement | null = element as HTMLElement; current && current.tagName !== "MAIN"; current = current.parentElement) current.scrollLeft = 0;
    });
  }
}
