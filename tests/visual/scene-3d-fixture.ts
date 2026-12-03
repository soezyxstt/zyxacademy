import { expect, type Locator, type Page } from "@playwright/test";
import { mockFixtureBackground } from "./inline-zyra-fixture";

export const sceneCanvas = "canvas[data-scene3d-webgl]";
export const sceneHud = "[data-scene3d-hud]";

export async function mockAnonymousSceneFixture(page: Page) {
  await mockFixtureBackground(page);
  await page.route("**/api/auth/get-session**", route => route.fulfill({ json: null }));
}

export function sceneStage(scene: Locator) {
  return scene.getByRole("img", { name: /Visual 3D/ });
}

export async function selectSceneSvg(scene: Locator) {
  const stage = sceneStage(scene);
  await stage.scrollIntoViewIfNeeded();
  await stage.focus();
  await scene.getByRole("button", { name: "Gunakan SVG", exact: true }).click();
  await expect(scene).toHaveAttribute("data-scene3d-render-mode", "svg");
  await expect(stage.locator("svg")).toBeVisible();
  return stage;
}

export async function openSceneReadouts(scene: Locator) {
  await scene.getByRole("button", { name: "Tampilkan pembacaan" }).click();
  const hud = scene.locator(sceneHud);
  await expect(hud).toBeVisible();
  return hud;
}

export async function expectSceneHudInStage(scene: Locator) {
  const hud = scene.locator(sceneHud);
  await expect(hud).toBeVisible();
  // The frame includes the gutters around the centered drawing surface.
  const bounds = await sceneStage(scene).locator("..").boundingBox();
  const readouts = await hud.boundingBox();
  expect(bounds).not.toBeNull();
  expect(readouts).not.toBeNull();
  expect(readouts!.x).toBeGreaterThanOrEqual(bounds!.x - 1);
  expect(readouts!.y).toBeGreaterThanOrEqual(bounds!.y - 1);
  expect(readouts!.x + readouts!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width + 1);
  expect(readouts!.y + readouts!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height + 1);
}
