import { expect, test, type Locator, type Page } from "@playwright/test";
import { engineeringDepthProbes } from "../fixtures/engineering-3d-depth";
import { mockAnonymousSceneFixture, openSceneReadouts, sceneHud, sceneStage } from "./scene-3d-fixture";

test.beforeEach(async ({ page }) => {
  await mockAnonymousSceneFixture(page);
  // Keep the SVG benchmark independent of WebGL warm-up and lease transfers.
  await page.addInitScript(() => { window.__ZYX_SCENE3D_FORCE_SVG__ = true; });
});

const sceneById = (page: Page, id: string) =>
  page.locator(`#fixture-${id} [data-assessment-scene-3d]`);

async function readouts(scene: Locator) {
  return (await scene.locator(`${sceneHud} dd`).allTextContents()).map(value => Number.parseFloat(value.replace(",", ".")));
}

test("records SVG depth and linked engineering readouts", async ({ page }, testInfo) => {
  const theme = testInfo.project.name === "mobile-380" ? "dark" : "light";
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.addInitScript(value => localStorage.setItem("theme", value), theme);
  const response = await page.goto("/visual-fixtures/engineering-3d");
  expect(response?.ok()).toBe(true);
  await page.evaluate(() => document.fonts.ready);

  const depth = sceneById(page, "depth");
  const svg = sceneStage(depth).locator("svg");
  await expect(svg).toHaveAttribute("viewBox", "0 0 520 330");
  const visible = await svg.locator("polygon").evaluateAll((faces, probes) =>
    probes.map(({ x, y }) => faces.findLast(face =>
      face instanceof SVGPolygonElement && face.isPointInFill(new DOMPoint(x, y)))?.getAttribute("stroke")),
  engineeringDepthProbes.map(({ x, y }) => ({ x, y })));
  const colors = { primary: "var(--brand-primary)", secondary: "var(--color-brand-secondary)" };
  expect(visible).toEqual(engineeringDepthProbes.map(probe => colors[probe.svg]));
  const capture = (element: Locator, name: string) =>
    element.screenshot({ path: testInfo.outputPath(name), style: "nextjs-portal { display: none; }" });
  await capture(svg, "svg-depth.png");

  const pipe = sceneById(page, "laminar-pipe");
  await openSceneReadouts(pipe);
  await expect.poll(() => readouts(pipe)).toEqual([4, 3, 0, 2]);
  await pipe.getByText("2D", { exact: true }).click();
  await expect(pipe).toHaveAttribute("data-scene-view", "2d");
  await pipe.getByRole("slider", { name: /Laju di pusat/ }).press("ArrowRight");
  await expect.poll(() => readouts(pipe)).toEqual([4.5, 3.375, 0, 2.25]);
  await pipe.getByText("3D", { exact: true }).click();
  await expect(pipe).toHaveAttribute("data-scene-view", "3d");
  await expect(pipe.getByRole("slider", { name: /Laju di pusat/ })).toHaveValue("4.5");

  const wire = sceneById(page, "straight-wire");
  await openSceneReadouts(wire);
  await expect.poll(() => readouts(wire)).toEqual([30, 15]);
  await wire.getByText("2D", { exact: true }).click();
  await expect(wire).toHaveAttribute("data-scene-view", "2d");
  await wire.getByRole("slider", { name: /Arus bertanda/ }).press("ArrowRight");
  await expect.poll(() => readouts(wire)).toEqual([40, 20]);

  await capture(pipe, "laminar-pipe.png");
  await capture(wire, "straight-wire.png");
});

test("samples first and repeated SVG orbit frames", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const response = await page.goto("/visual-fixtures/engineering-3d");
  expect(response?.ok()).toBe(true);
  const scene = sceneById(page, "depth");
  const stage = sceneStage(scene);
  const svg = stage.locator("svg");
  const reset = scene.getByRole("button", { name: "Atur ulang sudut pandang 3D" });
  await expect(svg).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const initial = await svg.locator("polygon").first().getAttribute("points");
  // Let the page hydrate. A round-trip through the real keyboard and reset handlers confirms readiness.
  await stage.press("ArrowRight");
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
