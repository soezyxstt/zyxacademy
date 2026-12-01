import { expect, test } from "@playwright/test";

test("calorimetry presets stay visible without moving the authored graph window", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const response = await page.goto("/visual-fixtures/scientific-canvas");
  expect(response?.ok()).toBe(true);
  const graph = page.getByRole("region", { name: "Uji pengaruh kapasitas kalor" });
  const trace = graph.locator('path[data-series-id="temp"]');
  await expect(trace).toBeVisible();
  const points = () => trace.evaluate((element: SVGPathElement) => {
    const clip = element.ownerSVGElement!.querySelector("clipPath rect")!;
    const start = element.getPointAtLength(0);
    const end = element.getPointAtLength(element.getTotalLength());
    return {
      startX: start.x, startY: start.y, endY: end.y,
      top: Number(clip.getAttribute("y")), height: Number(clip.getAttribute("height")),
    };
  });
  const initial = await points();
  const select = async (capacity: number) => {
    const escaped = String(capacity).replace(".", "[.,]");
    const button = graph.getByRole("button", { name: new RegExp(`: ${escaped}$`) });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  };
  await graph.getByRole("button", { name: "Parameter", exact: true }).click();
  for (const capacity of [2.7, 10.8, 5.4]) {
    await select(capacity);
    const state = await points();
    const expected = 22.1 + 297.6 * 0.64 / (32.06 * capacity);
    expect(state.startY).toBeCloseTo(initial.startY, 1);
    expect(state.startX).toBeCloseTo(initial.startX, 1);
    expect(Math.abs(state.endY - (state.top + state.height * (24.5 - expected) / 2.5))).toBeLessThan(0.1);
    expect(state.endY).toBeGreaterThan(state.top);
    expect(state.endY).toBeLessThan(state.top + state.height);
    if (capacity === 2.7) {
      await graph.screenshot({ path: testInfo.outputPath("calorimetry-low-capacity.png"), animations: "disabled" });
    }
  }

  await graph.getByRole("button", { name: "Interaksi grafik" }).click();
  await graph.getByRole("button", { name: "Perkecil tampilan grafik" }).click();
  const zoomed = await points();
  expect(zoomed.startX).toBeGreaterThan(initial.startX);
  await graph.getByRole("img").press("ArrowLeft");
  const panned = await points();
  expect(panned.startX).toBeGreaterThan(zoomed.startX);
  await select(2.7);
  expect((await points()).startX).toBeCloseTo(panned.startX, 1);
  await select(5.4);
  await graph.getByRole("button", { name: "Atur ulang tampilan grafik" }).click();
  expect(await points()).toEqual(initial);
});
