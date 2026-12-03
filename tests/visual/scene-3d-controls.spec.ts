import { expect, test, type Locator, type Page } from "@playwright/test";
import { PNG } from "pngjs";
import { loadVisualFonts } from "./inline-zyra-fixture";
import { expectSceneHudInStage, mockAnonymousSceneFixture, openSceneReadouts, sceneCanvas, sceneHud, sceneStage } from "./scene-3d-fixture";

const fixture = "/visual-fixtures/learning-ui";
const captureDirectory = "artifacts/visual-quality/phase3-production";
const resetName = "Atur ulang sudut pandang 3D";
const sceneIn = (page: Page, section: string) => page.locator(`${section} [data-assessment-scene-3d]`);

declare global {
  interface Window {
    scene3dAudit: {
      contexts: Set<WebGL2RenderingContext>;
      physicalShader: boolean;
      camera: Record<string, number[]>;
      injectedFailures: number;
    };
  }
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const audit: Window["scene3dAudit"] = { contexts: new Set(), physicalShader: false, camera: {}, injectedFailures: 0 };
    window.scene3dAudit = audit;
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const context = Reflect.apply(getContext, this, args);
      if (this.hasAttribute("data-scene3d-webgl") && context instanceof WebGL2RenderingContext) {
        audit.contexts.add(context);
      }
      return context;
    };
    const shaderSource = WebGL2RenderingContext.prototype.shaderSource;
    WebGL2RenderingContext.prototype.shaderSource = function (shader, source) {
      if (audit.contexts.has(this) && source.includes("RE_IndirectSpecular_Physical")) audit.physicalShader = true;
      shaderSource.call(this, shader, source);
    };
    // Inspect the camera uniforms that reach the GPU, independent of CSS compositing.
    const cameraLocations = new WeakMap<WebGLUniformLocation, string>();
    const getUniformLocation = WebGL2RenderingContext.prototype.getUniformLocation;
    WebGL2RenderingContext.prototype.getUniformLocation = function (program, name) {
      const location = getUniformLocation.call(this, program, name);
      if (location && audit.contexts.has(this) && (name === "projectionMatrix" || name === "viewMatrix")) {
        cameraLocations.set(location, name);
      }
      return location;
    };
    const uniformMatrix4fv = WebGL2RenderingContext.prototype.uniformMatrix4fv;
    WebGL2RenderingContext.prototype.uniformMatrix4fv = function (...args) {
      const [location, , values, offset = 0] = args;
      const name = location && cameraLocations.get(location);
      if (name) audit.camera[name] = Array.from(values).slice(offset, offset + 16);
      Reflect.apply(uniformMatrix4fv, this, args);
    };
  });
});

async function openFixture(page: Page, theme: "light" | "dark", path = fixture) {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme });
  await page.addInitScript(value => localStorage.setItem("theme", value), theme);
  await mockAnonymousSceneFixture(page);
  expect((await page.goto(path))?.ok()).toBe(true);
  expect(new URL(page.url()).pathname).toBe(new URL(path, page.url()).pathname);
  await loadVisualFonts(page);
  return errors;
}

async function expectWebGL(scene: Locator) {
  await expect(scene).toHaveAttribute("data-scene3d-render-mode", "webgl", { timeout: 15_000 });
  await expect(scene.locator(sceneCanvas)).toBeVisible();
}

async function checkKaTeXHitTarget(scene: Locator, reset: Locator) {
  await reset.scrollIntoViewIfNeeded();
  const math = scene.locator("p.math-text .katex").last();
  await expect(math).toBeVisible();
  // Reproduce the collision independently of font metrics and caption wrapping.
  const overlapping = await math.evaluate((glyph: HTMLElement, label) => {
    const button = glyph.closest("[data-assessment-scene-3d]")!.querySelector(`button[aria-label="${label}"]`)!;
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
  }, resetName);
  expect(overlapping).toBe(true);
  await expect.poll(() => reset.evaluate(button => {
    const { x, y, width, height } = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  })).toBe(true);
  await reset.click();
  await expect(math).toHaveCSS("pointer-events", "auto");
  await math.evaluate((glyph: HTMLElement) => {
    glyph.style.removeProperty("position");
    glyph.style.removeProperty("left");
    glyph.style.removeProperty("top");
  });
}

async function checkControls(scene: Locator, mode: "webgl" | "svg") {
  const stage = sceneStage(scene);
  const renderer = stage.locator(mode === "webgl" ? sceneCanvas : "svg");
  const frame = () => mode === "webgl"
    ? scene.page().evaluate(() => JSON.stringify(window.scene3dAudit.camera))
    : renderer.innerHTML();
  await expect(renderer).toBeVisible();
  const reset = scene.getByRole("button", { name: resetName });
  const zoomIn = scene.getByRole("button", { name: "Perbesar visual 3D" });
  const zoomOut = scene.getByRole("button", { name: "Perkecil visual 3D" });
  const initial = await frame();
  await zoomIn.click();
  await expect.poll(frame).not.toBe(initial);
  await zoomOut.click();
  await expect.poll(frame).toBe(initial);

  await stage.press("ArrowRight");
  await expect.poll(frame).not.toBe(initial);
  const orbited = await frame();
  const count = scene.getByRole("slider", { name: "Jumlah potongan" });
  const initialCount = await count.inputValue();
  await scene.getByText("2D", { exact: true }).click();
  await expect(scene.locator("[data-scene-profile]")).toBeVisible();
  await count.press("ArrowRight");
  await expect(count).not.toHaveValue(initialCount);
  await scene.getByText("3D", { exact: true }).click();
  await expect(scene).toHaveAttribute("data-scene3d-render-mode", mode);
  await expect(count).not.toHaveValue(initialCount);
  await count.press("ArrowLeft");
  await expect(count).toHaveValue(initialCount);
  await expect.poll(frame).toBe(orbited);

  await checkKaTeXHitTarget(scene, reset);
  await expect.poll(frame).toBe(initial);
  await stage.press("ArrowLeft");
  await expect.poll(frame).not.toBe(initial);
  await reset.press("Enter");
  await expect.poll(frame).toBe(initial);
}

for (const [placement, section] of [["stacked Diktat", "#diktat-web"], ["disk teaching", "#disk-reader"]] as const) {
  test(`3D controls stay clickable with overlapping KaTeX in ${placement} in both renderers`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const errors = await openFixture(page, testInfo.project.name === "mobile-380" ? "dark" : "light");
    const scene = sceneIn(page, section);
    await sceneStage(scene).scrollIntoViewIfNeeded();
    await sceneStage(scene).focus();
    await expectWebGL(scene);
    await checkControls(scene, "webgl");
    await scene.getByRole("button", { name: "Gunakan SVG", exact: true }).click();
    await expect(scene).toHaveAttribute("data-scene3d-render-mode", "svg");
    await checkControls(scene, "svg");
    await scene.getByRole("button", { name: "Aktifkan 3D WebGL" }).click();
    await expectWebGL(scene);
    expect(errors).toEqual([]);
  });
}

test("article HUD starts closed and WebGL2 PBR is shared and recovers after context loss", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const mobile = testInfo.project.name === "mobile-380";
  const errors = await openFixture(page, mobile ? "dark" : "light");
  const article = sceneIn(page, "#article");
  const stage = sceneStage(article);
  const hud = article.locator(sceneHud);
  await stage.scrollIntoViewIfNeeded();
  await stage.focus();
  await expectWebGL(article);
  await stage.evaluate(element => element.blur());
  expect(await page.evaluate(() => window.scene3dAudit.physicalShader)).toBe(true);
  const { data } = PNG.sync.read(await stage.locator(sceneCanvas).screenshot());
  expect(data.some((red, i) => i % 4 === 0
    && Math.max(red, data[i + 1], data[i + 2]) - Math.min(red, data[i + 1], data[i + 2]) >= 20),
  "the PBR model uses the theme's colors").toBe(true);
  await expect(hud).toBeHidden();
  const prefix = mobile ? "mobile-380-dark" : "article-1536-light";
  const capture = async (state: string) => {
    await article.evaluate(element => window.scrollBy(0, element.getBoundingClientRect().top - 64));
    await page.screenshot({
      path: `${captureDirectory}/${prefix}-${state}.png`,
      animations: "disabled",
      style: "nextjs-portal { display: none; }",
    });
  };
  await capture("default");
  await openSceneReadouts(article);
  await expectSceneHudInStage(article);
  const readings = hud.locator("dd");
  await expect(readings.first()).toBeVisible();
  const before = await readings.allTextContents();
  await article.getByText("Kanan", { exact: true }).click();
  await expect.poll(() => readings.allTextContents()).not.toEqual(before);
  await article.getByText("Tengah", { exact: true }).click();
  await expect.poll(() => readings.allTextContents()).toEqual(before);
  await expectWebGL(article);
  await capture("hud-open");
  await article.getByRole("button", { name: "Sembunyikan pembacaan" }).click();
  await expect(hud).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

  const diktat = sceneIn(page, "#diktat-web");
  const disk = sceneIn(page, "#disk-reader");
  for (const [active, inactive] of [[diktat, disk], [disk, diktat], [diktat, disk]]) {
    await sceneStage(active).scrollIntoViewIfNeeded();
    await sceneStage(active).press("ArrowRight");
    await expectWebGL(active);
    await expect(inactive).toHaveAttribute("data-scene3d-render-mode", "svg");
    await expect(page.locator(sceneCanvas)).toHaveCount(1);
    expect(await page.evaluate(() => window.scene3dAudit.contexts.size)).toBe(1);
  }

  await page.evaluate(() => window.__ZYX_SCENE3D_SIMULATE_CONTEXT_LOSS__!(true));
  await expect(diktat).toHaveAttribute("data-scene3d-render-mode", "svg");
  const fallback = sceneStage(diktat).locator("svg");
  await expect(fallback).toBeVisible();
  const beforeLossZoom = await fallback.innerHTML();
  await diktat.getByRole("button", { name: "Perbesar visual 3D" }).click();
  await expect.poll(() => fallback.innerHTML()).not.toBe(beforeLossZoom);
  await diktat.getByRole("button", { name: resetName }).click();
  await expect(fallback).toBeVisible();
  await page.evaluate(() => window.__ZYX_SCENE3D_SIMULATE_CONTEXT_LOSS__!(false));
  await expectWebGL(diktat);
  await expect(fallback).toBeHidden();
  expect(await page.evaluate(() => window.scene3dAudit.contexts.size)).toBe(1);
  expect(errors).toEqual([]);
});

test("an interacted viewer releases WebGL when scrolled past a second visible viewer", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const errors = await openFixture(page, testInfo.project.name === "mobile-380" ? "dark" : "light");
  const first = sceneIn(page, "#diktat-web");
  const second = sceneIn(page, "#disk-reader");
  await first.evaluate(element => {
    window.scrollBy(0, element.getBoundingClientRect().bottom - 100);
  });
  await expect(first).toBeInViewport();
  await expect(second).toBeInViewport();
  await sceneStage(second).evaluate(element => element.focus({ preventScroll: true }));
  await expectWebGL(second);

  const firstStage = sceneStage(first);
  await firstStage.evaluate(element => element.focus({ preventScroll: true }));
  await firstStage.press("ArrowRight");
  await expectWebGL(first);
  await expect(second).toHaveAttribute("data-scene3d-render-mode", "svg");
  await expect(second).toBeInViewport();

  await first.evaluate(element => window.scrollBy(0, element.getBoundingClientRect().bottom + 16));
  await expect(first).not.toBeInViewport();
  await expect(second).toBeInViewport();
  await expectWebGL(second);
  await expect(first).toHaveAttribute("data-scene3d-render-mode", "svg");
  await firstStage.evaluate(element => element.focus({ preventScroll: true }));
  await page.keyboard.press("Shift");
  await expect(first).not.toBeInViewport();
  await expect(first).toHaveAttribute("data-scene3d-render-mode", "svg");
  await expectWebGL(second);
  await expect(page.locator(sceneCanvas)).toHaveCount(1);
  expect(await page.evaluate(() => window.scene3dAudit.contexts.size)).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: `${captureDirectory}/${testInfo.project.name}-scroll-handoff.png` });
  expect(errors).toEqual([]);
});

for (const failure of ["initial allocation", "shader link", "buffer allocation"] as const) {
  test(`keeps SVG visible after ${failure} fails and recovers on explicit retry`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.addInitScript(failure => {
      if (failure === "initial allocation") {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
          const audit = window.scene3dAudit;
          if (this.hasAttribute("data-scene3d-webgl") && args[0] === "webgl2" && audit.injectedFailures === 0) {
            audit.injectedFailures++;
            return null;
          }
          return Reflect.apply(getContext, this, args);
        };
      } else if (failure === "shader link") {
        // Inject the failure on the scene framebuffer, after offscreen environment generation.
        const getProgramParameter = WebGL2RenderingContext.prototype.getProgramParameter;
        WebGL2RenderingContext.prototype.getProgramParameter = function (program, parameter) {
          const result = getProgramParameter.call(this, program, parameter);
          const audit = window.scene3dAudit;
          if (parameter === this.LINK_STATUS && result === true && audit.contexts.has(this) && audit.injectedFailures === 0
            && this.getParameter(this.DRAW_FRAMEBUFFER_BINDING) === null) {
            audit.injectedFailures++;
            return false;
          }
          return result;
        };
      } else {
        const sawOffscreen = new WeakSet<WebGL2RenderingContext>();
        const bindFramebuffer = WebGL2RenderingContext.prototype.bindFramebuffer;
        WebGL2RenderingContext.prototype.bindFramebuffer = function (target, framebuffer) {
          if (window.scene3dAudit.contexts.has(this) && framebuffer !== null) sawOffscreen.add(this);
          bindFramebuffer.call(this, target, framebuffer);
        };
        const createBuffer = WebGL2RenderingContext.prototype.createBuffer;
        WebGL2RenderingContext.prototype.createBuffer = function () {
          const audit = window.scene3dAudit;
          if (audit.contexts.has(this) && sawOffscreen.has(this) && audit.injectedFailures === 0
            && this.getParameter(this.DRAW_FRAMEBUFFER_BINDING) === null && !this.isContextLost()) {
            audit.injectedFailures++;
            // Simulate allocation failure despite the DOM type's non-null return.
            return null as unknown as WebGLBuffer;
          }
          return createBuffer.call(this);
        };
      }
    }, failure);
    const theme = testInfo.project.name === "mobile-380" ? "dark" : "light";
    const errors = await openFixture(page, theme, "/visual-fixtures/zyra-learning?assessment=quiz");
    const scene = page.locator("[data-assessment-scene-3d]");
    const stage = sceneStage(scene);
    await stage.scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(() => window.scene3dAudit.injectedFailures)).toBe(1);
    const contextStatus = () => page.evaluate(() => [...window.scene3dAudit.contexts].map(context => context.isContextLost()));
    expect(await contextStatus()).toEqual(failure === "initial allocation" ? [] : [false]);
    await expect(scene).toHaveAttribute("data-scene3d-render-mode", "svg");
    await expect(stage.locator("svg")).toBeVisible();
    await expect(page.locator(sceneCanvas)).toHaveCount(0);
    const captureName = failure === "buffer allocation" ? "buffer" : "shader";
    if (failure !== "initial allocation") {
      await scene.evaluate(element => window.scrollBy(0, element.getBoundingClientRect().top - 64));
      await page.screenshot({ path: `${captureDirectory}/${testInfo.project.name}-${captureName}-fallback.png` });
    }

    await scene.getByRole("button", { name: "Aktifkan 3D WebGL" }).click();
    await expectWebGL(scene);
    await expect(stage.locator("svg")).toBeHidden();
    expect(await contextStatus()).toEqual([false]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    if (failure !== "initial allocation") {
      await page.screenshot({ path: `${captureDirectory}/${testInfo.project.name}-${captureName}-retry.png` });
    }
    expect(errors).toEqual([]);
  });
}

test("3D labels toggle without replacing the WebGL canvas", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const errors = await openFixture(page, testInfo.project.name === "mobile-380" ? "dark" : "light", "/visual-fixtures/engineering-3d");
  await page.addStyleTag({ content: "#main-content > section:not(#fixture-laminar-pipe) { display: none; }" });
  const scene = sceneIn(page, "#fixture-laminar-pipe");
  const stage = sceneStage(scene);
  await stage.scrollIntoViewIfNeeded();
  await stage.focus();
  await expectWebGL(scene);
  const label = stage.locator(".katex");
  await expect(label).toBeVisible();
  await scene.getByRole("button", { name: "Sembunyikan label 3D" }).click();
  await expect(label).toBeHidden();
  await expectWebGL(scene);
  await scene.getByRole("button", { name: "Tampilkan label 3D" }).click();
  await expect(label).toBeVisible();
  await expectWebGL(scene);
  expect(errors).toEqual([]);
});

test.describe("server HTML without client JavaScript", () => {
  test.use({ javaScriptEnabled: false });

  test("renders interactive and static print SVG without WebGL or an open HUD", async ({ page }) => {
    expect((await page.goto("/visual-fixtures/zyra-learning?assessment=quiz"))?.ok()).toBe(true);
    const scene = page.locator("[data-assessment-scene-3d]");
    await expect(scene).toHaveAttribute("data-scene3d-render-mode", "svg");
    await expect(sceneStage(scene).locator("svg")).toBeVisible();
    await expect(scene.locator(sceneHud)).toHaveCount(0);
    await expect(page.locator(sceneCanvas)).toHaveCount(0);

    expect((await page.goto(fixture))?.ok()).toBe(true);
    await expect(page.locator(sceneCanvas)).toHaveCount(0);
    const print = page.locator('[data-diktat-visual="revolution-volume"]');
    await expect(print.locator("svg").first()).toBeVisible();
    await expect(print).toContainText("Hitung luas penampang");
    await expect(print.locator("canvas,button,input")).toHaveCount(0);
  });
});
