import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Page } from "playwright-core";
import type {} from "./main";

const evidence = resolve(import.meta.dir, "../../../artifacts/visual-quality/engineering-campus");
const file = pathToFileURL(resolve(process.argv[2] ?? `${evidence}/engineering-campus.html`)).href;
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? "/usr/bin/google-chrome";
const software = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const desktop = { width: 1536, height: 864 };
const mobile = { width: 380, height: 844 };
const labs = ["ms3104-torsion", "ms3103-hx", "ms2203-sprinkler", "ee-wr90", "ee-stator"] as const;
const comparisonLabs = new Set(["ms3103-hx", "ee-wr90", "ms3104-torsion"]);
const httpRequests: string[] = [];
const pageErrors: string[] = [];
const consoleErrors: string[] = [];
const screenshots: string[] = [];

declare global {
  interface Window {
    __campusTest: {
      contexts: Set<RenderingContext>;
      nativeLosses: number;
      nativeRestores: number;
    };
  }
}

await mkdir(evidence, { recursive: true });
const browser = await chromium.launch({ executablePath, args: software });

async function openPage(viewport: { width: number; height: number }, colorScheme: "light" | "dark", forcedFailure = false) {
  const page = await browser.newPage({
    viewport, colorScheme, offline: true, reducedMotion: "reduce", hasTouch: colorScheme === "dark",
  });
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", message => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("request", request => {
    if (/^https?:/i.test(request.url())) httpRequests.push(request.url());
  });
  await page.addInitScript(force => {
    window.__campusTest = { contexts: new Set(), nativeLosses: 0, nativeRestores: 0 };
    if (force) window.__CAMPUS_3D_FORCE_WEBGL_FAIL__ = true;
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, name: string, ...args: unknown[]) {
      const context = Reflect.apply(original, this, [name, ...args]);
      if (name === "webgl2" && context) window.__campusTest.contexts.add(context);
      return context;
    } as typeof original;
    document.addEventListener("webglcontextlost", () => { window.__campusTest.nativeLosses++; }, true);
    document.addEventListener("webglcontextrestored", () => { window.__campusTest.nativeRestores++; }, true);
  }, forcedFailure);
  return page;
}

const mode = (page: Page, renderer: "svg" | "webgl") => page.locator(`#renderer-mode[data-mode="${renderer}"]`).waitFor();
const visibleSvg = (page: Page) => page.locator("#stage .campus-svg svg").waitFor({ state: "visible" });
const visibleCanvas = (page: Page) => page.locator("#stage canvas").waitFor({ state: "visible" });
const contextCount = (page: Page) => page.evaluate(() => window.__campusTest.contexts.size);
const stats = (page: Page) => page.evaluate(() => window.__CAMPUS_APP__!.getStats()!);
const readout = (page: Page, label: string) => page.locator(`#readouts [data-label="${label}"] [data-value]`).innerText();
const unit = async (page: Page, label: string) =>
  (await page.locator(`#readouts [data-label="${label}"] .readout-unit`).innerText()).trim();
const number = (text: string) => Number(text.trim().replace("−", "-").replace(",", "."));
const nextPaint = (page: Page) => page.evaluate(() => new Promise<void>(resolve => {
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
}));

function near(actual: number, expected: number, tolerance: number, label: string) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected}, received ${actual}`);
}

async function selectLab(page: Page, id: string) {
  await page.locator("#lab-switcher").selectOption(id);
  await page.locator(`main[data-lab="${id}"]`).waitFor();
}

async function slide(page: Page, id: string, value: number) {
  const control = page.locator(`#control-${id}`);
  await control.evaluate((element, target) => {
    const input = element as HTMLInputElement;
    // Use the native setter so React observes the same value transition as a drag.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, String(target));
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
  await nextPaint(page);
  assert.equal(Number(await control.inputValue()), value, id);
}

async function assertLayout(page: Page, width: number, theme: "light" | "dark") {
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    theme: document.documentElement.dataset.theme,
  }));
  assert.deepEqual(dimensions, { width, overflow: 0, theme });
  assert.ok(await page.locator("#linked-2d svg").first().isVisible(), "The linked SVG is visible");
  assert.ok(await page.locator("#readouts .katex").first().isVisible(), "KaTeX readouts are visible");
  assert.ok(await page.getByRole("button", { name: "Putar animasi" }).isVisible(), "Reduced motion starts paused");
  assert.equal(await page.locator("canvas").count(), 1);
}

async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: `${evidence}/${name}`, fullPage: true });
  screenshots.push(name);
}

async function verifyPhysics(page: Page) {
  await selectLab(page, "ms3104-torsion");
  await mode(page, "webgl");
  const omega2 = number(await readout(page, "Frekuensi sudut"));
  near(omega2, Math.sqrt(6), 0.01, "Elastic natural frequency");
  assert.equal(await unit(page, "Frekuensi sudut"), "rad/s");
  assert.equal(await page.locator('#readouts [data-label="Frekuensi sudut"]').getAttribute("data-tex"), "\\omega_2");
  await slide(page, "probeS", 0.2);
  const twistAway = number(await readout(page, "Sudut probe"));
  const diagramAway = await page.locator("#linked-2d").innerHTML();
  assert.ok(Math.abs(twistAway) > 0.08);
  await slide(page, "probeS", 0.53);
  const twistAtNode = number(await readout(page, "Sudut probe"));
  near(twistAtNode, 0, 0.01, "Twist at the shaft node");
  assert.notEqual(await page.locator("#linked-2d").innerHTML(), diagramAway);

  await selectLab(page, "ms3103-hx");
  await mode(page, "webgl");
  const temperatures = async () => ({
    water: number(await readout(page, "Suhu air keluar")),
    oil: number(await readout(page, "Suhu minyak keluar")),
  });
  const counterflow = await temperatures();
  near(counterflow.water, 63.4, 0.06, "Counterflow water outlet");
  near(counterflow.oil, 38.0, 0.06, "Counterflow oil outlet");
  assert.equal(await unit(page, "Suhu air keluar"), "°C");
  assert.ok(counterflow.water > counterflow.oil);
  await page.locator("#control-flowMode").selectOption("1");
  const parallel = await temperatures();
  assert.ok(parallel.water < parallel.oil, "Parallel flow reverses the outlet ordering");

  await selectLab(page, "ms2203-sprinkler");
  await mode(page, "webgl");
  const torque = async () => number(await readout(page, "Torsi penahan"));
  await slide(page, "omega", 15);
  const holdingAt15 = await torque();
  near(holdingAt15, -177.5, 0.06, "Holding torque at 15 rad/s");
  assert.equal(await unit(page, "Torsi penahan"), "N·m");
  await slide(page, "omega", 250);
  const holdingAt250 = await torque();
  assert.ok(holdingAt250 > 0, "Holding torque is positive at 250 rad/s");

  await selectLab(page, "ee-wr90");
  await mode(page, "webgl");
  await page.locator("#control-mode").selectOption("1");
  await slide(page, "freqGhz", 10);
  const powerAt10 = number(await readout(page, "Daya aksial rata-rata"));
  near(powerAt10, 1.16, 0.01, "TE10 axial power at 10 GHz");
  assert.equal(await unit(page, "Daya aksial rata-rata"), "mW");
  await slide(page, "freqGhz", 5.5);
  const powerAt5_5 = number(await readout(page, "Daya aksial rata-rata"));
  assert.equal(powerAt5_5, 0);
  assert.equal(await readout(page, "Keadaan mode"), "Evanesen");

  await selectLab(page, "ee-stator");
  await mode(page, "webgl");
  await slide(page, "freqHz", 50);
  await page.locator("#control-poles").selectOption("2");
  const rpm2 = number(await readout(page, "Kecepatan sinkron"));
  assert.equal(rpm2, 3000);
  assert.equal(await unit(page, "Kecepatan sinkron"), "rpm");
  await page.locator("#control-poles").selectOption("4");
  const rpm4 = number(await readout(page, "Kecepatan sinkron"));
  assert.equal(rpm4, 1500);
  await page.locator("#control-sequence").selectOption("1");
  assert.match(await page.locator("#linked-2d").getAttribute("aria-label") ?? "", /ABC, berlawanan arah jarum jam/);
  await page.locator("#control-sequence").selectOption("-1");
  assert.match(await page.locator("#linked-2d").getAttribute("aria-label") ?? "", /ACB, searah jarum jam/);
  return { omega2, twistAway, twistAtNode, counterflow, parallel, holdingAt15, holdingAt250, powerAt10, powerAt5_5, rpm2, rpm4 };
}

async function measurePerformance(page: Page) {
  await selectLab(page, "ms3104-torsion");
  await mode(page, "webgl");
  const samples = await page.evaluate(async () => {
    const app = window.__CAMPUS_APP__!;
    const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const orbit: number[] = [];
    const activation: number[] = [];
    for (let iteration = 0; iteration < 20; iteration++) {
      const start = performance.now();
      app.orbitBy(iteration % 2 ? -0.15 : 0.15);
      await paint();
      orbit.push(performance.now() - start);
    }

    for (let iteration = 0; iteration < 20; iteration++) {
      app.setRenderer("svg");
      await paint();
      const renderingMode = document.getElementById("renderer-mode")!;
      const start = performance.now();
      const activated = new Promise<void>((resolve, reject) => {
        const observer = new MutationObserver(() => {
          if (renderingMode.dataset.mode !== "webgl") return;
          clearTimeout(timer);
          observer.disconnect();
          resolve();
        });
        const timer = window.setTimeout(() => {
          observer.disconnect();
          reject(new Error("Warm WebGL activation timed out"));
        }, 5000);
        observer.observe(renderingMode, { attributes: true, attributeFilter: ["data-mode"] });
      });
      app.setRenderer("webgl");
      await activated;
      activation.push(performance.now() - start);
    }
    return { orbit, activation };
  });
  const p95 = (values: number[]) => Number([...values].sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1].toFixed(2));
  return {
    lab: "ms3104-torsion", viewport: desktop, sampleCount: samples.orbit.length,
    orbitP95Ms: p95(samples.orbit), warmActivationP95Ms: p95(samples.activation),
    orbitSamplesMs: samples.orbit, warmActivationSamplesMs: samples.activation,
    ...await stats(page),
  };
}

try {
  const lazy = await openPage(desktop, "light");
  await lazy.goto(file + "?initial=svg");
  await mode(lazy, "svg");
  await visibleSvg(lazy);
  await nextPaint(lazy);
  assert.equal(await lazy.locator("canvas").count(), 0);
  assert.equal(await contextCount(lazy), 0);
  await lazy.getByRole("button", { name: "Aktifkan WebGL" }).click();
  await mode(lazy, "webgl");
  await visibleCanvas(lazy);
  assert.equal(await lazy.locator("canvas").count(), 1);
  assert.equal(await contextCount(lazy), 1);
  await lazy.close();
  console.log("Lazy SVG activation passed");

  const page = await openPage(desktop, "light");
  await page.goto(file);
  await mode(page, "webgl");
  await visibleCanvas(page);
  const fontLoaded = await page.evaluate(async () => {
    const faces = await document.fonts.load('16px "KaTeX_Main"');
    return faces.some(face => face.status === "loaded");
  });
  assert.ok(fontLoaded, "KaTeX loads from the embedded font");
  const backend = (await stats(page)).backend;
  assert.match(backend, /SwiftShader/i);

  const labStats: Record<string, Awaited<ReturnType<typeof stats>>> = {};
  for (const id of labs) {
    await selectLab(page, id);
    await mode(page, "webgl");
    await assertLayout(page, desktop.width, "light");
    labStats[id] = await stats(page);
    assert.ok(labStats[id].drawCalls > 0 && labStats[id].triangles > 0, `${id} draws WebGL meshes`);
    await capture(page, `desktop-${id}-light.png`);

    if (comparisonLabs.has(id)) {
      await page.locator("#compare-toggle").click();
      await page.locator(".production-svg").waitFor();
      assert.ok(await page.locator(".production-svg polygon, .production-svg polyline, .production-svg circle").count() > 0);
      await visibleCanvas(page);
      await assertLayout(page, desktop.width, "light");
      await capture(page, `compare-${id}-1536.png`);
      if (id === "ms3104-torsion") {
        const projection = () => page.locator(".production-svg polygon, .production-svg polyline")
          .evaluateAll(marks => marks.map(mark => mark.getAttribute("points")).join(";"));
        const before = await projection();
        await page.getByRole("button", { name: "Orbit kanan" }).click();
        assert.ok(await projection() !== before, "Orbit changes the projected geometry");
        await page.getByRole("button", { name: "Atur ulang tampilan" }).click();
        assert.ok(await projection() === before, "Reset restores the original projected geometry");
      }
      await page.locator("#compare-toggle").click();
    }
  }
  await page.getByRole("button", { name: "Gunakan tema gelap" }).click();
  await assertLayout(page, desktop.width, "dark");
  await page.getByRole("button", { name: "Gunakan tema terang" }).click();
  console.log("Desktop and comparison captures completed");

  const physics = await verifyPhysics(page);
  console.log("All five interactive physics checks passed");
  const canvas = await page.locator("#stage canvas").elementHandle();
  assert.ok(canvas);
  let handoffs = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (const id of labs) {
      await selectLab(page, id);
      assert.ok(await page.locator("canvas").count() <= 1);
      await mode(page, "webgl");
      assert.equal(await contextCount(page), 1, `${id} reuses the WebGL2 context`);
      assert.equal(await page.locator("canvas").count(), 1);
      assert.ok(await page.locator("#stage canvas").evaluate((current, original) => current === original, canvas));
      handoffs++;
    }
  }
  assert.equal(handoffs, 10);

  await page.evaluate(() => window.__CAMPUS_3D_SIMULATE_CONTEXT_LOSS__!(true));
  await mode(page, "svg");
  await visibleSvg(page);
  assert.ok(!await page.locator("#stage canvas").isVisible());
  assert.equal(await page.evaluate(() => window.__campusTest.nativeLosses), 1);
  await page.evaluate(() => window.__CAMPUS_3D_SIMULATE_CONTEXT_LOSS__!(false));
  await mode(page, "webgl");
  await visibleCanvas(page);
  assert.equal(await contextCount(page), 1);
  assert.equal(await page.evaluate(() => window.__campusTest.nativeRestores), 1);
  await canvas.dispose();
  console.log("Context handoffs and native recovery passed");

  await page.getByRole("button", { name: "Gunakan SVG" }).click();
  await mode(page, "svg");
  await visibleSvg(page);
  await page.getByRole("button", { name: "Aktifkan WebGL" }).click();
  await mode(page, "webgl");
  assert.equal(await contextCount(page), 1);
  const performance = await measurePerformance(page);
  assert.equal(await contextCount(page), 1);

  const answer = page.getByRole("button", { name: "Periksa jawaban" });
  assert.ok(await answer.isDisabled());
  await page.locator('input[name="answer"][value="b"]').check();
  await answer.click();
  assert.ok(await page.getByText("Jawaban belum tepat", { exact: true }).isVisible());
  await page.locator('input[name="answer"][value="a"]').check();
  await answer.click();
  assert.ok(await page.getByText("Jawaban benar", { exact: true }).isVisible());
  await page.getByText("Model dan asumsi", { exact: true }).click();
  assert.ok(await page.locator("details[open] p").isVisible());
  await capture(page, "challenge-ms3104-torsion.png");
  const restingAngle = await readout(page, "Sudut cakram 1");
  await page.getByRole("button", { name: "Putar animasi" }).click();
  await page.waitForFunction(angle => (
    document.querySelector('[data-label="Sudut cakram 1"] [data-value]')?.textContent !== angle
  ), restingAngle);
  await page.getByRole("button", { name: "Jeda animasi" }).click();
  assert.ok(await page.getByRole("button", { name: "Putar animasi" }).isVisible());
  await page.close();

  const phone = await openPage(mobile, "dark");
  await phone.goto(file);
  await mode(phone, "webgl");
  for (const id of labs) {
    await selectLab(phone, id);
    await mode(phone, "webgl");
    await assertLayout(phone, mobile.width, "dark");
    await capture(phone, `mobile-${id}-dark.png`);
  }
  await phone.getByRole("button", { name: "Gunakan tema terang" }).tap();
  await assertLayout(phone, mobile.width, "light");
  await phone.getByRole("button", { name: "Gunakan tema gelap" }).tap();
  await assertLayout(phone, mobile.width, "dark");
  await selectLab(phone, "ee-wr90");
  await mode(phone, "webgl");
  await phone.locator("#compare-toggle").tap();
  const [baseline, upgrade] = await Promise.all([
    phone.locator(".baseline").boundingBox(),
    phone.locator(".upgrade").boundingBox(),
  ]);
  assert.ok(baseline && upgrade && upgrade.y >= baseline.y + baseline.height, "Mobile comparison stacks vertically");
  await assertLayout(phone, mobile.width, "dark");
  await phone.close();

  const failed = await openPage(mobile, "dark", true);
  await failed.goto(file + "?initial=svg");
  await visibleSvg(failed);
  await failed.getByRole("button", { name: "Aktifkan WebGL" }).click();
  await nextPaint(failed);
  await mode(failed, "svg");
  await visibleSvg(failed);
  assert.equal(await contextCount(failed), 0);
  assert.equal(await failed.locator("canvas").count(), 0);
  await slide(failed, "probeS", 0.2);
  assert.ok(Math.abs(number(await readout(failed, "Sudut probe"))) > 0.08);
  const fallbackFrame = await failed.locator("#stage .campus-svg svg").innerHTML();
  await failed.locator("#stage").press("ArrowRight");
  assert.notEqual(await failed.locator("#stage .campus-svg svg").innerHTML(), fallbackFrame);
  await capture(failed, "fallback-ms3104-torsion.png");
  await failed.close();

  assert.deepEqual(httpRequests, []);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  const report = {
    file, browser: browser.version(), backend, offline: true, httpRequests, pageErrors, consoleErrors, screenshots,
    cases: labs, viewports: { desktop, mobile }, labStats, physics, handoffs, webgl2ContextsDuringHandoffs: 1,
    recovery: { forcedFailure: true, nativeContextLost: true, nativeContextRestored: true },
    performance,
  };
  await Bun.write(`${evidence}/report.json`, JSON.stringify(report, null, 2) + "\n");
  console.log(`${screenshots.length} captures, ${handoffs} WebGL2 handoffs, ${performance.sampleCount} samples per timing metric`);
  console.log(`${evidence}/report.json`);
} finally {
  await browser.close();
}
