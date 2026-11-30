import { expect, test } from "@playwright/test";

test("3D view controls remain clickable over positioned math in the summary", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect((await page.goto("/visual-fixtures/learning-ui"))?.ok()).toBe(true);
  const scene = page.locator("#diktat-web [data-assessment-scene-3d]");
  const svg = scene.getByRole("img");
  const reset = scene.getByRole("button", { name: "Reset sudut pandang 3D" });
  await expect(svg).toBeVisible();
  const initial = await svg.innerHTML();
  await svg.press("ArrowRight");
  await expect.poll(() => svg.innerHTML()).not.toBe(initial);

  await reset.scrollIntoViewIfNeeded();
  const math = scene.locator("p.math-text .katex").last();
  await expect(math).toBeVisible();
  // Reproduce the hit-test overlap deterministically without relying on line wraps or font metrics.
  const overlapping = await math.evaluate((glyph: HTMLElement) => {
    const button = glyph.closest("[data-assessment-scene-3d]")!
      .querySelector('button[aria-label="Reset sudut pandang 3D"]')!;
    const target = button.getBoundingClientRect();
    const center = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
    const old = glyph.getBoundingClientRect();
    Object.assign(glyph.style, {
      position: "relative",
      left: `${center.x - old.x - old.width / 2}px`,
      top: `${center.y - old.y - old.height / 2}px`,
    });
    const moved = glyph.getBoundingClientRect();
    return moved.left < center.x && moved.right > center.x && moved.top < center.y && moved.bottom > center.y;
  });
  expect(overlapping).toBe(true);
  await expect.poll(() => reset.evaluate(button => {
    const bounds = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2));
  })).toBe(true);
  await reset.click();
  await expect.poll(() => svg.innerHTML()).toBe(initial);

  // Neither math nor keyboard controls are disabled by the stacking fix.
  expect(await math.evaluate(glyph => getComputedStyle(glyph).pointerEvents)).toBe("auto");
  await svg.press("ArrowLeft");
  await expect.poll(() => svg.innerHTML()).not.toBe(initial);
  await reset.press("Enter");
  await expect.poll(() => svg.innerHTML()).toBe(initial);
});
