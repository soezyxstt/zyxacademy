import { expect, test, type Locator } from "@playwright/test";
import { engineeringDepthProbes } from "../fixtures/engineering-3d-depth";

async function readouts(scene: Locator) {
  return scene.locator("dl dd").allTextContents();
}

test("records SVG depth and linked engineering readouts", async ({ page }, testInfo) => {
  const theme = testInfo.project.name === "mobile-380" ? "dark" : "light";
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.addInitScript(value => localStorage.setItem("theme", value), theme);
  const response = await page.goto("/visual-fixtures/engineering-3d");
  expect(response?.ok()).toBe(true);
  await page.evaluate(() => document.fonts.ready);

  const depth = page.locator("#depth [data-assessment-scene-3d]");
  const svg = depth.getByRole("img", { name: /Visual 3D/ });
  await expect(svg).toHaveAttribute("viewBox", "0 0 520 330");
  const visible = await svg.locator("polygon").evaluateAll((faces: SVGPolygonElement[], probes) =>
    probes.map(({ x, y }) => faces.findLast(face => face.isPointInFill(new DOMPoint(x, y)))?.getAttribute("stroke")),
  engineeringDepthProbes.map(({ x, y }) => ({ x, y })));
  expect(visible).toEqual(["var(--color-brand-secondary)", "var(--brand-primary)"]);
  await svg.screenshot({ path: testInfo.outputPath("svg-depth.png") });

  const pipe = page.locator("#laminar-pipe [data-assessment-scene-3d]");
  expect((await readouts(pipe)).map(value => Number.parseFloat(value))).toEqual([4, 3, 0, 2]);
  await pipe.getByText("2D", { exact: true }).click();
  await expect(pipe).toHaveAttribute("data-scene-view", "2d");
  await pipe.getByRole("slider", { name: /Laju di pusat/ }).press("ArrowRight");
  expect((await readouts(pipe)).map(value => Number.parseFloat(value.replace(",", ".")))).toEqual([4.5, 3.375, 0, 2.25]);
  await pipe.getByText("3D", { exact: true }).click();
  await expect(pipe).toHaveAttribute("data-scene-view", "3d");
  await expect(pipe.getByRole("slider", { name: /Laju di pusat/ })).toHaveValue("4.5");

  const wire = page.locator("#straight-wire [data-assessment-scene-3d]");
  expect((await readouts(wire)).map(value => Number.parseFloat(value))).toEqual([30, 15]);
  await wire.getByText("2D", { exact: true }).click();
  await expect(wire).toHaveAttribute("data-scene-view", "2d");
  await wire.getByRole("slider", { name: /Arus bertanda/ }).press("ArrowRight");
  await expect.poll(async () => (await readouts(wire)).map(value => Number.parseFloat(value))).toEqual([40, 20]);

  await page.locator("#laminar-pipe").screenshot({ path: testInfo.outputPath("laminar-pipe.png") });
  await page.locator("#straight-wire").screenshot({ path: testInfo.outputPath("straight-wire.png") });
});

test("samples first and repeated SVG orbit frames", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const response = await page.goto("/visual-fixtures/engineering-3d");
  expect(response?.ok()).toBe(true);
  const scene = page.locator("#depth [data-assessment-scene-3d]");
  const svg = scene.getByRole("img", { name: /Visual 3D/ });
  const reset = scene.getByRole("button", { name: "Atur ulang sudut pandang 3D" });
  await expect(svg).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const initial = await svg.locator("polygon").first().getAttribute("points");
  // Let the page hydrate. A round-trip through the real keyboard and reset handlers confirms readiness.
  await svg.press("ArrowRight");
  await expect.poll(() => svg.locator("polygon").first().getAttribute("points")).not.toBe(initial);
  await reset.click();
  await expect.poll(() => svg.locator("polygon").first().getAttribute("points")).toBe(initial);

  const measure = (key: "ArrowLeft" | "ArrowRight") => svg.evaluate((element, pressedKey) =>
    new Promise<number>((resolve, reject) => {
      const first = element.querySelector("polygon")?.getAttribute("points");
      const timeout = window.setTimeout(() => {
        observer.disconnect();
        reject(new Error("Orbit did not change the SVG"));
      }, 1500);
      const observer = new MutationObserver(() => {
        if (element.querySelector("polygon")?.getAttribute("points") === first) return;
        observer.disconnect();
        window.clearTimeout(timeout);
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - start)));
      });
      observer.observe(element, { subtree: true, attributes: true, attributeFilter: ["points"] });
      const start = performance.now();
      element.dispatchEvent(new KeyboardEvent("keydown", { key: pressedKey, bubbles: true }));
    }), key);

  const initialInteractionMs = await measure("ArrowRight");
  const samplesMs = [];
  for (let i = 0; i < 20; i++) samplesMs.push(await measure(i % 2 === 0 ? "ArrowLeft" : "ArrowRight"));
  const sorted = samplesMs.toSorted((a, b) => a - b);
  const metrics = {
    browser: await page.evaluate(() => navigator.userAgent),
    viewport: page.viewportSize(),
    scene: "depth",
    activationRequired: false,
    initialInteractionMs,
    orbitMedianMs: (sorted[9] + sorted[10]) / 2,
    orbitP95Ms: sorted[18],
    samplesMs,
  };
  console.log(`SVG orbit ${testInfo.project.name} ${JSON.stringify(metrics)}`);
  await testInfo.attach("svg-orbit-metrics", { body: JSON.stringify(metrics, null, 2), contentType: "application/json" });
});
