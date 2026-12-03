import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright-core";
import { engineeringDepthProbes } from "../../fixtures/engineering-3d-depth";

const here = import.meta.dir;
const evidence = join(process.cwd(), "artifacts/visual-quality/engineering-3d-prototype");
await mkdir(evidence, { recursive: true });
const built = await Bun.build({
  entrypoints: [join(here, "main.ts")], target: "browser", splitting: true,
  naming: { entry: "[name].js", chunk: "chunks/[name]-[hash].[ext]", asset: "[name]-[hash].[ext]" },
});
if (!built.success) throw new AggregateError(built.logs);
const bundles = new Map(built.outputs.map(file => [file.path.replace(/^\./, ""), file]));
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: process.argv.includes("--serve") ? 3172 : 0,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/") return new Response(Bun.file(join(here, "index.html")));
    if (pathname === "/style.css") return new Response(Bun.file(join(here, "style.css")));
    const bundle = bundles.get(pathname);
    if (bundle) return new Response(bundle, { headers: { "Content-Type": "text/javascript; charset=utf-8" } });
    if (/^\/katex\/(katex\.min\.css|fonts\/[\w.-]+)$/.test(pathname)) {
      const file = Bun.file(join(process.cwd(), "node_modules/katex/dist", pathname.slice("/katex/".length)));
      if (await file.exists()) return new Response(file);
    }
    return new Response("File not found", { status: 404 });
  },
});

const glArgs = process.env.PROTOTYPE_GL === "default"
  ? []
  : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? "/usr/bin/google-chrome";
const stageSelector = "#stage";
const waitForRenderer = (page: Page, renderer: string) => page.locator(`[data-renderer="${renderer}"]`).waitFor();
const waitForText = (page: Page, id: string, expected: string) => page.locator(id, { hasText: expected }).waitFor();
const screenshot = (page: Page, name: string) => page.screenshot({ path: join(evidence, name + ".png"), fullPage: true });
const navigation = (page: Page, link: string) => page.getByRole("navigation").getByRole("link", { name: link }).click();

async function visit(browser: Browser, fragment: string, narrow = false) {
  const page = await browser.newPage({
    viewport: narrow ? { width: 380, height: 844 } : { width: 1536, height: 864 },
    colorScheme: narrow ? "dark" : "light", hasTouch: narrow,
  });
  const errors: string[] = [];
  const requests: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", request => requests.push(new URL(request.url()).pathname));
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.assign(window, { webglRequests: [] });
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, attributes?: unknown) {
      if (kind === "webgl2") (window as unknown as { webglRequests: string[] }).webglRequests.push(kind);
      return Reflect.apply(original, this, [kind, attributes]);
    } as typeof original;
  });
  await page.goto(server.url.href + fragment);
  await waitForRenderer(page, "svg");
  return { page, errors, requests };
}

async function pixelData(page: Page, webgl: boolean) {
  return page.locator(stageSelector).evaluate((stage, { probes, webgl }) => {
    const canvas = stage.querySelector("canvas");
    if (webgl && canvas) {
      const gl = canvas.getContext("webgl2")!;
      return probes.map(({ x, y }) => {
        const result = new Uint8Array(4);
        gl.readPixels(x, gl.drawingBufferHeight - y - 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, result);
        return Array.from(result);
      });
    }
    const rect = stage.getBoundingClientRect();
    const sample = document.createElement("canvas");
    sample.width = sample.height = 1;
    const ctx = sample.getContext("2d", { willReadFrequently: true })!;
    return probes.map(({ x, y }) => {
      const hit = document.elementsFromPoint(rect.left + x * rect.width / 520, rect.top + y * rect.height / 330)
        .find(element => element instanceof SVGPolygonElement);
      if (!hit) throw new Error(`No SVG polygon at ${x},${y}`);
      ctx.fillStyle = getComputedStyle(hit).fill;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    });
  }, { probes: engineeringDepthProbes, webgl });
}

const classify = ([r, g, b, alpha]: number[]) => alpha === 255 && g > r && b > r
  ? "primary" : alpha === 255 && r > g && r > b ? "secondary" : "unexpected";

async function mathAnchor(page: Page) {
  return page.locator(".label-mark").first().evaluate(element => {
    assertMath(element);
    const marker = element.getBoundingClientRect();
    const view = element.closest("#stage")!.getBoundingClientRect();
    return [(marker.x + marker.width / 2 - view.x) * 520 / view.width,
      (marker.y + marker.height / 2 - view.y) * 330 / view.height];
    function assertMath(mark: Element) {
      if (!mark.querySelector("math msub")) throw new Error("Missing accessible subscript math label");
    }
  });
}

function assertClose(actual: number[], expected: number[], tolerance = 0.05) {
  assert.equal(actual.length, expected.length);
  actual.forEach((value, index) => assert.ok(Math.abs(value - expected[index]) < tolerance, `${actual} != ${expected}`));
}

async function verifyDepth(page: Page) {
  const svgPixels = await pixelData(page, false);
  assert.deepEqual(svgPixels.map(classify), engineeringDepthProbes.map(probe => probe.svg));
  const original = await mathAnchor(page);
  await screenshot(page, "01-depth-svg");

  await page.locator(stageSelector).focus();
  await page.keyboard.press("ArrowRight");
  const orbitedSVG = await mathAnchor(page);
  assert.ok(Math.hypot(orbitedSVG[0] - original[0], orbitedSVG[1] - original[1]) > 0.5);
  await page.getByRole("button", { name: "Reset view" }).click();

  const activation = await page.getByRole("button", { name: "Enable WebGL" }).evaluate(
    button => new Promise<number>(resolve => {
      const start = performance.now();
      const stage = document.querySelector("#stage")!;
      const mutation = new MutationObserver(() => {
        if (stage.getAttribute("data-renderer") !== "webgl") return;
        mutation.disconnect();
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - start)));
      });
      mutation.observe(stage, { attributes: true, attributeFilter: ["data-renderer"] });
      (button as HTMLButtonElement).click();
    }),
    undefined, { timeout: 15000 },
  );
  assertClose(await mathAnchor(page), original);
  const webglPixels = await pixelData(page, true);
  assert.deepEqual(webglPixels.map(classify), engineeringDepthProbes.map(probe => probe.expected));

  await screenshot(page, "02-depth-webgl");
  await page.locator(stageSelector).focus();
  await page.keyboard.press("ArrowRight");
  assertClose(await mathAnchor(page), orbitedSVG);
  await screenshot(page, "03-depth-webgl-orbit");
  return { svgPixels, webglPixels, coldActivationMs: activation };
}

function summarize(samples: number[]) {
  const sorted = samples.toSorted((a, b) => a - b);
  return { count: sorted.length, medianMs: sorted[Math.ceil(sorted.length / 2) - 1],
    p95Ms: sorted[Math.ceil(0.95 * sorted.length) - 1], minMs: sorted[0], maxMs: sorted.at(-1) };
}

async function measure(page: Page) {
  const orbitMs = await page.locator(stageSelector).evaluate(async stage => {
    const twoFrames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const start = performance.now();
      const label = stage.querySelector<HTMLElement>(".label-mark")!;
      const originalTop = label.style.top;
      stage.dispatchEvent(new KeyboardEvent("keydown", { key: i % 2 ? "ArrowRight" : "ArrowLeft", bubbles: true }));
      if (stage.querySelector<HTMLElement>(".label-mark")!.style.top === originalTop) throw new Error("Orbit did not move the label");
      await twoFrames();
      times.push(performance.now() - start);
    }
    return times;
  });
  const activationMs = await page.evaluate(async () => {
    const oneEvent = (name: string) => new Promise(resolve => window.addEventListener(name, resolve, { once: true }));
    const twoFrames = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const stage = document.querySelector("#stage")!;
    const button = document.querySelector<HTMLButtonElement>("#activate")!;
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      let navigation = oneEvent("hashchange");
      location.hash = "pipe";
      await navigation;
      navigation = oneEvent("hashchange");
      location.hash = "depth";
      await navigation;
      const start = performance.now();
      button.click();
      await twoFrames();
      while (stage.getAttribute("data-renderer") !== "webgl") await twoFrames();
      times.push(performance.now() - start);
    }
    return times;
  });
  return { orbit: summarize(orbitMs), warmActivation: summarize(activationMs) };
}

async function verifyLessons(page: Page) {
  await navigation(page, "Pipe flow");
  await waitForText(page, "#reading", "0.060 m/s");
  await page.getByRole("button", { name: "Enable WebGL" }).click();
  await waitForRenderer(page, "webgl");
  await screenshot(page, "04-pipe-webgl");
  const slider = page.getByRole("slider");
  await slider.focus();
  await page.keyboard.press("Home");
  await waitForText(page, "#reading", "0.080 m/s");
  await page.keyboard.press("End");
  await waitForText(page, "#reading", "0.000 m/s");
  await page.getByRole("button", { name: "Velocity profile" }).click();
  await waitForText(page, "#status", "Linked 2D");
  await waitForText(page, "#reading", "0.000 m/s");
  await screenshot(page, "05-pipe-profile");
  await page.getByRole("button", { name: "Velocity profile" }).click();
  await waitForRenderer(page, "webgl");
  await waitForText(page, "#reading", "0.000 m/s");

  await navigation(page, "Wire field");
  await waitForText(page, "#reading", "40.0 µT");
  await page.getByRole("button", { name: "Enable WebGL" }).click();
  await waitForRenderer(page, "webgl");
  await screenshot(page, "06-wire-webgl");
  await slider.fill("10");
  await waitForText(page, "#reading", "20.0 µT");
  await page.getByRole("button", { name: "Reverse current" }).click();
  await waitForText(page, "#reading", "Current down");
  await page.getByRole("button", { name: "Cross-section" }).click();
  await waitForText(page, "#status", "Linked 2D");
  await screenshot(page, "07-wire-cross-section");
  await page.getByRole("button", { name: "Cross-section" }).click();
  await waitForRenderer(page, "webgl");
  return page.locator("#stage canvas").evaluate(canvas => {
    const context = (canvas as HTMLCanvasElement).getContext("webgl2")!;
    const extension = context.getExtension("WEBGL_debug_renderer_info");
    const vendor = extension ? context.getParameter(extension.UNMASKED_VENDOR_WEBGL) : context.getParameter(context.VENDOR);
    const renderer = extension ? context.getParameter(extension.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER);
    const glVersion = context.getParameter(context.VERSION);
    const lose = context.getExtension("WEBGL_lose_context");
    if (!lose) throw new Error("WEBGL_lose_context unavailable");
    lose.loseContext();
    return { vendor, renderer, glVersion };
  });
}

async function verifyRecovery(page: Page, status: string, capture: string) {
  await waitForRenderer(page, "svg");
  await waitForText(page, "#status", status);
  assert.equal(await page.locator("canvas").count(), 0);
  assert.ok(await page.getByRole("button", { name: "Retry WebGL" }).isEnabled());
  await screenshot(page, capture);
  const original = await page.locator("#graphic").innerHTML();
  await page.getByRole("button", { name: "Orbit right" }).click();
  assert.notEqual(await page.locator("#graphic").innerHTML(), original);
  await page.getByRole("button", { name: "Reset view" }).click();
  assert.equal(await page.locator("#graphic").innerHTML(), original);
  await page.getByRole("slider").fill("8");
  await waitForText(page, "#reading", "25.0 µT");
  await page.getByRole("button", { name: "Cross-section" }).click();
  await waitForText(page, "#status", "Linked 2D");
  await page.getByRole("button", { name: "Cross-section" }).click();
  await waitForText(page, "#status", status);
}

async function run() {
  const browser = await chromium.launch({ executablePath, args: glArgs });
  try {
    const { page, errors, requests } = await visit(browser, "#depth");
    assert.equal(await page.locator("canvas").count(), 0);
    assert.equal(await page.evaluate(() => (window as unknown as { webglRequests: string[] }).webglRequests.length), 0);
    assert.ok(!requests.some(path => path.includes("/chunks/webgl-")));

    const depth = await verifyDepth(page);
    const performance = await measure(page);
    const backend = await verifyLessons(page);
    await verifyRecovery(page, "WebGL context lost", "08-context-lost");
    await page.getByRole("button", { name: "Retry WebGL" }).click();
    await waitForRenderer(page, "webgl");
    await waitForText(page, "#reading", "25.0 µT");
    assert.deepEqual(errors, []);

    const mobile = await visit(browser, "#pipe", true);
    await mobile.page.getByRole("button", { name: "Enable WebGL" }).tap();
    await waitForRenderer(mobile.page, "webgl");
    assert.equal(await mobile.page.evaluate(() => document.documentElement.scrollWidth), 380);
    assert.deepEqual(mobile.errors, []);
    await screenshot(mobile.page, "09-pipe-webgl-mobile-dark");
    await mobile.page.close();

    const disabled = await chromium.launch({ executablePath, args: ["--disable-webgl"] });
    try {
      const failure = await visit(disabled, "#wire");
      await failure.page.getByRole("button", { name: "Enable WebGL" }).click();
      await verifyRecovery(failure.page, "WebGL2 unavailable", "10-webgl-init-failure");
      assert.deepEqual(failure.errors, []);
    } finally {
      await disabled.close();
    }

    const report = {
      browser: browser.version(), viewport: [1536, 864], backend, flags: glArgs,
      probes: engineeringDepthProbes.map(({ x, y, depths, expected, svg }, index) => (
        { x, y, depths, expected, svg, svgRGBA: depth.svgPixels[index], webglRGBA: depth.webglPixels[index] }
      )),
      coldActivationMs: depth.coldActivationMs, ...performance,
      passed: ["depth probes", "math label with orbit", "lazy activation", "pipe center and wall speeds",
        "wire inverse radius and reversed current", "mobile dark", "context loss and recovery", "initialization failure"],
    };
    console.log(JSON.stringify(report, null, 2));
    await Bun.write(join(evidence, "report.json"), JSON.stringify(report, null, 2) + "\n");
  } finally {
    await browser.close();
  }
}

if (process.argv.includes("--serve")) {
  console.log(server.url.href);
} else {
  try {
    await run();
  } finally {
    await server.stop(true);
  }
}
