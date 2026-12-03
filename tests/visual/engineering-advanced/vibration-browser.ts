import { expect } from "@playwright/test";
import type { Locator, Page } from "playwright-core";

async function setRange(slider: Locator, position: number) {
  await slider.evaluate((element, value) => {
    const input = element as HTMLInputElement;
    input.value = String(value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, position);
  await expect(slider).toHaveValue(String(position));
}

export async function verifyVibrationTask(page: Page, capture: (name: string) => Promise<unknown>) {
  const stage = page.locator("#stage");
  const marker = (label: string) => page.locator(`#labels [data-text="${label}"]`);
  const view = page.getByLabel("View", { exact: true });
  const phase = page.locator("#control-phase");
  const readings = page.locator("#readouts");
  const feedback = page.locator("#feedback");
  await expect(page.getByRole("heading", { name: "Heave and roll of a two-mount chassis" })).toBeVisible();
  for (const label of ["A", "B", "P", "Q", "k_L", "k_R"]) await expect(marker(label)).toBeVisible();
  await expect(readings).toContainText("1.64 Hz / 2.81 Hz");
  await expect(feedback).toBeHidden();

  await view.selectOption("2");
  await setRange(phase, 0);
  const a = await marker("A").getAttribute("style");
  const b = await marker("B").getAttribute("style");
  await setRange(phase, 180);
  await expect(marker("A")).not.toHaveAttribute("style", a!);
  await expect(marker("B")).not.toHaveAttribute("style", b!);
  if (await stage.getAttribute("data-renderer") === "svg") {
    await page.getByRole("button", { name: "Enable WebGL", exact: true }).click();
  }
  await expect(stage).toHaveAttribute("data-renderer", "webgl");
  await expect(stage.locator("canvas")).toBeVisible();
  await capture("vibration-upper-mode-at-180");

  await view.selectOption("0");
  await setRange(page.locator("#control-frequency"), 2.81);
  await setRange(phase, 135);
  await page.getByLabel("Actuator pad", { exact: true }).selectOption("1");
  await expect(readings).toContainText("2.38 / 4.46 mm");
  await expect(readings).toContainText("167°");
  const scale = page.getByLabel("Motion scale", { exact: true });
  const fullMotion = await marker("B").getAttribute("style");
  await scale.selectOption("1");
  await expect(marker("B")).not.toHaveAttribute("style", fullMotion!);
  await expect(readings).toContainText("2.38 / 4.46 mm");
  await scale.selectOption("10");
  await expect(marker("B")).toHaveAttribute("style", fullMotion!);
  await capture("vibration-driven-q");

  await page.getByLabel("Actuator pad", { exact: true }).selectOption("0");
  await expect(readings).toContainText("0.79 / 0.13 mm");
  await expect(readings).toContainText("6°");
  const beforeOrbit = await marker("Q").getAttribute("style");
  await page.getByRole("button", { name: "Orbit right", exact: true }).click();
  await expect(marker("Q")).not.toHaveAttribute("style", beforeOrbit!);
  await expect(feedback).toBeHidden();
  await capture("vibration-driven-p");

  const check = page.getByRole("button", { name: "Check answer", exact: true });
  await page.getByRole("radio", { name: "Pad Q. A and B move in opposite directions.", exact: true }).check();
  await check.click();
  await expect(feedback).toContainText("Correct choice is Pad P");
  await page.getByRole("radio", { name: "Pad P. A and B move in opposite directions.", exact: true }).check();
  await expect(feedback).toBeHidden();
  await check.click();
  await expect(feedback.locator("strong")).toHaveText("Correct");
  await expect(feedback).toContainText("4.46 to 0.13 mm");
  await capture("vibration-correct-conclusion");
}
