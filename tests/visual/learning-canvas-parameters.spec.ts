import { expect, test } from "@playwright/test";
import { buildFixture } from "./fixtures/interactive-document-build";

const origin = "http://canvas-parameters.invalid";
let fixture: Awaited<ReturnType<typeof buildFixture>>;
test.beforeAll(async () => {
  test.setTimeout(90_000);
  fixture = await buildFixture("tests/visual/fixtures/learning-canvas-parameters.tsx");
});

for (const theme of ["light", "dark"] as const) {
  test(`embedded parameter labels and thumb remain inside the panel at either endpoint (${theme})`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.route(origin + "/**", route => route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html lang="id" class="' + theme + '"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><div id="root"></div></html>',
    }));
    await page.goto(origin + "/");
    await page.addStyleTag({ content: fixture.styles });
    await page.addScriptTag({ content: fixture.script });

    const plot = page.getByRole("region", { name: "Jarak angkat lapisan" });
    await plot.getByRole("button", { name: "Parameter", exact: true }).click();
    const panel = plot.locator('[data-slot="collapsible-panel"]');
    const slider = panel.getByRole("slider", { name: /^Ubah nilai Posisi irisan/ });
    const thumb = panel.locator('[data-slot="slider-thumb"]');
    const track = panel.locator('[data-slot="slider-track"]');
    const readout = panel.getByText("Posisi irisan (", { exact: true });
    const curve = plot.locator('path[data-series-id="selected"]');
    const atDefault = await curve.getAttribute("d");
    expect(atDefault).toBeTruthy();
    await page.evaluate(() => document.fonts.ready);
    await expect(panel.locator(".katex-html").first()).toBeVisible();
    await expect(panel.locator(".katex-mathml").first()).toHaveCSS("clip-path", "inset(50%)");

    async function expectUnclipped() {
      // Native focus and accessibility scroll-to-item must not silently pan an overflow-hidden panel.
      await slider.evaluate(element => (element as HTMLElement).focus());
      await slider.evaluate(element => element.scrollIntoView({ block: "nearest", inline: "nearest" }));
      await expect(slider).toBeFocused();
      const bounds = await panel.evaluate(element => ({
        left: element.getBoundingClientRect().left,
        right: element.getBoundingClientRect().right,
        offset: element.scrollLeft,
        horizontalOverflow: element.scrollWidth - element.clientWidth,
      }));
      const label = await readout.boundingBox();
      const handle = await thumb.boundingBox();
      expect(bounds.offset).toBe(0);
      expect(bounds.horizontalOverflow).toBeLessThanOrEqual(1);
      expect(label!.x).toBeGreaterThanOrEqual(bounds.left - 0.5);
      // Keep room for the focus ring beside both ends of the 14px thumb.
      expect(handle!.x).toBeGreaterThanOrEqual(bounds.left + 1.5);
      expect(handle!.x + handle!.width).toBeLessThanOrEqual(bounds.right - 1.5);
    }

    for (const endpoint of ["0", "1"]) {
      await panel.getByRole("button", { name: new RegExp(`^Atur Posisi irisan.*: ${endpoint}$`) }).click();
      await expect(slider).toHaveValue(endpoint);
      await expectUnclipped();
      await panel.screenshot({ path: info.outputPath(`parameter-${theme}-${endpoint}.png`), animations: "disabled" });
    }

    await slider.press("Home");
    await expect(slider).toHaveValue("0");
    await expectUnclipped();
    await slider.press("ArrowRight");
    await expect(slider).toHaveValue("0.25");
    await slider.press("End");
    await expect(slider).toHaveValue("1");
    await expectUnclipped();

    const area = (await track.boundingBox())!;
    await page.mouse.move(area.x + area.width, area.y + area.height / 2);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * 0.25, area.y + area.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect(slider).toHaveValue("0.25");
    await expect(curve).not.toHaveAttribute("d", atDefault!);

    await panel.getByRole("button", { name: "Reset parameter", exact: true }).click();
    await expect(slider).toHaveValue("0.5");
    await expect(curve).toHaveAttribute("d", atDefault!);
  });
}
