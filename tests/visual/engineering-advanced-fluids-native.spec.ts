import { expect, test } from "@playwright/test";
import { mockAnonymousSceneFixture, openSceneReadouts, selectSceneSvg } from "./scene-3d-fixture";

test("current SVG reader follows the prescribed fluid coordinates in 3D and XZ", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await mockAnonymousSceneFixture(page);
  const theme = testInfo.project.name === "mobile-380" ? "dark" : "light";
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.addInitScript(value => localStorage.setItem("theme", value), theme);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const response = await page.goto("/visual-fixtures/engineering-3d/fluids-baseline");
  expect(response?.ok()).toBe(true);
  const scene = page.locator("[data-assessment-scene-3d]");
  await selectSceneSvg(scene);
  const readings = (await openSceneReadouts(scene)).locator("dd");
  const time = scene.getByRole("slider", { name: "Waktu animasi" });
  await expect(readings).toHaveText(["0,450 m", "-0,350 m", "-0,600 m"]);
  await expect(scene.getByRole("img", { name: /Visual 3D/ })).toBeVisible();
  await time.press("End");
  await expect(time).toHaveValue("5");
  await expect(readings).toHaveText(["-0,236 m", "-0,459 m", "0,967 m"]);
  await page.evaluate(() => document.fonts.ready);
  const capture = (name: string) => scene.screenshot({
    path: testInfo.outputPath(name), style: "nextjs-portal { display: none; }", animations: "disabled",
  });
  await capture("native-3d-at-5s.png");
  await scene.getByText("2D", { exact: true }).click();
  await expect(scene.getByRole("img", { name: /Proyeksi xz lintasan yang diketahui/ })).toBeVisible();
  await expect(time).toHaveValue("5");
  await expect(readings).toHaveText(["-0,236 m", "-0,459 m", "0,967 m"]);
  await capture("native-xz-at-5s.png");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});
