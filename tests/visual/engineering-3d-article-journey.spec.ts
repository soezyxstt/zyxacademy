import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  PIPE_FLOW_ARTICLE_TITLE, PIPE_FLOW_CHECK_ID, PIPE_FLOW_CONTROL, PIPE_FLOW_READOUTS,
} from "../fixtures/engineering-3d-pipe-article";
import { mockAnonymousSceneFixture, openSceneReadouts, selectSceneSvg } from "./scene-3d-fixture";

async function orbit(page: Page, svg: Locator, touch: boolean) {
  await svg.scrollIntoViewIfNeeded();
  const bounds = await svg.boundingBox();
  expect(bounds).not.toBeNull();
  const x = Math.round(bounds!.x + bounds!.width / 2);
  const y = Math.round(bounds!.y + bounds!.height / 2);
  if (!touch) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 36, y + 12, { steps: 4 });
    await page.mouse.up();
    return;
  }
  const session = await page.context().newCDPSession(page);
  try {
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - 18, y: y + 6 }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x - 36, y: y + 12 }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } finally {
    await session.detach();
  }
}

test("student uses a pipe probe reading to decide whether the oil pump passes", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await mockAnonymousSceneFixture(page);
  const mobile = testInfo.project.name === "mobile-380";
  const theme = mobile ? "dark" : "light";
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
  await page.addInitScript(value => localStorage.setItem("theme", value), theme);
  const runtimeErrors: string[] = [];
  page.on("pageerror", error => runtimeErrors.push(error.message));
  const response = await page.goto("/visual-fixtures/engineering-3d/pipe-article");
  expect(response?.ok()).toBe(true);
  await expect(page.getByRole("heading", { name: PIPE_FLOW_ARTICLE_TITLE })).toBeVisible();
  await expect(page.getByText("2,8 dan 3,2 L/menit", { exact: true })).toBeVisible();
  const investigation = page.getByRole("region", { name: "Geser probe, amati debit" });
  await expect(investigation.getByRole("heading", { level: 4 })).toHaveText([
    "Buat prediksi", "Amati visual", "Jelaskan hubungan", "Hitung dan periksa", "Putuskan apakah pompa lolos",
  ]);
  await expect(investigation.getByText(/Mana yang kamu perkirakan naik/)).toBeVisible();

  const scene = investigation.locator("[data-assessment-scene-3d]");
  const stage = await selectSceneSvg(scene);
  const portrait = () => stage.locator("svg polyline").first().getAttribute("points");
  const hud = await openSceneReadouts(scene);
  const reading = (label: string) => hud.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) }).locator("dd");
  const probeSpeed = reading(PIPE_FLOW_READOUTS.probeSpeed);
  const modelRate = reading(PIPE_FLOW_READOUTS.modelRate);
  const uncheckedRate = reading(PIPE_FLOW_READOUTS.uncheckedRate);
  await expect(probeSpeed).toHaveText("0,060 m/s");
  await expect(reading(PIPE_FLOW_READOUTS.averageSpeed)).toHaveText("0,040 m/s");
  await expect(modelRate).toHaveText("3,02 L/menit");
  await expect(uncheckedRate).toHaveText("4,52 L/menit");
  const capture = (element: Locator, name: string) => element.screenshot({
    path: testInfo.outputPath(name),
    style: "nextjs-portal { display: none; } header.sticky.top-0, .sticky.bottom-0 { visibility: hidden; }",
    animations: "disabled",
  });
  const initial = await portrait();
  // Keyboard interaction confirms learner-view hydration before the mouse or touch orbit.
  await stage.press("ArrowRight");
  await expect.poll(portrait).not.toBe(initial);
  const orbitStart = await portrait();
  await orbit(page, stage, mobile);
  await expect.poll(portrait).not.toBe(orbitStart);
  await capture(scene, "1-rotated-probe.png");

  await scene.getByText("2D", { exact: true }).click();
  await expect(scene.getByText("Irisan melalui sumbu dan probe")).toBeVisible();
  const probe = scene.getByRole("slider", { name: PIPE_FLOW_CONTROL });
  await expect(probe).toHaveValue("1");
  const flatProbeY = await scene.locator("svg circle").last().getAttribute("cy");
  await probe.press("Home");
  await expect(probe).toHaveValue("0");
  await expect(probeSpeed).toHaveText("0,080 m/s");
  await expect(modelRate).toHaveText("3,02 L/menit");
  await expect(uncheckedRate).toHaveText("6,03 L/menit");
  await expect(scene.locator("svg circle").last()).not.toHaveAttribute("cy", flatProbeY!);
  await capture(scene, "2-center-reading.png");

  await probe.press("End");
  await expect(probe).toHaveValue("2");
  await expect(probeSpeed).toHaveText("0,000 m/s");
  await expect(modelRate).toHaveText("3,02 L/menit");
  await expect(uncheckedRate).toHaveText("0,00 L/menit");
  await capture(scene, "3-wall-reading.png");
  await scene.getByText("3D", { exact: true }).click();
  await expect(probe).toHaveValue("2");
  const restoredOrbit = await portrait();
  await scene.getByRole("button", { name: "Atur ulang sudut pandang 3D" }).click();
  await expect.poll(portrait).not.toBe(restoredOrbit);
  await expect(probeSpeed).toHaveText("0,000 m/s");

  await expect(investigation.getByText("Pompa lolos uji.", { exact: true })).toBeVisible();
  await expect(investigation.getByText(/galat \+100%/)).toBeVisible();
  await expect(investigation.getByText(/Nilai 32 jauh di bawah/)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const worked = investigation.locator("#pipe-worked");
  await expect(worked.locator("[data-display-formula]")).toHaveCount(4);
  await expect(worked.locator("[data-math-overflow-right]")).toHaveCount(0);
  await capture(worked, "4-worked-decision.png");

  const check = page.locator(`#block-${PIPE_FLOW_CHECK_ID}`);
  const submit = async (verdict: string) => {
    const evaluation = page.waitForResponse(response => new URL(response.url()).pathname.endsWith("/pipe-article/check/evaluate")
      && response.request().method() === "POST", { timeout: 25_000 });
    await check.getByRole("button", { name: "Periksa jawaban" }).click();
    expect((await evaluation).ok()).toBe(true);
    await expect(check.getByRole("status")).toContainText(verdict);
  };
  await check.getByRole("button", { name: "Kerjakan" }).click();
  await check.getByRole("radio", { name: /debitnya menjadi nol/ }).click();
  await submit("Belum tepat");
  await check.getByRole("button", { name: "Coba lagi" }).click();
  await check.getByRole("radio", { name: /Pompa tetap lolos/ }).click();
  await submit("Benar");
  await check.getByRole("button", { name: "Buka jawaban dan pembahasan" }).click();
  await expect(check.getByText(/Debit menjumlahkan aliran melalui seluruh penampang/)).toBeVisible();
  await capture(check, "5-graded-transfer.png");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(runtimeErrors).toEqual([]);
});
