import { expect, test, type Locator } from "@playwright/test";
import {
  PIPE_INSPECTION_CHECK_ID, PIPE_INSPECTION_SECTION_SLUG,
} from "../fixtures/engineering-3d-pipe-inspection";
import { mockAnonymousSceneFixture, selectSceneSvg } from "./scene-3d-fixture";

async function findObservedRadius(svg: Locator) {
  const dots = await svg.locator("circle").evaluateAll(circles => Object.fromEntries(circles.map(circle => [
    circle.getAttribute("fill"), [Number(circle.getAttribute("cx")), Number(circle.getAttribute("cy"))],
  ])));
  const origin = dots["var(--color-status-success)"];
  const halfway = dots["var(--brand-primary)"];
  const rim = dots["var(--muted-foreground)"];
  const probe = dots["var(--color-brand-secondary)"];
  expect(origin && halfway && rim && probe).toBeTruthy();
  const distance = ([x, y]: number[], [u, v]: number[]) => Math.hypot(x - u, y - v);
  expect(distance(origin, halfway)).toBeGreaterThan(8);
  expect(distance(halfway, rim)).toBeGreaterThan(8);
  const radius = [origin, halfway, rim].findIndex(tick => distance(tick, probe) < 0.1);
  expect(radius).toBeGreaterThanOrEqual(0);
  return radius;
}

test("student inspects two 3D probe placements before drawing different conclusions from the same speed", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await mockAnonymousSceneFixture(page);
  const theme = testInfo.project.name === "mobile-380" ? "dark" : "light";
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
  await page.addInitScript(value => localStorage.setItem("theme", value), theme);
  const failures: string[] = [];
  page.on("pageerror", error => failures.push(error.message));
  const start = await page.goto(`/visual-fixtures/engineering-3d/pipe-article?inspection=a&section=${PIPE_INSPECTION_SECTION_SLUG}`);
  expect(start?.ok()).toBe(true);
  let learner = page;

  for (const [caseId, expectedRadius, expectedRate, expectedDecision] of [
    ["a", 1, "2,92", "Pompa lolos."],
    ["b", 0, "2,19", "Debit terlalu rendah."],
  ] as const) {
    const section = learner.locator(`[data-section-slug="${PIPE_INSPECTION_SECTION_SLUG}"]`);
    await expect(section.getByRole("heading", { name: `Periksa pemasangan ${caseId.toUpperCase()}` })).toBeVisible();
    const observedSpeed = section.locator("strong").filter({ hasText: "0,058" });
    await expect(observedSpeed).toBeVisible();
    const speed = Number((await observedSpeed.textContent())?.match(/\d+,\d+/)?.[0].replace(",", "."));
    expect(speed).toBe(0.058);

    const scene = section.locator("[data-assessment-scene-3d]");
    const stage = await selectSceneSvg(scene);
    const svg = stage.locator("svg");
    const check = section.locator(`#block-${PIPE_INSPECTION_CHECK_ID}`);
    const equivalent = scene.locator("p").filter({ hasText: "Dari ujung pipa, ujung probe P" });
    await expect(equivalent).toBeHidden();
    await expect(check.getByText("Penjelasan dan pembahasan")).toBeHidden();
    await expect(check.getByRole("radiogroup")).toBeHidden();
    const shape = () => svg.locator("polyline").first().getAttribute("points");
    const initialShape = await shape();
    await stage.press("ArrowRight");
    await expect.poll(shape).not.toBe(initialShape);
    // The observation is made from the projected 3D ticks and probe, before opening the 2D equivalent.
    const observedRadius = await findObservedRadius(svg);
    expect(observedRadius).toBe(expectedRadius);
    const factor = 1 / (2 * (1 - (observedRadius / 2) ** 2));
    const litersPerMinute = speed * factor * Math.PI * (0.02 ** 2) * 60_000;
    const estimatedRate = litersPerMinute.toLocaleString("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    expect(estimatedRate).toBe(expectedRate);

    const capture = (element: Locator, name: string) => element.screenshot({
      path: testInfo.outputPath(`${caseId}-${name}.png`),
      style: "nextjs-portal { display: none; } header.sticky.top-0, .sticky.bottom-0 { visibility: hidden; }",
      animations: "disabled",
    });
    await capture(scene, "3d-inspection");

    await check.getByRole("button", { name: "Kerjakan" }).click();
    const option = check.getByRole("radio", { name: new RegExp(estimatedRate) });
    await expect(option).not.toHaveText(caseId.toUpperCase());
    const decision = check.getByText(expectedDecision, { exact: false }).first();
    await expect(decision).toBeVisible();
    await option.click();
    const evaluation = learner.waitForResponse(response =>
      new URL(response.url()).pathname.endsWith("/pipe-article/check/evaluate")
      && response.request().method() === "POST", { timeout: 25_000 });
    await check.getByRole("button", { name: "Periksa jawaban" }).click();
    const result = await evaluation;
    expect(result.ok()).toBe(true);
    const payload = await result.json();
    expect(payload.result.verdict).toBe("correct");
    expect(payload).not.toHaveProperty("explanation");
    expect(payload.result).not.toHaveProperty("explanation");
    await expect(check.getByRole("status")).toContainText("Benar");
    await expect(check.getByText("Penjelasan dan pembahasan")).toBeHidden();
    await check.getByRole("button", { name: "Buka jawaban dan pembahasan" }).click();
    await expect(check.getByText(new RegExp(`debitnya ${estimatedRate} L/menit`))).toBeVisible({ timeout: 25_000 });
    await capture(check, "verified-decision");

    await scene.getByText("2D", { exact: true }).click();
    const crossSection = scene.getByRole("img", { name: /Penampang dari ujung pipa/ });
    await expect(crossSection).toBeVisible();
    await expect(equivalent).toContainText(new RegExp(`${observedRadius}\\s*cm`));
    await expect.poll(() => findObservedRadius(crossSection)).toBe(observedRadius);
    await capture(scene, "accessible-equivalent");

    if (caseId === "a") {
      const [next] = await Promise.all([
        learner.waitForEvent("popup"),
        section.getByRole("link", { name: "Periksa pemasangan B" }).click(),
      ]);
      next.on("pageerror", error => failures.push(error.message));
      await next.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
      learner = next;
    }
  }
  expect(failures).toEqual([]);
  expect(await learner.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
