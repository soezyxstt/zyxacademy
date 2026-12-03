import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium, type Page } from "playwright-core";
import { labs } from "./labs";
import { verifyFluidTask } from "./fluids-browser";
import { verifyVibrationTask } from "./vibration-browser";

const evidence = resolve(import.meta.dir, "../../../artifacts/visual-quality/engineering-advanced");
const file = pathToFileURL(resolve(process.argv[2] ?? `${evidence}/engineering-advanced.html`)).href;
await mkdir(evidence, { recursive: true });
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? "/usr/bin/google-chrome";
const software = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const browser = await chromium.launch({ executablePath, args: software });
const warnings: string[] = [];
const outgoing: string[] = [];

const selectLab = (page: Page, id: string) => page.locator(`#labs a[href="#${id}"]`).click();
const active = (page: Page, renderer: string) => page.locator(`#stage[data-renderer="${renderer}"]`).waitFor();
const capture = (page: Page, name: string) => page.screenshot({ path: `${evidence}/${name}.png`, fullPage: true });

function observe(page: Page) {
  page.on("pageerror", error => warnings.push(error.message));
  page.on("request", request => {
    if (/^https?:/.test(request.url())) outgoing.push(request.url());
  });
}

async function slide(page: Page, id: string, value: number) {
  await page.locator(`#control-${id}`).evaluate((element, value) => {
    const slider = element as HTMLInputElement;
    slider.value = String(value);
    slider.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}


async function assertDetectorProjections(page: Page, renderer: "svg" | "webgl") {
  await active(page, renderer);
  const port = page.getByLabel("Detector port");
  const axes = page.locator("#detector-projections svg[data-component]");
  const measurements = [];
  for (const view of ["default", "orbited"]) {
    if (view === "orbited") {
      const before = await page.locator("#labels").innerHTML();
      await page.locator("#stage").press("ArrowRight");
      await page.locator("#stage").press("ArrowUp");
      assert.notEqual(await page.locator("#labels").innerHTML(), before, `${renderer} 3D orbit`);
    }
    for (const [index, name, snapshotSign] of [[0, "A", -1], [1, "B", 1]] as const) {
      await port.selectOption(String(index));
      await page.getByText(`(${index ? "0.35" : "-0.35"}, 0.15, 0.30) m`, { exact: true }).waitFor();
      const direction = await axes.evaluateAll(figures => {
        function visibleVector(line: SVGLineElement) {
          const matrix = line.getScreenCTM()!;
          const start = new DOMPoint(line.x1.baseVal.value, line.y1.baseVal.value).matrixTransform(matrix);
          const end = new DOMPoint(line.x2.baseVal.value, line.y2.baseVal.value).matrixTransform(matrix);
          return { x: end.x - start.x, y: end.y - start.y };
        }
        return figures.map(figure => {
          const positive = visibleVector(figure.querySelector<SVGLineElement>("[data-normal-axis]")!);
          const arrow = visibleVector(figure.querySelector<SVGLineElement>("[data-projection]")!);
          return (positive.x * arrow.x + positive.y * arrow.y) / Math.hypot(positive.x, positive.y);
        });
      });
      assert.deepEqual(direction.map(Math.sign), [snapshotSign, 1], `${renderer} ${view} port ${name}`);
      assert.ok(direction.every(length => Math.abs(length) > 10), `${renderer} ${view} port ${name} has visible shafts`);
      measurements.push({ renderer, view, port: name, signedScreenPixels: direction.map(value => Number(value.toFixed(1))) });
      if (view === "default") {
        const evidence = renderer === "webgl" ? (name === "A" ? "02-em-flux-port-a" : "03-em-flux-port-b") : `01-em-projections-svg-port-${name.toLowerCase()}`;
        await capture(page, evidence);
      } else if (name === "A" && renderer === "webgl") {
        await capture(page, "02-em-projections-orbited");
      }
    }
  }
  await page.getByRole("button", { name: "Reset view" }).click();
  await port.selectOption("0");
  await page.getByText("(-0.35, 0.15, 0.30) m", { exact: true }).waitFor();
  return measurements;
}

try {
  const page = await browser.newPage({ viewport: { width: 1536, height: 864 }, offline: true });
  observe(page);
  await page.goto(file + "#em");
  await active(page, "svg");
  assert.equal(await page.locator("canvas").count(), 0);
  assert.equal(await page.locator("#feedback").isVisible(), false);
  await capture(page, "01-em-svg");

  await slide(page, "slice", 0.30);
  await slide(page, "phase", 180);
  await slide(page, "polarization", 30);
  await slide(page, "time", 0.35);
  const svgDetectorProjections = await assertDetectorProjections(page, "svg");

  await page.getByRole("button", { name: "Enable WebGL" }).click();
  await active(page, "webgl");
  const backend = await page.locator("#geometry canvas").evaluate(canvas => {
    const gl = (canvas as HTMLCanvasElement).getContext("webgl2")!;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return { renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      version: gl.getParameter(gl.VERSION) };
  });

  const webglDetectorProjections = await assertDetectorProjections(page, "webgl");
  const portA = await page.locator("#readouts").innerText();
  assert.match(portA, /\(-0.54, 0.19, 0.81\) W\/m²/);
  assert.match(portA, /\(-0.37, 1.60, 1.67\) W\/m²/);
  await page.getByLabel("Detector port").selectOption("1");
  await page.getByText("(0.17, 3.29, 1.29) W/m²", { exact: true }).waitFor();
  const portB = await page.locator("#readouts").innerText();
  assert.notEqual(portA, portB);
  await page.getByLabel("Detector port").selectOption("0");
  await page.getByLabel("Vectors on the slice").selectOption("1");
  await page.locator('#labels [data-text="E"]').waitFor();
  const before = await page.locator("#labels").innerHTML();
  await page.locator("#stage").press("ArrowRight");
  await page.locator("#stage").press("ArrowUp");
  assert.notEqual(await page.locator("#labels").innerHTML(), before);
  await capture(page, "04-em-fields-orbited");
  await page.getByRole("radio", { name: "Port A only" }).check();
  await page.getByRole("button", { name: "Check answer" }).click();
  await page.getByText("−0.396 W/m²", { exact: false }).waitFor();

  const cases = [];
  for (const lab of labs) {
    await selectLab(page, lab.id);
    await page.locator(`main[data-lab="${lab.id}"]`).waitFor();
    await active(page, "webgl");
    assert.equal(await page.locator("#geometry canvas").count(), 1);
    await capture(page, `desktop-${lab.id}`);
    const target = lab.controls[0];
    if ("choices" in target) {
      if (target.choices.length > 1) await page.locator(`#control-${target.id}`).selectOption(String(target.choices[1].value));
    } else {
      await page.locator(`#control-${target.id}`).press("ArrowRight");
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 1536);
    cases.push(lab.id);
  }

  await verifyFluidTask(page, name => capture(page, name));
  await selectLab(page, "vibration");
  await verifyVibrationTask(page, name => capture(page, name));

  await selectLab(page, "heat");
  await page.locator('main[data-lab="heat"]').waitFor();
  await slide(page, "time", 30);
  await slide(page, "slice", 25);
  await page.getByText("49.43 °C", { exact: true }).waitFor();
  await capture(page, "heat-original-probe-b");
  await slide(page, "slice", 75);
  await page.getByText("44.63 °C", { exact: true }).waitFor();
  await page.getByLabel("Conductivity").selectOption("1");
  await page.getByText("42.59 °C", { exact: true }).waitFor();
  await capture(page, "heat-swapped-probe-a");
  await slide(page, "slice", 25);
  await page.getByText("33.01 °C", { exact: true }).waitFor();
  await page.getByRole("radio", { name: "B in the original, A after the swap", exact: true }).check();
  await page.getByRole("button", { name: "Check answer" }).click();
  await page.locator("#feedback strong").getByText("Correct", { exact: true }).waitFor();

  await selectLab(page, "vortex");
  await page.locator('main[data-lab="vortex"]').waitFor();
  await page.getByLabel("Layers").selectOption("2");
  await slide(page, "time", 0);
  await slide(page, "slice", 2);
  const stretching = (probe: string) => page.locator(".readout").filter({
    has: page.getByText(`Probe ${probe} · ω·Sω`, { exact: true }),
  });
  await stretching("A").getByText("-0.088", { exact: true }).waitFor();
  await slide(page, "slice", 6);
  await stretching("B").getByText("+0.088", { exact: true }).waitFor();
  await slide(page, "time", 1);
  await stretching("B").getByText("+0.120", { exact: true }).waitFor();
  await slide(page, "slice", 2);
  await stretching("A").getByText("+0.103", { exact: true }).waitFor();
  await capture(page, "vortex-probe-a-time-1");
  await page.getByRole("radio", { name: "B only, then both", exact: true }).check();
  await page.getByRole("button", { name: "Check answer" }).click();
  await page.locator("#feedback strong").getByText("Correct", { exact: true }).waitFor();

  await page.locator("#geometry canvas").evaluate(canvas => {
    const gl = (canvas as HTMLCanvasElement).getContext("webgl2")!;
    const contextLoss = gl.getExtension("WEBGL_lose_context");
    if (!contextLoss) throw new Error("Context-loss extension missing");
    contextLoss.loseContext();
  });
  await active(page, "svg");
  await page.getByText("WebGL context lost. Showing SVG.", { exact: true }).waitFor();
  assert.equal(await page.locator("#geometry canvas").count(), 0);
  await page.getByRole("button", { name: "Retry WebGL" }).click();
  await active(page, "webgl");
  await page.close();

  const mobile = await browser.newPage({ viewport: { width: 380, height: 844 }, hasTouch: true, colorScheme: "dark", offline: true });
  observe(mobile);
  await mobile.goto(file + "#em");
  await mobile.getByRole("button", { name: "Enable WebGL" }).tap();
  await active(mobile, "webgl");
  for (const lab of labs) {
    await selectLab(mobile, lab.id);
    await mobile.locator(`main[data-lab="${lab.id}"]`).waitFor();
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth), 380);
    await capture(mobile, `mobile-${lab.id}`);
  }

  const disabled = await chromium.launch({ executablePath, args: ["--disable-webgl"] });
  try {
    const svg = await disabled.newPage({ offline: true, viewport: { width: 380, height: 844 } });
    observe(svg);
    await svg.goto(file + "#em");
    await svg.getByRole("button", { name: "Enable WebGL" }).click();
    await svg.getByText("WebGL2 unavailable. Showing SVG.", { exact: true }).waitFor();
    await active(svg, "svg");
    assert.equal(await svg.locator("canvas").count(), 0);
    await slide(svg, "time", 0.35);
    await svg.locator("#stage").press("ArrowRight");
    await capture(svg, "05-em-svg-fallback");
  } finally {
    await disabled.close();
  }
  assert.deepEqual(warnings, []);
  assert.deepEqual(outgoing, []);
  const report = { file, browser: browser.version(), backend, cases, offline: true, pageErrors: warnings, httpRequests: outgoing,
    detectorProjections: [...svgDetectorProjections, ...webglDetectorProjections],
    checks: ["EM detector flux values and visible signed projections", "fluid collector task", "vibration actuator and mode task", "heat probe ordering", "vortex stretching signs", "E and B display", "yaw and pitch", "one shared active canvas", "380 and 1536 px", "WebGL context loss and retry", "WebGL initialization failure"] };
  await Bun.write(`${evidence}/report.json`, JSON.stringify(report, null, 2) + "\n");
  console.log(report);
} finally {
  await browser.close();
}
