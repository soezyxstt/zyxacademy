import { CHAPTER_DIKTAT_MAX_PAGES, EXAM_DIKTAT_MAX_PAGES, isExamDiktat } from "@/lib/materials/diktat-renderer-policy";
import { assertVerificationBrowserIdentity } from "./product-v4-browser-config";
import { isHostedComputeRuntime } from "./runtime";
import { chromium, type Page } from "playwright-core";
import { randomBytes } from "node:crypto";
import type { BrowserContext } from "playwright-core";
import { parseStoredPdfPages } from "./pdf-pages";
import { deriveProductV4VerificationPlan, assertProductV4VerificationCurrent, formativeDocumentFields, productV4PrintPageLimit, type ProductV4ObservedCheck, type ProductV4VerificationPlan, type ProductV4VerificationRequirement } from "@/lib/bundle/product-v4-verification";
import { assertNoHiddenFormativeDocuments, documentInteractionSnapshot, executeFormativeDocumentCheck, waitForDocumentInteraction } from "./product-v4-formative-verification";
import { productBundleManifestSchema, productEntitySchema, productDependencySchema, deterministicProductSerialization, type ProductEntity } from "@/lib/bundle/product-validator";
import { verificationPreviewSchema } from "@/lib/materials/verification-preview";
import { flattenArticleParts, type ArticlePart } from "@/lib/materials/article-parts";
import { parseInteractiveDocumentsInMarkdown } from "@/lib/materials/interactive-document-markdown";
import type { VisualSpec } from "@/lib/materials/visual-contract";
import { deriveEpsilonDelta } from "@/lib/materials/epsilon-delta";
import { compileProductDiktatHtml, PRODUCT_DIKTAT_FOOTER_TEMPLATE } from "@/lib/bundle/product-diktat-pdf";
import { inspectDiktatPrintReadiness } from "@/lib/materials/diktat-print-readiness";
import type { DiktatSourceFigureAssets } from "@/lib/materials/diktat-static-visual";
import { z } from "zod";
import { acquireConfiguredVerificationBrowser, type VerificationBrowserSession } from "./product-v4-browser-session";
import { assertProductV4RuntimeFingerprint, expectedChromiumRuntime, resolveProductV4LoadedRuntime, type ProductV4RuntimeFingerprint } from "./product-v4-runtime-binding";
import { interactiveDocumentResponse, verifyAdmittedInteractiveDocumentAsset } from "@/lib/materials/interactive-document-verified";
import { productV4DocumentPairKey } from "./product-v4-document-wire";
import { renderProductV4PrintArtifacts } from "./product-v4-print-artifacts";

declare const __ZYX_VERIFICATION_BUILD_RUNTIME__: { fingerprint: ProductV4RuntimeFingerprint; chromium: { browserVersion: string; revision: string } } | undefined;

const deployed = isHostedComputeRuntime();
const embeddedRuntime = typeof __ZYX_VERIFICATION_BUILD_RUNTIME__ === "undefined" ? undefined : __ZYX_VERIFICATION_BUILD_RUNTIME__;
const loadedRuntime = resolveProductV4LoadedRuntime(embeddedRuntime?.fingerprint);
const loadedBrowserRuntime = embeddedRuntime?.chromium ?? (deployed ? undefined : expectedChromiumRuntime());
let browser: Promise<VerificationBrowserSession> | undefined;
const bundleSchema = z.object({ manifest: productBundleManifestSchema, products: z.array(productEntitySchema).max(500), dependencies: z.array(productDependencySchema).max(5000) });
export function validateVerificationBaseUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("VERIFICATION_BASE_ORIGIN_INVALID");
  return url.origin;
}
export function validateDeployedVerificationBaseUrl(value: string): string {
  const url = new URL(value);
  if (!["https://staging.zyxacademy.com", "https://www.zyxacademy.com", "https://zyx-neon-migration.vercel.app"].includes(url.origin) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) throw new Error("VERIFICATION_BASE_ORIGIN_INVALID");
  return url.origin;
}
export async function authenticateVerificationBrowser(context: BrowserContext, accessUrl: string, baseUrl: string): Promise<void> {
  try {
    let url = new URL(accessUrl);
    if (url.origin !== baseUrl || url.username || url.password || url.hash) throw new Error();
    let authenticated = false;
    for (let redirects = 0; redirects < 6; redirects++) {
      const response = await context.request.get(url.href, { maxRedirects: 0, timeout: 30_000 });
      if (response.status() >= 300 && response.status() < 400) {
        url = new URL(response.headers().location, url);
        if (url.origin !== baseUrl || url.username || url.password || url.hash) throw new Error();
      } else { authenticated = response.ok(); break; }
    }
    if (!authenticated) throw new Error();
  } catch { await context.close().catch(() => {}); throw new Error("VERIFICATION_BROWSER_ACCESS_FAILED"); }
}

export function isLocalPlaywrightVerification(env: Record<string, string | undefined> = process.env, isHosted = deployed): boolean {
  if (env.AUTHORING_VERIFICATION_BROWSER_PROVIDER !== "local_playwright") return false;
  if (isHosted || env.ZYX_COMPUTE_RUNTIME || env.VERCEL || env.K_SERVICE || env.GITHUB_ACTIONS === "true") throw new Error("VERIFICATION_LOCAL_OPERATOR_REQUIRED");
  return true;
}
export function resolveVerificationBaseUrl(value: string, env: Record<string, string | undefined> = process.env, isDeployed = deployed): string {
  isLocalPlaywrightVerification(env, isDeployed);
  return isDeployed || env.AUTHORING_VERIFICATION_BROWSER_PROVIDER ? validateDeployedVerificationBaseUrl(value) : validateVerificationBaseUrl(value);
}
async function launchVerificationBrowser() {
  if (isLocalPlaywrightVerification() || (!deployed && !process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER)) {
    const browser = await chromium.launch({ headless: true });
    return { browser, close: () => browser.close() };
  }
  return acquireConfiguredVerificationBrowser();
}
export async function closeProductV4BrowserRunner() {
  const pending = browser;
  browser = undefined;
  if (pending) await (await pending).close();
}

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
        const names = [...root.querySelectorAll("button")].map(button => button.getAttribute("aria-label") || button.textContent?.trim());
        return root.querySelectorAll("[role='slider'], [data-scene-control]").length === controls &&
          names.includes("Reset") && names.includes("Tampilkan alternatif") && (!playback || names.includes("Putar"));
      }, { id: scene.id, controls: scene.parameters.length, playback: Boolean(scene.time) }, { timeout: 15000 });
    } catch {
      throw new Error(`VERIFICATION_INTERACTIVE_SCENE_NOT_READY:${scene.id}`);
    }
    pending.delete(scene.id);
  }
  if (requireAll && pending.size) throw new Error(`VERIFICATION_INTERACTIVE_SCENE_NOT_READY:${pending.keys().next().value}`);
}

export async function captureProductV4WebState(page: Page, checkId: string, count: 1 | 3 = 3) {
  const height = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
  const viewport = page.viewportSize();
  if (!viewport || !Number.isFinite(height) || height <= 0) throw new Error("VERIFICATION_CAPTURE_HEIGHT_INVALID");
  const end = Math.max(0, height - viewport.height);
  const positions = [...new Set(count === 1 ? [0] : [0, Math.floor(end / 2), end])];
  const artifacts: ProductV4ObservedCheck["artifacts"] = [];
  const session = await page.context().newCDPSession(page);
  try {
    // Full DOM is inspected separately; PNGs are bounded representative evidence.
    for (const y of positions) {
      await page.evaluate(top => window.scrollTo(0, top), y);
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const capture = await Promise.race([session.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("VERIFICATION_CAPTURE_TIMEOUT")), 15_000); })]);
        artifacts.push({ id: `web-${checkId}-${y}`, mediaType: "image/png", bytes: Buffer.from(capture.data, "base64") });
      } finally { clearTimeout(timer); }
    }
  } finally { await session.detach(); }
  return artifacts;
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
          await page.getByRole("button", { name: /^Reset$/ }).first().click();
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
      const reset = page.getByRole("button", { name: /^Reset(?: parameters?| visual(?:ization)?)?$/ }).first();
      if (!await reset.count()) return false;
      await reset.click();
      const restored = await slider.inputValue().catch(async () => await slider.getAttribute("aria-valuenow") ?? "");
      if (restored !== original) throw new Error("VERIFICATION_RESET_FAILED");
    }
    if (state === "resolution-limited" && !await page.getByText(/Delta belum dapat dijamin/).count()) return false;
  }
  if (state === "fallback") {
    const visibleFallback = page.locator("main [data-visual-fallback]:visible");
    if (await visibleFallback.count()) return true;
    const fallback = page.getByRole("button", { name: /Tampilkan tabel nilai|Tampilkan alternatif/ }).first();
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
    const labels = [...scene.querySelectorAll("[data-scene-label]")]
      .map(label => label.getBoundingClientRect())
      .filter(box => box.width > 0 && box.height > 0);
    const lines = [...scene.querySelectorAll("line")].flatMap(line => {
      const matrix = line.getScreenCTM();
      if (!matrix) return [];
      const start = new DOMPoint(line.x1.baseVal.value, line.y1.baseVal.value).matrixTransform(matrix);
      const end = new DOMPoint(line.x2.baseVal.value, line.y2.baseVal.value).matrixTransform(matrix);
      const radius = parseFloat(getComputedStyle(line).strokeWidth) * Math.hypot(matrix.a, matrix.b) / 2;
      return [{ start, end, radius }];
    });
    if (labels.some((box, index) => labels.slice(0, index).some(other =>
      box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top))) {
      issues.push("INTERACTIVE_SCENE_LABEL_OVERLAP");
    }
    if (labels.some(box => lines.some(({ start, end, radius }) => {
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
export async function prepareVerificationDocumentResource(visual: Extract<VisualSpec, { kind: "interactive_document" }>, assets: { document: Uint8Array; print: Uint8Array } | undefined, scope: string) {
  if (!/^[a-f0-9]{32}$/.test(scope)) throw new Error("VERIFICATION_DOCUMENT_SCOPE_INVALID");
  if (!assets) throw new Error("VERIFICATION_DOCUMENT_ASSET_UNAVAILABLE");
  const document = Buffer.from(assets.document), print = Buffer.from(assets.print);
  verifyAdmittedInteractiveDocumentAsset(visual, "document", document);
  verifyAdmittedInteractiveDocumentAsset(visual, "print", print);
  return { path: `/__zyx-verification-document/${scope}/${encodeURIComponent(visual.id)}/${visual.documentSha256}`, document, response: interactiveDocumentResponse(document, "document") };
}
export function verificationArticleDocumentRoutes(article: Extract<ProductEntity, { productType: "article" }>, scope: string) {
  if (!/^[a-f0-9]{32}$/.test(scope)) throw new Error("VERIFICATION_DOCUMENT_SCOPE_INVALID");
  return article.sections.flatMap(section => section.blocks.flatMap(block => flattenArticleParts(block.parts ?? []).flatMap(part => {
    const specs = part.kind === "visual_ref" ? (article.visuals ?? []).filter((visual): visual is Extract<VisualSpec, { kind: "interactive_document" }> => visual.kind === "interactive_document" && visual.id === part.visualId) : part.kind === "markdown" && block.formativeCheckPayload ? parseInteractiveDocumentsInMarkdown(part.markdown) : [];
    return specs.map(spec => {
      const query = new URLSearchParams({ courseId: "verification", articleId: "verification", articleVersion: "1", sectionId: section.id, blockId: block.id, field: part.kind === "visual_ref" ? "visual_ref" : "markdown", partId: part.id, visualId: spec.id, hash: spec.documentSha256, kind: "document", checksum: scope });
      return { spec, path: `/api/admin/bundles/product/${scope}/interactive-document?${query}` };
    });
  })));
}
async function exerciseInteractiveDocumentSmoke(page: Page, visual: Extract<VisualSpec, { kind: "interactive_document" }>): Promise<VisualSmokeObservation[]> {
  const host = page.locator("main figure").filter({ hasText: visual.label });
  if (await host.count() !== 1) throw new Error("VERIFICATION_DOCUMENT_SCOPE_AMBIGUOUS");
  const open = async () => {
    if (!await host.locator("iframe").count()) await host.getByRole("button", { name: "Buka visual", exact: true }).click();
    const iframe = host.locator("iframe");
    await iframe.waitFor();
    if (await iframe.getAttribute("sandbox") !== "allow-scripts") throw new Error("VERIFICATION_DOCUMENT_SANDBOX_INVALID");
    await host.locator("iframe:not([inert])").waitFor({ state: "attached", timeout: 16000 });
    const frame = iframe.contentFrame();
    await frame.locator("body").waitFor();
    await frame.locator("body").evaluate(async () => {
      await document.fonts.ready;
      if ([...document.fonts].some(font => font.status === "error")) throw new Error("VERIFICATION_DOCUMENT_FONT_UNAVAILABLE");
    });
    return frame;
  };
  const inspect = async (frame: ReturnType<ReturnType<Page["locator"]>["contentFrame"]>) => {
    const child = await frame.locator("body").evaluate(() => ({
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      empty: !document.body.innerText.trim() && !document.querySelector("svg,canvas,img"),
      brokenImage: [...document.images].some(image => !image.complete || !image.naturalWidth),
    }));
    if (child.overflow || child.empty || child.brokenImage) throw new Error("VERIFICATION_DOCUMENT_RENDER_INVALID");
    await fontsReady(page);
    const observation = await page.evaluate(inspectProductV4WebDocument);
    if (observation.issues.length) throw new Error(observation.issues.join(","));
    return observation;
  };
  const frame = await open();
  const initial = await documentInteractionSnapshot(frame.locator("body"));
  if (!await waitForDocumentInteraction(frame.locator("body"), initial, false)) throw new Error("VERIFICATION_DOCUMENT_RENDER_UNSTABLE");
  const observations: VisualSmokeObservation[] = [{ state: "default", exercised: true, document: await inspect(frame) }];
  const controls = [frame.getByRole("slider", { name: /.+/ }), frame.getByRole("combobox", { name: /.+/ }), frame.getByRole("checkbox", { name: /.+/ }), frame.getByRole("button", { name: /.+/ })];
  let changed = false;
  for (const group of controls) {
    for (const control of await group.all()) {
      if (!await control.isVisible() || !await control.isEnabled()) continue;
      const role = await control.getAttribute("role");
      const tag = await control.evaluate(element => element.tagName);
      await control.focus();
      const before = await documentInteractionSnapshot(frame.locator("body"));
      if (!await waitForDocumentInteraction(frame.locator("body"), before, false)) throw new Error("VERIFICATION_DOCUMENT_RENDER_UNSTABLE");
      await control.press(tag === "SELECT" ? "ArrowDown" : role === "slider" || tag === "INPUT" && await control.getAttribute("type") === "range" ? "ArrowRight" : "Space");
      if (await waitForDocumentInteraction(frame.locator("body"), before, true)) { changed = true; break; }
    }
    if (changed) break;
  }
  if (!changed) throw new Error("VERIFICATION_VISUAL_STATE_UNSUPPORTED:keyboard-change");
  observations.push({ state: "changed", exercised: true, document: await inspect(frame) }, { state: "keyboard", exercised: true, document: await inspect(frame) });
  await host.getByRole("button", { name: "Tutup visual", exact: true }).click();
  if (await host.locator("iframe").count()) throw new Error("VERIFICATION_DOCUMENT_UNMOUNT_FAILED");
  const reset = await open();
  if (!await waitForDocumentInteraction(reset.locator("body"), initial, false)) throw new Error("VERIFICATION_RESET_FAILED");
  observations.push({ state: "reset", exercised: true, document: await inspect(reset) });
  await host.getByRole("button", { name: "Tutup visual", exact: true }).click();
  if (!await host.getByText(visual.staticFallback.summary, { exact: true }).count()) throw new Error("VERIFICATION_VISUAL_STATE_UNSUPPORTED:fallback");
  observations.push({ state: "fallback", exercised: true, document: await page.evaluate(inspectProductV4WebDocument) });
  return observations;
}
export async function exerciseProductV4VisualSmoke(page: Page, visual: VisualSpec, ports = {
  exercise: exerciseProductV4WebState,
  inspect: async (page: Page) => {
    await fontsReady(page);
    const math = await page.evaluate(inspectProductV4DisplayMath, "visual-smoke");
    const document = await page.evaluate(inspectProductV4WebDocument);
    if (math.length || document.issues.length) throw new Error([...math, ...document.issues].join(","));
    return document;
  },
  restore: async (page: Page) => {
    const reset = page.getByRole("button", { name: /^Reset(?: parameters?| visual(?:ization)?)?$/ }).first();
    if (await reset.count()) await reset.click();
    else {
      const plot = page.locator("main svg[tabindex='0']").first();
      if (!await plot.count()) throw new Error("VERIFICATION_RESET_UNSUPPORTED");
      await plot.focus(); await plot.press("0");
    }
  },
}) {
  if (visual.kind === "interactive_document") return exerciseInteractiveDocumentSmoke(page, visual);
  const interactive = visual.kind === "epsilon_delta_graph" || ("interactive" in visual && visual.interactive);
  const epsilonStates = visual.kind === "epsilon_delta_graph" ? ["epsilon-minimum", "epsilon-maximum", ...([visual.defaultEpsilon * 0.1 || visual.defaultEpsilon, visual.defaultEpsilon, Math.min(visual.bounds.yMax - visual.limitValue, visual.limitValue - visual.bounds.yMin, visual.defaultEpsilon * 2.2)].some(value => deriveEpsilonDelta(visual, value).status === "resolution_limited") ? ["resolution-limited"] : [])] : [];
  const states = ["default", ...(interactive ? ["changed", "reset", "keyboard"] : []), ...epsilonStates, "fallback"];
  const observations: VisualSmokeObservation[] = [];
  for (const state of states) {
    if (!await ports.exercise(page, state)) throw new Error(`VERIFICATION_VISUAL_STATE_UNSUPPORTED:${state}`);
    observations.push({ state, exercised: true, document: await ports.inspect(page) });
    if (!["default", "fallback"].includes(state)) await ports.restore(page);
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

export async function executeBrowserProductV4Check(input: {
  plan: ProductV4VerificationPlan;
  bundle: { manifest: unknown; products: readonly ProductEntity[]; dependencies: readonly unknown[] };
  requirement: ProductV4VerificationRequirement;
  baseUrl: string;
  staticFigureAssets?: DiktatSourceFigureAssets;
  interactiveDocumentAssets?: Readonly<Record<string, { document: Uint8Array; print: Uint8Array }>>;
  captureOffset?: number;
  captureLimit?: number;
  signal?: AbortSignal;
}): Promise<ProductV4ObservedCheck> {
  const bundle = bundleSchema.parse(input.bundle);
  assertProductV4RuntimeFingerprint(input.plan.binding, await loadedRuntime);
  const derived = deriveProductV4VerificationPlan({ bundle, binding: input.plan.binding });
  assertProductV4VerificationCurrent(input.plan, derived);
  const requirement = derived.requirements.find((check) => check.id === input.requirement.id);
  if (!requirement || deterministicProductSerialization(requirement) !== deterministicProductSerialization(input.requirement)) throw new Error("VERIFICATION_REQUIREMENT_INVALID");
  const baseUrl = resolveVerificationBaseUrl(input.baseUrl);
  const result: ProductV4ObservedCheck = { checkId: requirement.id, status: "NOT_TESTED", expected: `${requirement.layer}:${requirement.state}`, observed: "The requested state has no supported browser executor.", artifacts: [] };
  if (!["web", "print"].includes(requirement.layer)) return result;
  if (deployed || process.env.AUTHORING_VERIFICATION_BROWSER_PROVIDER) {
    assertVerificationBrowserIdentity(input.plan.binding);
  }
  input.signal?.throwIfAborted();
  if (browser && !(await browser).browser.isConnected()) await closeProductV4BrowserRunner();
  browser ??= launchVerificationBrowser().catch(error => { browser = undefined; throw error; });
  const launched = (await browser).browser;
  input.signal?.throwIfAborted();
  const expectedBrowserVersion = input.plan.binding.browserVersion ?? (deployed ? undefined : loadedBrowserRuntime?.browserVersion);
  if (!expectedBrowserVersion || launched.version() !== expectedBrowserVersion) throw new Error("PRODUCT_V4_BROWSER_VERSION_MISMATCH");
  const context = await launched.newContext({ viewport: requirement.viewport ?? { width: 703, height: 1032 }, reducedMotion: "reduce" });
  if (deployed && process.env.AUTHORING_VERIFICATION_ACCESS_URL) await authenticateVerificationBrowser(context, process.env.AUTHORING_VERIFICATION_ACCESS_URL, baseUrl);
  const errors: string[] = [];
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", (response) => { if (response.status() >= 400) errors.push(`HTTP_${response.status()}`); });
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (route.request().frame() !== page.mainFrame()) { errors.push("UNEXPECTED_DOCUMENT_REQUEST"); await route.abort(); }
    else if (url.origin === baseUrl || url.protocol === "data:") await route.continue();
    else { errors.push("UNEXPECTED_EXTERNAL_REQUEST"); await route.abort(); }
  });
  try {
    if (requirement.state === "formative-document-field") {
      const fields = formativeDocumentFields(bundle.products).filter(field => field.target === requirement.target);
      if (fields.length !== 1) throw new Error("VERIFICATION_FORMATIVE_FIELD_INVALID");
      const response = await page.goto(`${baseUrl}/authoring-verification`, { waitUntil: "networkidle" });
      if (response?.status() !== 200 || new URL(page.url()).pathname !== "/authoring-verification") throw new Error("VERIFICATION_PREVIEW_REDIRECT");
      await page.waitForSelector("html[data-verification-ready='true']", { state: "attached" });
      const webRuntime = await page.locator("html").getAttribute("data-verification-runtime");
      if (!webRuntime) throw new Error("VERIFICATION_WEB_BUILD_UNATTESTED");
      assertProductV4RuntimeFingerprint(input.plan.binding, JSON.parse(webRuntime));
      const observation = await executeFormativeDocumentCheck(page, baseUrl, fields[0], input.interactiveDocumentAssets?.[productV4DocumentPairKey(fields[0].spec)], randomBytes(16).toString("hex"));
      await fontsReady(page);
      const documentObservation = await page.evaluate(inspectProductV4WebDocument);
      const mathFailures = await page.evaluate(inspectProductV4DisplayMath, requirement.state);
      if (documentObservation.issues.length || mathFailures.length || errors.length) throw new Error([...documentObservation.issues, ...mathFailures, ...errors].join(","));
      result.artifacts = await captureProductV4WebState(page, requirement.id);
      result.artifacts.push({ id: `observations-${requirement.id}.json`, mediaType: "application/json", bytes: Buffer.from(JSON.stringify({ ...observation, document: documentObservation })) });
      if (errors.length) throw new Error(errors.join(","));
      return { ...result, status: "PASS", observed: "Scoped formative field rendered with a simulated reveal response; scientific correctness and real service authentication require separate review." };
    }
    if (requirement.layer === "web") {
      const visualArticle = bundle.products.find((product) => product.productType === "article" && (product.id === requirement.target || (product.visuals ?? []).some((visual) => `${product.id}/${visual.id}` === requirement.target)));
      if (!visualArticle || visualArticle.productType !== "article") throw new Error("VERIFICATION_ARTICLE_MISSING");
      const selected = (visualArticle.visuals ?? []).find((visual) => `${visualArticle.id}/${visual.id}` === requirement.target);
      const documentScope = selected?.kind === "interactive_document" || !selected ? randomBytes(16).toString("hex") : undefined;
      if (selected?.kind === "interactive_document" && documentScope) {
        const assets = input.interactiveDocumentAssets?.[productV4DocumentPairKey(selected)];
        const { path, response } = await prepareVerificationDocumentResource(selected, assets, documentScope);
        const body = Buffer.from(await response.arrayBuffer());
        await page.route(`${baseUrl}${path}`, async route => {
          if (!["GET", "HEAD"].includes(route.request().method()) || route.request().url() !== `${baseUrl}${path}`) return route.abort();
          await route.fulfill({ status: 200, headers: Object.fromEntries(response.headers), body: route.request().method() === "HEAD" ? "" : body });
        });
      }
      if (!selected && documentScope) for (const { spec, path } of verificationArticleDocumentRoutes(visualArticle, documentScope)) {
        const resource = await prepareVerificationDocumentResource(spec, input.interactiveDocumentAssets?.[productV4DocumentPairKey(spec)], documentScope);
        const body = Buffer.from(await resource.response.arrayBuffer());
        await page.route(url => url.href === `${baseUrl}${path}`, async route => {
          if (!["GET", "HEAD"].includes(route.request().method()) || route.request().url() !== `${baseUrl}${path}`) return route.abort();
          await route.fulfill({ status: 200, headers: Object.fromEntries(resource.response.headers), body: route.request().method() === "HEAD" ? "" : body });
        });
      }
      const previewVisuals = (visualArticle.visuals ?? []).map((visual) => {
        if (visual.kind !== "source_figure") return visual;
        const asset = input.staticFigureAssets?.[visual.assetId];
        if (!asset || asset.sourceChecksum !== visual.sourceChecksum || asset.mimeType !== "image/png" || asset.bytes.length < 24) throw new Error("VERIFICATION_SOURCE_ASSET_UNAVAILABLE");
        const bytes = Buffer.from(asset.bytes);
        if (!bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw new Error("VERIFICATION_SOURCE_ASSET_INVALID");
        const { materialId: _material, sourceChecksum: _checksum, ...publicVisual } = visual;
        return { ...publicVisual, asset: { assetId: visual.assetId, imageUrl: `data:image/png;base64,${bytes.toString("base64")}`, attribution: asset.attribution ?? "", width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } };
      });
      const payload = verificationPreviewSchema.parse({ type: "zyx-verification-preview.v1", title: visualArticle.title,
        sections: [...visualArticle.sections].sort((a, b) => a.orderIndex - b.orderIndex).map((section) => ({ id: section.id, title: section.title, blocks: [...section.blocks].sort((a, b) => a.orderIndex - b.orderIndex).map((block) => ({ id: block.id, parts: block.parts })) })),
        visuals: previewVisuals, ...(selected ? { visualId: selected.id } : {}), ...(documentScope ? { documentScope } : {}) });
      assertNoHiddenFormativeDocuments(visualArticle, payload);
      const response = await page.goto(`${baseUrl}/authoring-verification`, { waitUntil: "networkidle" });
      if (response?.status() !== 200 || new URL(page.url()).pathname !== "/authoring-verification") throw new Error("VERIFICATION_PREVIEW_REDIRECT");
      await page.waitForSelector("html[data-verification-ready='true']", { state: "attached" });
      const webRuntime = await page.locator("html").getAttribute("data-verification-runtime");
      if (!webRuntime) throw new Error("VERIFICATION_WEB_BUILD_UNATTESTED");
      assertProductV4RuntimeFingerprint(input.plan.binding, JSON.parse(webRuntime));
      await page.evaluate((preview) => window.postMessage(preview, window.location.origin), payload);
      await page.waitForSelector("[data-verification-loaded]");
      await waitForProductV4Visuals(page, selected ? [selected] : visualArticle.visuals ?? [], Boolean(selected));
      for (const visual of selected ? [selected] : visualArticle.visuals ?? []) {
        if (visual.kind === "learning_canvas" && ["function_plot", "data_plot"].includes(visual.canvas.type)) {
          await page.waitForFunction(id => [...document.querySelectorAll("main figure")].some(figure => figure.id === id && figure.querySelector("svg[role='img']")), visual.id);
        }
      }
      await page.locator("main").scrollIntoViewIfNeeded();
      await page.waitForFunction(() => ![...document.querySelectorAll("main p")].some((element) => element.textContent?.startsWith("Memuat grafik")));
      await fontsReady(page);
      const observations: unknown[] = [];
      if (requirement.state === "visual-smoke") {
        if (!selected) throw new Error("VERIFICATION_VISUAL_MISSING");
        // Capture the initial state before exercising later states.
        if (selected.kind === "interactive_document") {
          const host = page.locator("main figure").filter({ hasText: selected.label });
          if (await host.count() !== 1) throw new Error("VERIFICATION_DOCUMENT_SCOPE_AMBIGUOUS");
          await host.getByRole("button", { name: "Buka visual", exact: true }).click();
          await host.locator("iframe:not([inert])").waitFor({ state: "attached", timeout: 16000 });
          await host.locator("iframe").contentFrame().locator("body").evaluate(async () => { await document.fonts.ready; });
        }
        result.artifacts = await captureProductV4WebState(page, requirement.id, 1);
        observations.push(...await exerciseProductV4VisualSmoke(page, selected));
      } else if (!await exerciseProductV4WebState(page, requirement.state)) return result;
      await fontsReady(page);
      if (!selected) {
        const anchors = (parts: readonly ArticlePart[]): string[] => parts.flatMap((part) => [part.id, ...(part.kind === "worked_example" ? part.steps.flatMap((step) => anchors(step.parts)) : [])]);
        const expectedAnchors = payload.sections.flatMap((section) => section.blocks.flatMap((block) => anchors(block.parts)));
        const observedAnchors = await page.locator("main [data-part-id]").evaluateAll((elements) => elements.map((element) => element.getAttribute("data-part-id")));
        if (JSON.stringify(expectedAnchors) !== JSON.stringify(observedAnchors)) throw new Error("VERIFICATION_ARTICLE_READING_ORDER_INVALID");
      }
      const mathFailures = await page.evaluate(inspectProductV4DisplayMath, requirement.state);
      if (mathFailures.length) throw new Error(mathFailures.join(","));
      if (requirement.state === "keyboard-and-text-zoom") await exerciseProductV4MathScroll(page);
      const documentObservation = await page.evaluate(inspectProductV4WebDocument);
      if (documentObservation.issues.length || errors.length) throw new Error([...documentObservation.issues, ...errors].join(","));
      if (!selected) result.artifacts = await captureProductV4WebState(page, requirement.id);
      if (errors.length) throw new Error(errors.join(","));
      observations.push({ state: requirement.state, document: documentObservation, readingOrderChecked: !selected, runtimeErrors: errors.length });
      result.artifacts.push({ id: `observations-${requirement.id}.json`, mediaType: "application/json", bytes: Buffer.from(JSON.stringify({ observations })) });
    } else {
      const diktat = bundle.products.find((product) => product.productType === "diktat" && product.id === requirement.target);
      const article = diktat?.productType === "diktat" ? bundle.products.find((product) => product.productType === "article" && product.id === diktat.sourceArticleId) : undefined;
      if (!diktat || diktat.productType !== "diktat") throw new Error("VERIFICATION_PRINT_SOURCE_MISSING");
      if (productV4PrintPageLimit(requirement) !== (isExamDiktat(diktat) ? EXAM_DIKTAT_MAX_PAGES : CHAPTER_DIKTAT_MAX_PAGES)) throw new Error("VERIFICATION_PRINT_PAGE_POLICY_MISMATCH");
      await page.emulateMedia({ media: "print" });
      await page.setContent(compileProductDiktatHtml({ article: article?.productType === "article" ? article : undefined, diktat, staticFigureAssets: input.staticFigureAssets }), { waitUntil: "networkidle" });
      const failures = await page.evaluate(inspectDiktatPrintReadiness);
      if (failures.length || errors.length) throw new Error([...failures, ...errors].join(","));
      const print = await renderProductV4PrintArtifacts({
        maxPages: productV4PrintPageLimit(requirement),
        renderPdf: () => page.pdf({ format: "A4", printBackground: true, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: PRODUCT_DIKTAT_FOOTER_TEMPLATE, preferCSSPageSize: true }),
        pageCount: async pdf => (await parseStoredPdfPages(pdf, [], { representation: "text" })).totalPages,
      });
      result.pageCount = print.pageCount;
      result.artifacts = print.artifacts;
    }
    return { ...result, status: "PASS", observed: "The requested Diktat PDF passed font, asset, layout and page-count checks. The signed artifact records its exact bytes; no screenshot or visual inspection is required." };
  } catch (error) {
    if (error instanceof Error && error.message === "VERIFICATION_CAPTURE_TIMEOUT") throw error;
    return { ...result, status: "FAIL", observed: (error instanceof Error ? error.message : "VERIFICATION_EXECUTION_FAILED").slice(0, 490) };
  } finally { await context.close(); }
}
