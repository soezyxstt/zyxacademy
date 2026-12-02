import { expect, test } from "@playwright/test";
import { verifyZyraScenes } from "./zyra-3d-fixture";

for (const placement of ["quiz", "tryout", "article", "sheet"] as const) {
  for (const theme of ["light", "dark"] as const) {
    test(`${placement} interactive Zyra scenes in ${theme}`, async ({ page }, info) => {
      test.setTimeout(90_000);
      await verifyZyraScenes(page, placement, theme, async (scene, view) => {
        expect(await scene.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
        await page.screenshot({ path: info.outputPath(`screenshots/${view}.png`), animations: "disabled" });
      });
    });
  }
}
