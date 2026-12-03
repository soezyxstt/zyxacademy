import { expect, test } from "@playwright/test";

for (const [placement, section] of [["stacked Diktat", "#diktat-web"], ["disk teaching", "#disk-reader"]] as const) {
  test(`3D controls stay clickable with overlapping KaTeX in ${placement}`, async ({ page }, testInfo) => {
    await page.emulateMedia({
      reducedMotion: "reduce",
      colorScheme: testInfo.project.name === "mobile-380" ? "dark" : "light",
    });
    expect((await page.goto("/visual-fixtures/learning-ui"))?.ok()).toBe(true);
    const scene = page.locator(`${section} [data-assessment-scene-3d]`);
    const svg = scene.getByRole("img", { name: /Visual 3D/ });
    const reset = scene.getByRole("button", { name: "Atur ulang sudut pandang 3D" });
    const zoomIn = scene.getByRole("button", { name: "Perbesar visual 3D" });
    const zoomOut = scene.getByRole("button", { name: "Perkecil visual 3D" });
    await expect(svg).toBeVisible();
    const initial = await svg.innerHTML();
    await zoomIn.click();
    const zoomed = await svg.innerHTML();
    expect(zoomed).not.toBe(initial);
    await zoomOut.click();
    await expect.poll(() => svg.innerHTML()).toBe(initial);

    await svg.press("ArrowRight");
    await expect.poll(() => svg.innerHTML()).not.toBe(initial);
    const orbited = await svg.innerHTML();
    const count = scene.getByRole("slider", { name: "Jumlah potongan" });
    const initialCount = await count.inputValue();
    await scene.getByText("2D", { exact: true }).click();
    await expect(scene.locator("[data-scene-profile]")).toBeVisible();
    await count.press("ArrowRight");
    await expect(count).not.toHaveValue(initialCount);
    await scene.getByText("3D", { exact: true }).click();
    await expect(count).not.toHaveValue(initialCount);
    await count.press("ArrowLeft");
    await expect(count).toHaveValue(initialCount);
    await expect.poll(() => svg.innerHTML()).toBe(orbited);
    await reset.scrollIntoViewIfNeeded();
    const math = scene.locator("p.math-text .katex").last();
    await expect(math).toBeVisible();
    // Reproduce the collision independently of font metrics and caption wrapping.
    const overlapping = await math.evaluate((glyph: HTMLElement) => {
      const button = glyph.closest("[data-assessment-scene-3d]")!
        .querySelector('button[aria-label="Atur ulang sudut pandang 3D"]')!;
      const target = button.getBoundingClientRect();
      const x = target.x + target.width / 2;
      const y = target.y + target.height / 2;
      const before = glyph.getBoundingClientRect();
      Object.assign(glyph.style, {
        position: "relative",
        left: `${x - before.x - before.width / 2}px`,
        top: `${y - before.y - before.height / 2}px`,
      });
      const after = glyph.getBoundingClientRect();
      return after.left < x && after.right > x && after.top < y && after.bottom > y;
    });
    expect(overlapping).toBe(true);
    await expect.poll(() => reset.evaluate(button => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })).toBe(true);
    await reset.click();
    await expect.poll(() => svg.innerHTML()).toBe(initial);

    expect(await math.evaluate(glyph => getComputedStyle(glyph).pointerEvents)).toBe("auto");
    await svg.press("ArrowLeft");
    await expect.poll(() => svg.innerHTML()).not.toBe(initial);
    await reset.press("Enter");
    await expect.poll(() => svg.innerHTML()).toBe(initial);
  });
}
