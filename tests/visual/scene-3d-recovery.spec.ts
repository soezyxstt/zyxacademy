import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { loadVisualFonts } from "./inline-zyra-fixture";
import { mockAnonymousSceneFixture, sceneCanvas, sceneStage } from "./scene-3d-fixture";

const fixture = "/visual-fixtures/zyra-learning?assessment=quiz";
const captureDirectory = "artifacts/visual-quality/phase3-recovery";

async function openFixture(page: Page, theme: "light" | "dark", expectedChunkFailure = false) {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => {
    if (message.type() !== "error") return;
    // The route deliberately aborts module requests. Other console errors fail.
    if (expectedChunkFailure && /^Failed to load resource: net::ERR_FAILED$/.test(message.text())) return;
    errors.push(message.text());
  });
  page.on("response", response => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  page.on("requestfailed", request => {
    if (expectedChunkFailure && /scene-3d-webgl_(?:pool|webgl-engine)_ts_/.test(request.url())) return;
    errors.push(`${request.failure()?.errorText} ${request.url()}`);
  });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.addInitScript(value => localStorage.setItem("theme", value), theme);
  await mockAnonymousSceneFixture(page);
  expect((await page.goto(fixture, { waitUntil: "domcontentloaded" }))?.ok()).toBe(true);
  expect(new URL(page.url()).pathname).toBe(new URL(fixture, page.url()).pathname);
  await loadVisualFonts(page);
  const scene = page.locator("[data-assessment-scene-3d]");
  await expect(scene).toHaveCount(1);
  await scene.evaluate(element => window.scrollBy(0, element.getBoundingClientRect().top - 64));
  return { scene, errors };
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({
    path: `${captureDirectory}/${testInfo.project.name}-${name}.png`,
    animations: "disabled",
    style: "nextjs-portal { display: none; }",
  });
}

for (const module of ["pool", "webgl-engine"] as const) {
  test(`explicit retry recovers after the ${module} chunk fully rejects`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const requests: string[] = [];
    let blocked = true;
    let finishInitialRequest!: () => void;
    const initialRequest = new Promise<void>(resolve => { finishInitialRequest = resolve; });
    await page.route(new RegExp(`scene-3d-webgl_${module}_ts_[^/?]*\\.js(?:\\?.*)?$`), async route => {
      requests.push(blocked ? "aborted" : "continued");
      if (requests.length === 1) await initialRequest;
      if (blocked) await route.abort("failed");
      else await route.continue();
    });
    const theme = testInfo.project.name === "mobile-380" ? "dark" : "light";
    const { scene, errors } = await openFixture(page, theme, true);
    const retry = scene.getByRole("button", { name: "Aktifkan 3D WebGL", exact: true });
    try {
      await expect(scene).toHaveAttribute("data-scene3d-load-state", "loading");
      await expect(retry).toBeDisabled();
      await expect(retry).toHaveAttribute("aria-busy", "true");
      await expect(sceneStage(scene).locator("svg")).toBeVisible();
      await capture(page, testInfo, `${module}-loading`);
    } finally {
      finishInitialRequest();
    }
    // Wait for the component's final catch after the loader's automatic retry.
    await expect(scene).toHaveAttribute("data-scene3d-load-state", "failed", { timeout: 15_000 });
    expect(requests.filter(request => request === "aborted").length).toBeGreaterThanOrEqual(2);
    await expect(scene).toHaveAttribute("data-scene3d-render-mode", "svg");
    await expect(sceneStage(scene).locator("svg")).toBeVisible();
    await expect(scene.locator(sceneCanvas)).toHaveCount(0);
    await expect(retry).toBeInViewport();
    await capture(page, testInfo, `${module}-failed`);

    blocked = false;
    const before = requests.length;
    // Network recovery alone must not pass through a pending automatic retry.
    await page.waitForTimeout(700);
    expect(requests).toHaveLength(before);
    const scroll = await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }));
    await retry.click();
    await expect(scene).toHaveAttribute("data-scene3d-render-mode", "webgl", { timeout: 15_000 });
    await expect(scene).toHaveAttribute("data-scene3d-load-state", "ready");
    expect(requests.length).toBeGreaterThan(before);
    expect(requests).toContain("continued");
    await expect(scene.locator(sceneCanvas)).toHaveCount(1);
    await expect(sceneStage(scene).locator("svg")).toBeHidden();
    expect(await page.evaluate(() => ({ x: window.scrollX, y: window.scrollY }))).toEqual(scroll);
    await capture(page, testInfo, `${module}-recovered`);
    expect(errors).toEqual([]);
  });
}

test("a second rejected import offers an explicit page reload", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  let blocked = true;
  await page.route(/scene-3d-webgl_pool_ts_[^/?]*\.js(?:\?.*)?$/, async route => {
    if (blocked) await route.abort("failed");
    else await route.continue();
  });
  const theme = testInfo.project.name === "mobile-380" ? "dark" : "light";
  const { scene, errors } = await openFixture(page, theme, true);
  await expect(scene).toHaveAttribute("data-scene3d-load-state", "failed", { timeout: 15_000 });
  await scene.getByRole("button", { name: "Aktifkan 3D WebGL", exact: true }).click();
  await expect(scene).toHaveAttribute("data-scene3d-load-state", "reload", { timeout: 15_000 });
  const reload = scene.getByRole("button", { name: "Muat ulang halaman", exact: true });
  await expect(reload).toBeVisible();
  await expect(reload).toContainText("Muat ulang halaman");
  await expect(sceneStage(scene).locator("svg")).toBeVisible();
  await expect(scene.locator(sceneCanvas)).toHaveCount(0);
  await capture(page, testInfo, "reload-offered");

  // Focusing and using the working SVG must not cause an implicit reload.
  const navigations: string[] = [];
  page.on("framenavigated", frame => { if (frame === page.mainFrame()) navigations.push(frame.url()); });
  await scene.getByRole("button", { name: "Perbesar visual 3D", exact: true }).click();
  await expect(scene).toHaveAttribute("data-scene3d-load-state", "reload");
  expect(navigations).toHaveLength(0);
  blocked = false;
  await Promise.all([page.waitForEvent("domcontentloaded"), reload.click()]);
  expect(navigations).toHaveLength(1);
  await loadVisualFonts(page);
  await scene.evaluate(element => window.scrollBy(0, element.getBoundingClientRect().top - 64));
  await expect(scene).toHaveAttribute("data-scene3d-render-mode", "webgl", { timeout: 15_000 });
  await expect(scene.locator(sceneCanvas)).toHaveCount(1);
  await capture(page, testInfo, "reload-recovered");
  expect(errors).toEqual([]);
});

for (const theme of ["light", "dark"] as const) {
  test(`toolbar hit areas and shared tooltips stay usable in ${theme}`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const { scene, errors } = await openFixture(page, theme);
    await expect(scene).toHaveAttribute("data-scene3d-render-mode", "webgl", { timeout: 15_000 });
    const controls = scene.locator('button[data-size="icon-lg"]');
    expect(await controls.count()).toBeGreaterThanOrEqual(4);
    const bounds = await controls.evaluateAll(buttons => buttons.map(button => {
      const box = button.getBoundingClientRect();
      return { width: box.width, height: box.height, label: button.getAttribute("aria-label"), title: button.getAttribute("title") };
    }));
    for (const bound of bounds) {
      expect(bound.width).toBeGreaterThanOrEqual(36);
      expect(bound.height).toBeGreaterThanOrEqual(36);
      expect(bound.label).toBeTruthy();
      expect(bound.title).toBeNull();
    }
    await capture(page, testInfo, `toolbar-${theme}-default`);
    const reset = scene.getByRole("button", { name: "Atur ulang sudut pandang 3D", exact: true });
    const zoomOut = scene.getByRole("button", { name: "Perkecil visual 3D", exact: true });
    await zoomOut.focus();
    await expect(page.getByRole("tooltip")).toContainText("Perkecil");
    await page.keyboard.press("Tab");
    await expect(reset).toBeFocused();
    expect(await reset.evaluate(button => button.matches(":focus-visible"))).toBe(true);
    expect(await reset.evaluate(button => Number.parseFloat(getComputedStyle(button).outlineWidth))).toBeGreaterThanOrEqual(2);
    await expect(page.getByRole("tooltip")).toContainText("Atur ulang");
    await capture(page, testInfo, `toolbar-${theme}-tooltip`);
    await reset.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    const readouts = scene.getByRole("button", { name: "Tampilkan pembacaan", exact: true });
    await readouts.click();
    await expect(scene.getByRole("button", { name: "Sembunyikan pembacaan", exact: true })).toHaveAttribute("aria-pressed", "true");
    await capture(page, testInfo, `toolbar-${theme}-readouts`);
    expect(errors).toEqual([]);
  });
}
