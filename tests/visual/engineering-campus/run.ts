import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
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
const labGroups = [
  { label: "Teknik Mesin", ids: ["ms3104-torsion", "ms3103-hx", "ms2203-sprinkler"] },
  { label: "Teknik Elektro", ids: ["ee-wr90", "ee-stator"] },
  { label: "Matematika", ids: ["math-revolution", "math-curl-div", "math-double-integral"] },
  { label: "Fisika", ids: ["phys-collision", "phys-doppler", "phys-gauss-dipole"] },
];
const labs = labGroups.flatMap(({ ids }) => ids);
const comparisonLabs = new Set([
  "ms3104-torsion", "ms3103-hx", "ee-wr90", "math-revolution", "phys-collision", "phys-doppler",
]);
const staticLabs = new Set(["math-revolution", "math-double-integral", "phys-gauss-dipole"]);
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
const number = (text: string) => Number(text.trim().replace("−", "-").replace(",", ".").replace(/°$/, ""));
const readNumber = async (page: Page, label: string) => number(await readout(page, label));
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

async function assertLabGroups(page: Page) {
  assert.deepEqual(await page.locator("#lab-switcher optgroup").evaluateAll(groups => groups.map(group => ({
    label: group.getAttribute("label"),
    ids: Array.from(group.querySelectorAll("option"), option => option.value),
  }))), labGroups);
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
  near(Number(await control.inputValue()), value, 1e-9, id);
}

async function assertLayout(page: Page, width: number, theme: "light" | "dark", id: string) {
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.clientWidth,
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    theme: document.documentElement.dataset.theme,
    toolbarHeight: document.querySelector(".toolbar")!.getBoundingClientRect().height,
    docked: document.querySelector(".stage-panel .stages + .controls") !== null,
  }));
  assert.deepEqual(dimensions, { width, overflow: 0, theme, toolbarHeight: 43, docked: true });
  await assertDefaultOverlays(page);
  if (!staticLabs.has(id)) {
    assert.ok(await page.getByRole("button", { name: "Putar animasi" }).isVisible(), "Reduced motion starts paused");
  }
  assert.equal(await page.locator("canvas").count(), 1);
}

async function assertDefaultOverlays(page: Page) {
  assert.equal(await page.locator("#readouts-hud").count(), 0);
  assert.equal(await page.locator("#linked-2d").count(), 0);
  assert.equal(await page.locator("#readouts-toggle").getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator("#diagram-toggle").getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator("#legend-toggle").getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator("#labels-toggle").getAttribute("aria-pressed"), "true");
}

async function assertHud(page: Page, id: string) {
  const hud = page.locator(".viewport > #readouts-hud");
  const [box, viewport] = await Promise.all([hud.boundingBox(), page.locator(".upgrade .viewport").boundingBox()]);
  assert.ok(box && viewport && box.x > viewport.x && box.y > viewport.y
    && box.x + box.width < viewport.x + viewport.width && box.y + box.height < viewport.y + viewport.height,
  `${id}: HUD fits strictly inside the viewport`);
  const expectedRows = id === "phys-gauss-dipole" ? 3 : id === "phys-collision" ? 5 : 4;
  assert.equal(await hud.locator("[data-label]").count(), expectedRows, `${id}: compact readout count`);
  assert.ok(await hud.locator(".katex").first().isVisible());
  assert.equal(await hud.locator("#readouts").evaluate(list => list.scrollHeight - list.clientHeight), 0,
    `${id}: compact readouts fit without scrolling`);
}

async function verifyOverlayStates(page: Page, id: "ms3103-hx" | "ms3104-torsion", touch = false) {
  const readouts = page.getByRole("button", { name: "Tampilkan pembacaan", pressed: false });
  const diagram = page.getByRole("button", { name: "Tampilkan grafik 2D", pressed: false });
  const card = page.locator(".stage-panel");
  const compactHeight = (await card.boundingBox())!.height;
  if (touch) await readouts.tap();
  else await readouts.click();
  await assertHud(page, id);
  assert.equal((await card.boundingBox())!.height, compactHeight, "The HUD does not change the card height");
  assert.ok(await page.getByRole("button", { name: "Sembunyikan pembacaan", pressed: true }).isVisible());
  assert.ok(await page.locator(".upgrade .viewport").evaluate(viewport => {
    const box = viewport.getBoundingClientRect();
    return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.matches("#stage canvas");
  }), "The center of the stage remains interactive with the HUD open");
  await capture(page, `overlay-states/${touch ? "mobile" : "desktop"}-hud-readouts.png`);

  const more = page.getByRole("button", { name: "Lainnya", expanded: false });
  await more.press("Enter");
  assert.ok(await page.locator("#readouts [data-label]").count() > 4);
  await page.getByRole("button", { name: "Ringkas", expanded: true }).press("Enter");
  await assertHud(page, id);

  await diagram.click();
  assert.ok(await page.locator("#linked-2d svg").isVisible());
  assert.ok((await card.boundingBox())!.height > compactHeight);
  await page.getByRole("button", { name: "Sembunyikan grafik 2D", pressed: true }).click();
  assert.equal(await page.locator("#linked-2d").count(), 0);
  assert.equal((await card.boundingBox())!.height, compactHeight, "Closing the drawer restores the compact card height");

  await diagram.click();
  await page.locator("#legend-toggle").click();
  await page.locator("#labels-toggle").click();
  await selectLab(page, "ee-stator");
  await assertHud(page, "ee-stator");
  assert.ok(await page.locator("#linked-2d svg").isVisible());
  assert.equal(await page.locator(".legend").count(), 0);
  assert.equal(await page.locator("#stage").getAttribute("data-hide-labels"), "true");
  assert.equal(await page.locator('#readouts [data-label="Diameter luar stator"], #readouts [data-label="Panjang inti"]').count(), 0);
  await page.evaluate(() => window.__CAMPUS_APP__!.setOverlays({ readouts: false, diagram: false, legend: true, labels: true }));
  await assertDefaultOverlays(page);
  await selectLab(page, id);
  await mode(page, "webgl");
}

async function verifyViewerToggles(page: Page, touch = false) {
  const legendToggle = page.locator("#legend-toggle");
  const labelsToggle = page.locator("#labels-toggle");
  const colorbar = page.locator(".viewport .colorbar");
  const legend = page.locator(".legend");
  const visibleLabels = page.locator("#stage .campus-label:visible");
  const pressLegend = () => touch ? legendToggle.tap() : legendToggle.click();
  const pressLabels = () => touch ? labelsToggle.tap() : labelsToggle.press("Space");

  assert.ok(await page.getByRole("button", { name: "Sembunyikan legenda", pressed: true }).isVisible());
  assert.ok(await colorbar.isVisible());
  assert.ok(await legend.isVisible());
  await visibleLabels.first().waitFor();
  await pressLegend();
  assert.ok(await page.getByRole("button", { name: "Tampilkan legenda", pressed: false }).isVisible());
  assert.ok(!await colorbar.isVisible());
  assert.ok(!await legend.isVisible());
  await visibleLabels.first().waitFor();
  await pressLegend();
  assert.ok(await page.getByRole("button", { name: "Sembunyikan legenda", pressed: true }).isVisible());
  assert.ok(await colorbar.isVisible());
  assert.ok(await legend.isVisible());

  assert.ok(await page.getByRole("button", { name: "Sembunyikan label 3D", pressed: true }).isVisible());
  await pressLabels();
  assert.ok(await page.getByRole("button", { name: "Tampilkan label 3D", pressed: false }).isVisible());
  assert.equal(await page.locator("#stage").getAttribute("data-hide-labels"), "true");
  await page.getByRole("button", { name: "Orbit kanan" }).click();
  assert.equal(await visibleLabels.count(), 0);
  assert.ok(await colorbar.isVisible());
  assert.ok(await legend.isVisible());
  await pressLabels();
  assert.ok(await page.getByRole("button", { name: "Sembunyikan label 3D", pressed: true }).isVisible());
  assert.equal(await page.locator("#stage").getAttribute("data-hide-labels"), null);
  await visibleLabels.first().waitFor();
  await page.getByRole("button", { name: "Atur ulang tampilan" }).click();
}

async function verifyToggleChips(page: Page) {
  const cutaway = page.getByRole("switch", { name: "Potongan muka gelombang" });
  const cone = page.getByRole("switch", { name: "Tampilkan kerucut Mach" });
  assert.equal(await page.locator(".toggle-chips").getByRole("switch").count(), 2);
  assert.equal(await cutaway.getAttribute("id"), "control-cutaway");
  assert.equal(await cone.getAttribute("id"), "control-showMachCone");
  const before = await cutaway.isChecked();
  const coneBefore = await cone.isChecked();
  await page.locator(".toggle-chip").filter({ has: cutaway }).tap();
  assert.equal(await cutaway.isChecked(), !before);
  assert.equal(await cone.isChecked(), coneBefore);
  await cutaway.press("Space");
  assert.equal(await cutaway.isChecked(), before);
}

async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const fullPage = !/^(?:(?:desktop|mobile|compare)-|overlay-states\/)/.test(name);
  if (!fullPage) await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `${evidence}/${name}`, fullPage });
  screenshots.push(name);
}

async function assertComparisonSplit(page: Page) {
  const [baseline, upgrade] = await Promise.all([
    page.locator(".baseline .viewport").boundingBox(),
    page.locator(".upgrade .viewport").boundingBox(),
  ]);
  assert.ok(baseline && upgrade);
  assert.equal(upgrade.y, baseline.y);
  assert.equal(upgrade.height, baseline.height);
  near(upgrade.width, baseline.width, 1, "Comparison divides the viewport evenly");
  near(upgrade.x, baseline.x + baseline.width, 1, "Comparison views sit side by side");
}

async function verifyComparisonCamera(page: Page, id: string) {
  const projection = async () => {
    const coordinates = await page.locator(".production-svg polygon, .production-svg polyline, .production-svg circle")
      .evaluateAll(marks => marks.map(mark => mark.getAttribute("points")
        ?? [mark.getAttribute("cx"), mark.getAttribute("cy"), mark.getAttribute("r")].join(",")).sort());
    return createHash("sha256").update(JSON.stringify(coordinates)).digest("hex");
  };
  const canvas = page.locator("#stage canvas");
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  assert.ok(box);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const home = await projection();

  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 56, y + 31, { steps: 5 });
  assert.notEqual(await projection(), home, `${id} dragging updates the SVG while the pointer is held`);
  await page.mouse.up();

  const reset = page.getByRole("button", { name: "Atur ulang tampilan" });
  await reset.click();
  await nextPaint(page);
  assert.equal(await projection(), home, `${id} reset restores the SVG pose after dragging`);
  const beforePan = await page.evaluate(() => window.__CAMPUS_APP__!.getCameraState());
  assert.ok(beforePan, `${id} reports camera state before right-drag`);
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "right" });
  await page.mouse.move(x + 48, y + 28, { steps: 4 });
  await page.mouse.up({ button: "right" });
  await nextPaint(page);
  const afterPan = await page.evaluate(() => window.__CAMPUS_APP__!.getCameraState());
  assert.deepEqual(afterPan?.target, beforePan.target, `${id} right-drag pan keeps camera target locked in comparison mode`);
  assert.deepEqual(afterPan?.position, beforePan.position, `${id} right-drag pan keeps camera position locked in comparison mode`);
  assert.equal(await projection(), home, `${id} right-drag pan stays locked during side-by-side comparison`);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, -180);
  await nextPaint(page);
  assert.notEqual(await projection(), home, `${id} canvas zoom updates the SVG`);
  await reset.click();
  await page.getByRole("button", { name: "Orbit kanan" }).click();
  assert.notEqual(await projection(), home, `${id} orbit button updates the SVG`);
  await reset.click();
  await nextPaint(page);
  assert.equal(await projection(), home, `${id} reset restores the SVG pose after zooming and orbiting`);
}

async function measureLabelOverlap(page: Page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await nextPaint(page);
  return page.locator("#stage .campus-label:visible").evaluateAll(labels => {
    const boxes = labels.map(label => label.getBoundingClientRect());
    let overlappingPairs = 0;
    boxes.forEach((box, index) => {
      for (const other of boxes.slice(index + 1)) {
        if (box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top) {
          overlappingPairs++;
        }
      }
    });
    return { visible: boxes.length, overlappingPairs };
  });
}

async function verifyPhysics(page: Page) {
  const selectPhysicsLab = async (id: string) => {
    await selectLab(page, id);
    await mode(page, "webgl");
    await assertHud(page, id);
  };
  await page.locator("#readouts-toggle").click();
  await selectPhysicsLab("ms3104-torsion");
  await page.locator("#diagram-toggle").click();
  const omega2 = number(await readout(page, "Frekuensi sudut"));
  near(omega2, Math.sqrt(6), 0.01, "Elastic natural frequency");
  assert.equal(await unit(page, "Frekuensi sudut"), "rad/s");
  assert.equal(await page.locator('#readouts [data-label="Frekuensi sudut"]').getAttribute("data-tex"), "\\omega_2");
  const probe = page.getByRole("slider", { name: "Posisi probe dari cakram 1" });
  const probeFill = () => probe.evaluate(input => (input as HTMLInputElement).style.getPropertyValue("--pct"));
  await probe.press("Home");
  assert.equal(await probeFill(), "0%");
  await probe.press("End");
  assert.equal(await probeFill(), "100%");
  await slide(page, "probeS", 0.2);
  assert.equal(await probeFill(), "25%");
  const twistAway = number(await readout(page, "Sudut probe"));
  const diagramAway = await page.locator("#linked-2d").innerHTML();
  assert.ok(Math.abs(twistAway) > 0.08);
  await slide(page, "probeS", 0.53);
  const twistAtNode = number(await readout(page, "Sudut probe"));
  near(twistAtNode, 0, 0.01, "Twist at the shaft node");
  assert.notEqual(await page.locator("#linked-2d").innerHTML(), diagramAway);
  await page.locator("#diagram-toggle").click();
  await page.locator("#control-mode").selectOption("0");
  assert.equal(await readNumber(page, "Sudut probe tetap"), await readNumber(page, "Sudut cakram 1 tetap"));

  await selectPhysicsLab("ms3103-hx");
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

  await selectPhysicsLab("ms2203-sprinkler");
  const torque = async () => number(await readout(page, "Torsi penahan"));
  await slide(page, "omega", 15);
  const holdingAt15 = await torque();
  near(holdingAt15, -177.5, 0.06, "Holding torque at 15 rad/s");
  assert.equal(await unit(page, "Torsi penahan"), "N·m");
  await slide(page, "omega", 250);
  const holdingAt250 = await torque();
  assert.ok(holdingAt250 > 0, "Holding torque is positive at 250 rad/s");

  await selectPhysicsLab("ee-wr90");
  await page.locator("#control-mode").selectOption("1");
  await slide(page, "freqGhz", 10);
  const powerAt10 = number(await readout(page, "Daya aksial rata-rata"));
  near(powerAt10, 1.16, 0.01, "TE10 axial power at 10 GHz");
  assert.equal(await unit(page, "Daya aksial rata-rata"), "mW");
  assert.equal(await unit(page, "Panjang gelombang pandu"), "mm");
  await slide(page, "freqGhz", 5.5);
  const powerAt5_5 = number(await readout(page, "Daya aksial rata-rata"));
  assert.equal(powerAt5_5, 0);
  assert.equal(await readout(page, "Keadaan mode"), "Evanesen");
  assert.equal(await unit(page, "Konstanta peluruhan"), "m⁻¹");
  assert.equal(await page.locator('[data-label="Panjang gelombang pandu"]').count(), 0);

  await selectPhysicsLab("ee-stator");
  await slide(page, "freqHz", 50);
  await page.locator("#control-poles").selectOption("2");
  const rpm2 = number(await readout(page, "Kecepatan sinkron"));
  assert.equal(rpm2, 3000);
  assert.equal(await unit(page, "Kecepatan sinkron"), "rpm");
  await page.locator("#control-poles").selectOption("4");
  const rpm4 = number(await readout(page, "Kecepatan sinkron"));
  assert.equal(rpm4, 1500);
  await page.locator("#diagram-toggle").click();
  await page.locator("#control-sequence").selectOption("1");
  assert.match(await page.locator("#linked-2d").getAttribute("aria-label") ?? "", /ABC, berlawanan arah jarum jam/);
  await page.locator("#control-sequence").selectOption("-1");
  assert.match(await page.locator("#linked-2d").getAttribute("aria-label") ?? "", /ACB, searah jarum jam/);

  await page.locator("#diagram-toggle").click();
  await selectPhysicsLab("math-revolution");
  await page.locator("#control-method").selectOption("1");
  const washerVolume = await readNumber(page, "Volume eksak");
  near(washerVolume, 8 * Math.PI / 3, 0.0001, "Exact washer volume");
  await page.locator("#control-method").selectOption("0");
  const diskVolume = await readNumber(page, "Volume eksak");
  near(diskVolume, 8 * Math.PI, 0.0001, "Exact disk volume");
  await slide(page, "activeSlice", 8);
  await slide(page, "partitions", 4);
  assert.equal(await page.locator("#control-activeSlice").getAttribute("max"), "4");
  assert.equal(await page.locator("#control-activeSlice").inputValue(), "4");
  assert.match(await page.locator('[data-label="Volume partisi aktif"]').getAttribute("data-tex") ?? "", /_\{4\}$/);

  await selectPhysicsLab("math-curl-div");
  await page.locator("#control-fieldType").selectOption("1");
  assert.equal(await page.locator("#control-alpha").inputValue(), "1");
  assert.equal(await page.locator("#control-beta").inputValue(), "0");
  assert.equal(await readNumber(page, "Divergensi"), 3);
  await page.evaluate(() => window.__CAMPUS_APP__!.setState({ fieldType: 0, beta: -0.7 }));
  assert.equal(await page.locator("#control-alpha").inputValue(), "0");
  assert.equal(await readNumber(page, "Curl sepanjang z"), -1.4);
  await page.locator("#control-fieldType").selectOption("3");
  assert.equal(await page.locator("#control-beta").inputValue(), "0");
  assert.ok(await page.locator("#control-alpha").isDisabled(), "Shear preset disables alpha slider");
  assert.ok(await page.locator("#control-beta").isDisabled(), "Shear preset disables beta slider");
  await slide(page, "probeX", 0.6);
  const shearPositive = await readNumber(page, "Curl sepanjang z");
  near(shearPositive, 1.2, 0.001, "Shear curl at x = 0.6");
  assert.equal(await readNumber(page, "Fluks total"), 0);
  await slide(page, "probeX", -0.6);
  const shearNegative = await readNumber(page, "Curl sepanjang z");
  near(shearNegative, -1.2, 0.001, "Shear curl at x = -0.6");
  assert.equal(await readNumber(page, "Fluks total"), 0);

  await selectPhysicsLab("math-double-integral");
  await slide(page, "gridN", 6);
  const paraboloidVolume = await readNumber(page, "Volume eksak");
  assert.equal(paraboloidVolume, 48);
  const midpoint = await readNumber(page, "Jumlah titik tengah");
  assert.ok(midpoint > paraboloidVolume && midpoint < 49);
  await page.locator("#control-surfaceType").selectOption("1");
  const saddleVolume = await readNumber(page, "Volume eksak");
  assert.equal(saddleVolume, 32);
  assert.equal(await readNumber(page, "Jumlah titik tengah"), 32);

  await selectPhysicsLab("phys-collision");
  await page.locator("#stage").evaluate(stage => stage.scrollIntoView({ block: "center" }));
  await page.getByRole("button", { name: "Putar animasi" }).click();
  await page.waitForFunction(() => Number((document.querySelector('[data-label="Waktu"] [data-value]')?.textContent ?? "").replace(",", ".")) !== 1.35);
  await page.getByRole("button", { name: "Jeda animasi" }).click();
  await slide(page, "timeSec", 1.0);
  near(await readNumber(page, "Waktu"), 1.0, 0.001, "Scrubbing collision time resets playback offset to selected instant");
  await slide(page, "timeSec", 1.55);
  await slide(page, "restitution", 0.5);
  assert.notEqual(await readNumber(page, "Sudut hamburan"), 90);
  await slide(page, "restitution", 1);
  const collisionAngle = await readNumber(page, "Sudut hamburan");
  near(collisionAngle, 90, 0.01, "Elastic equal-mass scattering angle");
  const momentum = await readNumber(page, "Momentum akhir");
  assert.equal(momentum, 8);
  assert.equal(momentum, await readNumber(page, "Momentum awal"));
  assert.equal(await readNumber(page, "Selisih vektor momentum"), 0);

  await selectPhysicsLab("phys-doppler");
  await slide(page, "mach", 0.25);
  await slide(page, "mach", 0.5);
  const dopplerFront = await readNumber(page, "Frekuensi depan");
  const dopplerRear = await readNumber(page, "Frekuensi belakang");
  near(dopplerFront, 880, 0.05, "Approaching Doppler frequency");
  near(dopplerRear, 293.3, 0.05, "Receding Doppler frequency");
  await slide(page, "mach", 1.4);
  const machAngle = await readNumber(page, "Setengah sudut Mach");
  assert.equal(await page.locator('[data-label="Laju sumber"]').count(), 0);
  near(machAngle, 45.58, 0.01, "Mach cone half-angle");

  await selectPhysicsLab("phys-gauss-dipole");
  const singleChargeFlux = await readNumber(page, "Fluks menurut Gauss");
  near(singleChargeFlux, 225.88, 0.01, "Flux enclosing only the positive charge");
  await slide(page, "gaussX", 0);
  await slide(page, "gaussR", 1.1);
  const dipoleFlux = await readNumber(page, "Fluks menurut Gauss");
  assert.equal(dipoleFlux, 0);
  near(await readNumber(page, "Fluks hasil integrasi"), 0, 0.01, "Integrated flux enclosing the dipole");

  await page.locator("#readouts-toggle").click();
  await assertDefaultOverlays(page);
  return {
    omega2, twistAway, twistAtNode, counterflow, parallel, holdingAt15, holdingAt250, powerAt10, powerAt5_5, rpm2, rpm4,
    washerVolume, diskVolume, shearPositive, shearNegative, paraboloidVolume, saddleVolume, collisionAngle, momentum,
    dopplerFront, dopplerRear, machAngle, singleChargeFlux, dipoleFlux,
  };
}

async function verifyContinuousPhase(page: Page) {
  await selectLab(page, "ee-stator");
  await page.locator("#readouts-toggle").click();
  await page.getByRole("button", { name: "Gunakan SVG" }).click();
  await mode(page, "svg");
  await page.locator("#control-poles").selectOption("4");
  await page.locator("#control-sequence").selectOption("1");
  await slide(page, "phaseDeg", 0);
  await page.locator("#stage").evaluate(stage => stage.scrollIntoView({ block: "center" }));
  await nextPaint(page);
  const play = page.getByRole("button", { name: "Putar animasi" });
  await play.click();
  await page.waitForFunction(() => {
    const value = document.querySelector('[data-label="Sudut mekanis"] [data-value]')?.textContent ?? "";
    return Number(value.replace(",", ".")) > 180;
  }, undefined, { timeout: 18_000 });
  await page.getByRole("button", { name: "Jeda animasi" }).click();
  const mechanicalAngleAfterElectricalTurn = await readNumber(page, "Sudut mekanis");
  assert.ok(mechanicalAngleAfterElectricalTurn > 180);
  await page.getByRole("button", { name: "Atur ulang tampilan" }).click();
  assert.equal(await readNumber(page, "Sudut mekanis"), 0);
  await page.getByRole("button", { name: "Aktifkan WebGL" }).click();
  await mode(page, "webgl");
  await page.locator("#readouts-toggle").click();
  await assertDefaultOverlays(page);
  return mechanicalAngleAfterElectricalTurn;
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
  await assertDefaultOverlays(lazy);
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
  await assertLabGroups(page);
  const fontLoaded = await page.evaluate(async () => {
    const faces = await document.fonts.load('16px "KaTeX_Main"');
    return faces.some(face => face.status === "loaded");
  });
  assert.ok(fontLoaded, "KaTeX loads from the embedded font");
  const backend = (await stats(page)).backend;
  assert.match(backend, /SwiftShader/i);

  const labStats: Record<string, Awaited<ReturnType<typeof stats>>> = {};
  const comparisonCameraChecks: string[] = [];
  for (const id of labs) {
    await selectLab(page, id);
    await mode(page, "webgl");
    await assertLayout(page, desktop.width, "light", id);
    labStats[id] = await stats(page);
    assert.ok(labStats[id].drawCalls > 0 && labStats[id].triangles > 0, `${id} draws WebGL meshes`);
    await capture(page, `desktop-${id}-light.png`);
    if (id === "ms3103-hx") {
      await verifyViewerToggles(page);
      await verifyOverlayStates(page, id);
    }

    if (comparisonLabs.has(id)) {
      await page.locator("#compare-toggle").click();
      await page.locator(".production-svg").waitFor();
      assert.ok(await page.locator(".production-svg polygon, .production-svg polyline, .production-svg circle").count() > 0);
      await visibleCanvas(page);
      await assertLayout(page, desktop.width, "light", id);
      await assertComparisonSplit(page);
      await capture(page, `compare-${id}-1536.png`);
      await verifyComparisonCamera(page, id);
      comparisonCameraChecks.push(id);
      await page.locator("#compare-toggle").click();
    }
  }
  await page.getByRole("button", { name: "Gunakan tema gelap" }).click();
  for (const id of labs) {
    await selectLab(page, id);
    await mode(page, "webgl");
    await assertLayout(page, desktop.width, "dark", id);
  }
  await page.getByRole("button", { name: "Gunakan tema terang" }).click();
  console.log("Desktop and comparison captures completed");

  const physics = await verifyPhysics(page);
  const mechanicalAngleAfterElectricalTurn = await verifyContinuousPhase(page);
  console.log("Interactive physics checks passed for all 11 labs, including continuous stator playback");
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
  assert.equal(handoffs, 2 * labs.length);
  const webgl2ContextsDuringHandoffs = await contextCount(page);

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
  await page.locator("#stage").evaluate(stage => stage.scrollIntoView({ block: "center" }));
  await nextPaint(page);
  await page.locator("#readouts-toggle").click();
  const restingAngle = await readout(page, "Sudut cakram 1");
  await page.getByRole("button", { name: "Putar animasi" }).click();
  await page.waitForFunction(angle => (
    document.querySelector('[data-label="Sudut cakram 1"] [data-value]')?.textContent !== angle
  ), restingAngle);
  await page.getByRole("button", { name: "Jeda animasi" }).click();
  assert.ok(await page.getByRole("button", { name: "Putar animasi" }).isVisible());
  await page.locator("#readouts-toggle").click();
  await assertDefaultOverlays(page);
  await page.close();

  const phone = await openPage(mobile, "dark");
  await phone.goto(file);
  await mode(phone, "webgl");
  await assertLabGroups(phone);
  let sprinklerLabels: Awaited<ReturnType<typeof measureLabelOverlap>> | undefined;
  for (const id of labs) {
    await selectLab(phone, id);
    await mode(phone, "webgl");
    await assertLayout(phone, mobile.width, "dark", id);
    const labels = await measureLabelOverlap(phone);
    assert.equal(labels.overlappingPairs, 0, `${id} labels do not overlap at 380 px`);
    if (id === "ms2203-sprinkler") sprinklerLabels = labels;
    await capture(phone, `mobile-${id}-dark.png`);
    if (id === "ms3104-torsion") await verifyOverlayStates(phone, id, true);
    if (id === "math-curl-div") await verifyViewerToggles(phone, true);
    if (id === "phys-doppler") await verifyToggleChips(phone);
  }
  assert.ok(sprinklerLabels && sprinklerLabels.visible > 1, "Sprinkler label check measures multiple visible labels");
  await phone.getByRole("button", { name: "Gunakan tema terang" }).tap();
  for (const id of labs) {
    await selectLab(phone, id);
    await mode(phone, "webgl");
    await assertLayout(phone, mobile.width, "light", id);
  }
  await phone.getByRole("button", { name: "Gunakan tema gelap" }).tap();
  await selectLab(phone, "ms3104-torsion");
  await mode(phone, "webgl");
  for (const width of [596, 597, 676, 677]) {
    await phone.setViewportSize({ width, height: mobile.height });
    await assertLayout(phone, width, "dark", "ms3104-torsion");
  }
  await phone.setViewportSize(mobile);
  await selectLab(phone, "ee-wr90");
  await mode(phone, "webgl");
  await phone.getByRole("button", { name: "Bandingkan SVG" }).tap();
  await assertComparisonSplit(phone);
  await assertLayout(phone, mobile.width, "dark", "ee-wr90");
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
  await failed.locator("#readouts-toggle").tap();
  await slide(failed, "probeS", 0.2);
  assert.ok(Math.abs(number(await readout(failed, "Sudut probe"))) > 0.08);
  const fallbackFrame = await failed.locator("#stage .campus-svg svg").innerHTML();
  await failed.locator("#stage").press("ArrowRight");
  assert.notEqual(await failed.locator("#stage .campus-svg svg").innerHTML(), fallbackFrame);
  await failed.locator("#readouts-toggle").tap();
  await assertDefaultOverlays(failed);
  await capture(failed, "fallback-ms3104-torsion.png");
  await failed.close();

  assert.deepEqual(httpRequests, []);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(consoleErrors, []);
  const report = {
    file, browser: browser.version(), backend, offline: true, httpRequests, pageErrors, consoleErrors, screenshots,
    cases: labs, viewports: { desktop, mobile }, labStats, physics: { ...physics, mechanicalAngleAfterElectricalTurn },
    comparisonCameraChecks, sprinklerLabels, handoffs, webgl2ContextsDuringHandoffs,
    recovery: { forcedFailure: true, nativeContextLost: true, nativeContextRestored: true },
    performance,
  };
  await Bun.write(`${evidence}/report.json`, JSON.stringify(report, null, 2) + "\n");
  console.log(`${screenshots.length} captures, ${handoffs} WebGL2 handoffs, ${performance.sampleCount} samples per timing metric`);
  console.log(`${evidence}/report.json`);
} finally {
  await browser.close();
}
