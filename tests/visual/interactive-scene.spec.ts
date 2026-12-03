import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { buildFixture } from "./fixtures/interactive-scene-build";
import { embed, machine, spacedScene } from "./fixtures/interactive-scene-data";
import { exerciseProductV4GraphSmoke, inspectProductV4WebDocument, waitForProductV4Visuals } from "@/lib/compute/product-v4-browser-interactions";
import { interactiveSceneSchema, initialSceneState } from "@/lib/materials/interactive-scene";
import { renderDiktatSceneSvg } from "@/lib/materials/diktat-scene-svg";
import { renderKatexToString } from "@/lib/math/katex-render";

let fixture: Awaited<ReturnType<typeof buildFixture>>;
test.beforeAll(async () => { fixture = await buildFixture(); });

async function capture(page: Page, testInfo: TestInfo, locator: Locator, name: string) {
  await locator.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  const path = testInfo.outputPath(`${name}.png`);
  await locator.screenshot({ path, animations: "disabled" });
  await testInfo.attach(name, { path, contentType: "image/png" });
}
async function expectReadableLabels(scene: Locator) {
  const plain = scene.locator("svg text").first();
  const math = scene.locator("svg foreignObject div").first();
  const plainSize = () => plain.evaluate(element => {
    const text = element as SVGTextElement;
    const ctm = text.getScreenCTM()!;
    return parseFloat(getComputedStyle(text).fontSize) * Math.hypot(ctm.a, ctm.b);
  });
  const mathSize = () => math.evaluate(element => {
    const transform = new DOMMatrix(getComputedStyle(element).transform);
    const svg = element.closest("foreignObject") as SVGForeignObjectElement;
    const ctm = svg.getScreenCTM()!;
    return parseFloat(getComputedStyle(element).fontSize) * transform.a * Math.hypot(ctm.a, ctm.b);
  });
  for (const size of [plainSize, mathSize]) {
    await expect.poll(size).toBeGreaterThanOrEqual(12);
    await expect.poll(size).toBeLessThanOrEqual(14);
  }
  const lastLabel = await scene.locator("svg text").last().boundingBox();
  const mathLabel = await math.boundingBox();
  expect(lastLabel!.x + lastLabel!.width).toBeLessThanOrEqual(mathLabel!.x);
}
async function boot(page: Page, locale: "id" | "en" = "id", smoke = false) {
  const failures: string[] = [];
  page.on("pageerror", error => failures.push(`page: ${error.message}`));
  page.on("console", message => { if (message.type() === "error") failures.push(`console: ${message.text()}`); });
  page.on("response", response => { if (response.status() >= 400) failures.push(`http ${response.status()}: ${response.url()}`); });
  await page.clock.install({ time: new Date("2026-06-01T00:00:00Z") });
  const url = smoke ? "http://fixture.invalid/smoke" : "http://fixture.invalid/";
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.url() === url && request.method() === "GET") {
      await route.fulfill({ contentType: "text/html", body: `<!doctype html><html lang="${locale}"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div></body></html>` });
    } else if (request.url() === "http://fixture.invalid/api/materials/formative-check/reveal" && request.method() === "POST") {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ answer: `A.\n\n${embed(machine("formative_answer", "Diagram jawaban formatif"))}`, explanation: `Perhatikan bentuknya.\n\n${embed(machine("formative_review", "Diagram pembahasan formatif"))}` }) });
    } else {
      failures.push(`unexpected request: ${request.method()} ${request.url()}`);
      await route.abort();
    }
  });
  await page.goto(url);
  await page.addStyleTag({ content: fixture.styles });
  await page.addScriptTag({ content: fixture.script });
  expect(failures, "Fixture boot errors").toEqual([]);
  let rejectBoot: (error: Error) => void = () => {};
  const bootError = new Promise<never>((_, reject) => { rejectBoot = reject; });
  page.on("pageerror", rejectBoot);
  try {
    const marker = smoke ? "figure#spaced_scene" : '[data-fixture="invalid"]';
    await Promise.race([page.locator(marker).waitFor({ state: "attached", timeout: 10_000 }), bootError]);
    expect(failures, "Fixture boot errors").toEqual([]);
  } finally {
    page.off("pageerror", rejectBoot);
  }
  return failures;
}

test("compact scenes put a visible selector above the diagram and adjacent equations in scrollable rows", async ({ page }, info) => {
  const failures = await boot(page);
  const article = page.locator('[data-fixture="compact-scene"]');
  await article.scrollIntoViewIfNeeded();
  const scene = article.getByRole("figure", { name: "Jalur keputusan" });
  const select = scene.getByRole("combobox", { name: "Spesi" });
  const description = scene.locator("p").getByText("Pilih spesi untuk mengikuti aturan pertama yang berlaku.");
  const diagram = scene.locator("svg[viewBox='0 0 360 172']");
  await expect(description).toBeVisible();
  await expect(select).toHaveCSS("border-top-style", "solid");
  expect((await select.boundingBox())!.y).toBeLessThan((await diagram.boundingBox())!.y);
  expect((await diagram.boundingBox())!.width).toBeLessThanOrEqual(480);
  expect((await select.boundingBox())!.width).toBeLessThan((await diagram.boundingBox())!.width);
  const formulas = article.locator('[data-content-kind="formula-group"] [data-content-kind="formula"][data-math-scroll]');
  await expect(formulas).toHaveCount(2);
  await formulas.first().focus();
  await expect(formulas.first()).toBeFocused();
  await expect(formulas.first().locator("annotation")).not.toContainText("begin{aligned}");
  await capture(page, info, article, "compact-scene-light");

  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await select.focus();
  await select.press("Enter");
  const option = page.getByRole("option", { name: "Ion monoatomik dengan muatan positif" });
  await expect(option).toBeVisible();
  await capture(page, info, page.getByRole("listbox"), "compact-scene-dark-options");
  await option.click();
  await expect(scene).toContainText("Biloks: 2");
  await capture(page, info, article, "compact-scene-dark-changed");
  expect(failures).toEqual([]);
});

test("article, structured reference and quiz keep scene controls independent", async ({ page }, info) => {
  test.setTimeout(120_000);
  const failures = await boot(page);
  const article = page.locator('[data-fixture="article"]');
  const articleScene = article.getByRole("figure", { name: "Diagram artikel", exact: true });
  await expect(articleScene.locator("svg rect")).toHaveCount(1);
  await expect(articleScene.locator("svg .katex")).toBeVisible();
  const reset = articleScene.getByRole("button", { name: "Atur ulang", exact: true });
  const alternative = articleScene.getByRole("button", { name: "Tampilkan alternatif", exact: true });
  await expect(reset).toBeDisabled();
  await expect(alternative).toHaveAttribute("aria-pressed", "false");
  await expect(alternative).toHaveText("");
  const heading = await articleScene.locator("[data-interactive-scene] > div").first()
    .getByText("Diagram artikel", { exact: true }).boundingBox();
  const control = await alternative.boundingBox();
  expect(control!.x).toBeGreaterThanOrEqual(heading!.x + heading!.width);
  expect(control!.y).toBeLessThan(heading!.y + heading!.height);
  await expectReadableLabels(articleScene);
  await expect(page.locator('[data-fixture="singular"] [data-interactive-scene]')).toHaveCount(0);
  await expect(article.locator(".katex").first()).toBeVisible();
  await capture(page, info, article, "article-initial");
  const select = articleScene.getByRole("combobox", { name: "Langkah" });
  for (const [step, count] of [[2, 4], [3, 9], [4, 16]] as const) {
    await select.click();
    await page.getByRole("option", { name: String(step), exact: true }).click();
    await expect(articleScene.locator("svg rect")).toHaveCount(count);
    await expect(articleScene).toContainText(`Persegi: ${count}`);
  }
  await articleScene.getByRole("button", { name: "Ubah cabang" }).press("Enter");
  await expect(articleScene.getByRole("button", { name: "Cabang", exact: true })).toHaveAttribute("aria-pressed", "true");
  await capture(page, info, article, "article-changed");
  const structured = page.locator('[data-fixture="structured"]');
  await structured.scrollIntoViewIfNeeded();
  await expect(structured.getByRole("figure", { name: "Diagram artikel terstruktur" }).locator("svg rect")).toHaveCount(1);
  await capture(page, info, structured, "structured-reference");
  const quiz = page.locator('[data-fixture="quiz"]');
  const prompt = quiz.getByRole("figure", { name: "Diagram soal", exact: true });
  await prompt.scrollIntoViewIfNeeded();
  await expect(prompt.locator("svg rect")).toHaveCount(1);
  const answer = quiz.locator("[data-question-option]").first().getByRole("radio");
  const option = quiz.getByRole("figure", { name: "Diagram pilihan", exact: true });
  await option.scrollIntoViewIfNeeded();
  await expectReadableLabels(option);
  await expect(answer).toHaveAttribute("aria-checked", "false");
  await capture(page, info, quiz, "quiz-unselected");
  await option.getByRole("combobox", { name: "Langkah" }).click();
  await page.getByRole("option", { name: "4", exact: true }).click();
  await expect(answer).toHaveAttribute("aria-checked", "false");
  await option.getByRole("combobox", { name: "Langkah" }).click();
  const firstStep = page.getByRole("option", { name: "1", exact: true });
  await firstStep.focus(); await firstStep.press("Enter");
  await expect(option.locator("svg rect")).toHaveCount(1);
  await expect(answer).toHaveAttribute("aria-checked", "false");
  await option.getByRole("button", { name: "Ubah cabang" }).click();
  await expect(answer).toHaveAttribute("aria-checked", "false");
  await answer.click();
  await option.getByRole("button", { name: "Cabang", exact: true }).click();
  await expect(answer).toHaveAttribute("aria-checked", "true");
  await capture(page, info, quiz, "quiz-selected");
  await reset.click();
  await expect(articleScene.locator("svg rect")).toHaveCount(1);
  await expect(reset).toBeDisabled();
  await expect(option.getByRole("button", { name: "Cabang", exact: true })).toHaveAttribute("aria-pressed", "false");
  await alternative.press("Enter");
  const closeAlternative = articleScene.getByRole("button", { name: "Tutup alternatif", exact: true });
  await expect(closeAlternative).toHaveAttribute("aria-pressed", "true");
  await capture(page, info, article, "article-fallback");
  await closeAlternative.press("Enter");
  await expect(articleScene.locator("svg rect")).toHaveCount(1);
  expect(failures).toEqual([]);
});

test("motion, manipulation, singular recovery and formative explanation", async ({ page }, info) => {
  test.setTimeout(120_000);
  const failures = await boot(page);
  const motionSection = page.locator('[data-fixture="explanation"]');
  const scene = motionSection.getByRole("figure", { name: "Batang berputar" });
  await scene.scrollIntoViewIfNeeded();
  const arm = scene.locator("svg line").nth(1);
  await expect(arm).toHaveAttribute("x2", "75");
  await expect(scene.getByRole("button", { name: "Putar" })).toBeEnabled();
  await page.clock.runFor(1000);
  await expect(arm).toHaveAttribute("x2", "75");
  await capture(page, info, motionSection, "motion-paused-initial");
  await scene.getByRole("button", { name: "Putar" }).click();
  await page.clock.runFor(1000);
  await scene.getByRole("button", { name: "Jeda" }).click();
  const x = Number(await arm.getAttribute("x2"));
  const y = Number(await arm.getAttribute("y2"));
  expect(x).toBeLessThan(74);
  expect(Math.hypot(x - 50, y - 40)).toBeCloseTo(25, 3);
  await expect(scene).toContainText(`Koordinat x: ${Number((x - 50).toPrecision(6))}`);
  await page.clock.runFor(1000);
  expect(Number(await arm.getAttribute("x2"))).toBe(x);
  await capture(page, info, motionSection, "motion-paused-changed");
  await scene.getByRole("button", { name: "Putar" }).click();
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect(scene.getByRole("button", { name: "Putar" })).toBeVisible();
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: false }); });
  await scene.getByRole("button", { name: "Atur ulang", exact: true }).click();
  await expect(arm).toHaveAttribute("x2", "75");
  const timeSlider = scene.getByRole("slider", { name: /Waktu/ });
  await timeSlider.focus(); await timeSlider.press("ArrowRight");
  expect(Number(await arm.getAttribute("x2"))).toBeCloseTo(50 + 25 * Math.cos(0.1), 5);
  await capture(page, info, motionSection, "motion-scrubbed");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(scene.getByRole("button", { name: "Putar" })).toBeDisabled();
  await capture(page, info, motionSection, "motion-reduced");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const pointSection = page.locator('[data-fixture="drag"]');
  const point = pointSection.locator('[aria-label="Pindahkan titik"]');
  await point.scrollIntoViewIfNeeded();
  await point.focus();
  await point.press("ArrowRight");
  await expect(point).toBeFocused();
  const focusSize = () => point.evaluate(element => {
    const group = element as SVGGElement;
    const scale = Math.hypot(group.getScreenCTM()!.a, group.getScreenCTM()!.b);
    const style = getComputedStyle(group);
    return { width: parseFloat(style.outlineWidth) * scale, offset: parseFloat(style.outlineOffset) * scale, scale };
  });
  await expect(point).toHaveCSS("outline-style", "solid");
  const focus = await focusSize();
  // Chromium quantizes SVG outlines to whole user units, including a one-unit minimum.
  expect(focus.width).toBeGreaterThan(0);
  expect(Math.abs(focus.width - 2)).toBeLessThanOrEqual(focus.scale);
  expect(focus.offset).toBeGreaterThan(0);
  expect(Math.abs(focus.offset - 4)).toBeLessThanOrEqual(focus.scale);
  await expect(point.locator("circle")).toHaveAttribute("cx", "21");
  await capture(page, info, pointSection, "drag-keyboard-focus");
  const svg = pointSection.getByRole("group", { name: "Titik yang dapat dipindahkan" });
  const box = (await svg.boundingBox())!;
  const dot = (await point.boundingBox())!;
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width * .7, box.y + box.height * .5); await page.mouse.up();
  await expect(point.locator("circle")).toHaveAttribute("cx", "70");
  await pointSection.getByRole("heading", { name: "Manipulasi titik" }).click();
  await expect(point).not.toBeFocused();
  await expect(point).toHaveCSS("outline-style", "none");
  await capture(page, info, pointSection, "drag-pointer");
  await pointSection.getByRole("button", { name: "Atur ulang", exact: true }).click();
  await expect(point.locator("circle")).toHaveAttribute("cx", "20");
  const singular = page.locator('[data-fixture="singular"]');
  await singular.scrollIntoViewIfNeeded();
  const slider = singular.getByRole("slider", { name: /Pembagi/ });
  await slider.focus(); await slider.press("ArrowRight");
  await expect(singular.getByRole("status")).toContainText("tidak dapat ditampilkan");
  await expect(singular.getByRole("status")).toContainText("Nilai tidak terdefinisi pada satu.");
  await capture(page, info, singular, "singular-invalid");
  await slider.press("ArrowRight");
  await expect(singular.locator("svg circle")).toHaveAttribute("cx", "60");
  await capture(page, info, singular, "singular-recovered");
  const invalid = page.locator('[data-fixture="invalid"]');
  await expect(invalid.locator("[data-content-visual-error]")).toHaveCount(2);
  await expect(invalid).toContainText("Teks sebelum visual."); await expect(invalid).toContainText("Teks setelah visual.");
  expect(await page.evaluate(() => (window as unknown as {fixtureExecuted?: boolean}).fixtureExecuted)).toBeUndefined();
  await capture(page, info, invalid, "unsafe-payload");
  const formative = page.locator('[data-fixture="formative"]');
  const formativeScene = formative.getByRole("figure", { name: "Diagram formatif", exact: true });
  await formativeScene.scrollIntoViewIfNeeded();
  const radio = formative.getByRole("radio").first();
  const formativeOption = formative.getByRole("figure", { name: "Diagram pilihan formatif", exact: true });
  await formativeOption.scrollIntoViewIfNeeded();
  await expectReadableLabels(formativeOption);
  await formativeOption.getByRole("button", { name: "Ubah cabang" }).click();
  await expect(radio).toHaveAttribute("aria-checked", "false");
  await formativeScene.getByRole("button", { name: "Ubah cabang" }).click();
  await expect(radio).toHaveAttribute("aria-checked", "false");
  await radio.click();
  await formativeScene.getByRole("button", { name: "Cabang", exact: true }).click();
  await expect(radio).toHaveAttribute("aria-checked", "true");
  await capture(page, info, formative, "formative-selected");
  await formative.getByRole("button", { name: "Buka jawaban dan pembahasan" }).click();
  const revealedAnswer = formative.getByRole("figure", { name: "Diagram jawaban formatif" });
  const revealedExplanation = formative.getByRole("figure", { name: "Diagram pembahasan formatif" });
  await revealedAnswer.scrollIntoViewIfNeeded();
  await expect(revealedAnswer.locator("svg rect")).toHaveCount(1);
  await revealedExplanation.scrollIntoViewIfNeeded();
  await expect(revealedExplanation.locator("svg rect")).toHaveCount(1);
  await capture(page, info, formative, "formative-explanation");
  expect(failures).toEqual([]);
});

for (const locale of ["id", "en"] as const) {
  test(`verifier exercises localized scene controls and restores the initial state (${locale})`, async ({ page }) => {
    page.setDefaultTimeout(5000);
    const failures = await boot(page, locale, true);
    const spec = interactiveSceneSchema.parse(spacedScene);
    await waitForProductV4Visuals(page, [spec]);
    const scene = page.getByRole("figure", { name: spec.label });
    const reset = scene.getByRole("button", { name: locale === "id" ? "Atur ulang" : "Reset", exact: true });
    const alternative = scene.getByRole("button", { name: locale === "id" ? "Tampilkan alternatif" : "Show alternative", exact: true });
    await expect(reset).toBeDisabled();
    await expect(alternative).toHaveAttribute("aria-pressed", "false");
    await expect(scene.getByRole("button", { name: locale === "id" ? "Putar" : "Play", exact: true })).toBeVisible();
    await reset.evaluate(button => {
      button.dataset.testResetClicks = "0";
      button.addEventListener("click", () => { button.dataset.testResetClicks = String(Number(button.dataset.testResetClicks) + 1); });
    });
    const observations = await exerciseProductV4GraphSmoke(page, spec);
    expect(observations.map(item => item.state)).toEqual(["default", "changed", "reset", "keyboard", "fallback"]);
    await expect(reset).toBeDisabled();
    await expect(reset).toHaveAttribute("data-test-reset-clicks", "3");
    const close = scene.getByRole("button", { name: locale === "id" ? "Tutup alternatif" : "Hide alternative", exact: true });
    await expect(close).toHaveAttribute("aria-pressed", "true");
    await close.press("Enter");
    await expect(scene.getByRole("slider")).toHaveAttribute("aria-valuenow", "0");
    expect(failures).toEqual([]);
  });
}

test("wide math stays visible in web and print, and the verifier measures its rendered bounds", async ({ page }, info) => {
  const failures = await boot(page, "en", true);
  const spec = interactiveSceneSchema.parse(spacedScene);
  await waitForProductV4Visuals(page, [spec]);
  await page.evaluate(() => document.fonts.ready);
  const scene = page.getByRole("figure", { name: spec.label });
  const glyph = scene.locator("foreignObject .katex-html .mathnormal").last();
  const math = scene.locator("foreignObject");
  const printSvg = renderDiktatSceneSvg(spec, initialSceneState(spec));
  await page.evaluate(markup => {
    const output = document.createElement("section");
    output.setAttribute("data-test-print", "");
    output.style.maxWidth = "455px";
    output.innerHTML = markup;
    document.querySelector("main")!.append(output);
  }, printSvg);

  for (const visual of [scene, page.locator("[data-test-print]")]) {
    const frame = visual.locator("foreignObject");
    const end = visual.locator("foreignObject .katex-html .mathnormal").last();
    await expect(frame).toHaveCSS("overflow", "visible");
    await expect(end).toHaveText("x");
    const bounds = await frame.boundingBox();
    const letter = await end.boundingBox();
    expect(letter!.x - bounds!.x).toBeGreaterThan(100);
    expect(letter!.x + letter!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
  }
  const inspect = async () => (await page.evaluate(inspectProductV4WebDocument)).issues;
  expect(await inspect()).toEqual([]);
  await capture(page, info, scene, "wide-math");
  await math.evaluate(frame => {
    frame.setAttribute("width", "4");
    (frame as SVGForeignObjectElement).style.overflow = "hidden";
  });
  expect(await inspect()).toContain("INTERACTIVE_SCENE_LABEL_CLIPPED");
  await math.evaluate(frame => { (frame as SVGForeignObjectElement).style.overflow = "visible"; });
  expect(await inspect()).toEqual([]);

  for (const tag of ["path", "polyline", "polygon", "hidden-path"] as const) {
    await glyph.evaluate((letter, kind) => {
      const svg = letter.closest("svg")!;
      svg.querySelector("[data-test-geometry]")?.remove();
      const geometry = document.createElementNS(svg.namespaceURI, kind === "hidden-path" ? "path" : kind);
      const bounds = letter.getBoundingClientRect();
      const center = new DOMPoint((bounds.left + bounds.right) / 2, (bounds.top + bounds.bottom) / 2)
        .matrixTransform(svg.getScreenCTM()!.inverse());
      const { x, y } = center;
      geometry.setAttribute("data-test-geometry", "");
      geometry.setAttribute("stroke", "black");
      geometry.setAttribute("fill", kind === "polygon" ? "yellow" : "none");
      if (kind === "polygon") geometry.setAttribute("points", "2,2 418,2 418,250 2,250");
      else if (kind === "polyline") geometry.setAttribute("points", `${x - 8},${y - 8} ${x + 8},${y + 8}`);
      else geometry.setAttribute("d", `M ${x - 8} ${y - 8} L ${x + 8} ${y + 8}`);
      if (kind === "hidden-path") geometry.setAttribute("visibility", "hidden");
      svg.prepend(geometry);
    }, tag);
    expect(await inspect()).toEqual(tag === "path" || tag === "polyline" ? ["INTERACTIVE_SCENE_LABEL_LINE_OVERLAP"] : []);
  }
  expect(failures).toEqual([]);
});

test("filled path outlines detect a crossing and allow an interior label", async ({ page }) => {
  const failures = await boot(page, "en", true);
  await waitForProductV4Visuals(page, [interactiveSceneSchema.parse(spacedScene)]);
  await page.evaluate(() => document.fonts.ready);
  const svg = page.locator('figure#spaced_scene svg[role="group"]');
  await svg.evaluate(element => {
    const path = document.createElementNS(element.namespaceURI, "path");
    path.setAttribute("d", "M 145 20 H 405 V 230 H 145 Z");
    path.setAttribute("fill", "yellow");
    path.setAttribute("stroke", "black");
    element.prepend(path);
  });
  const inspect = async () => (await page.evaluate(inspectProductV4WebDocument)).issues;
  await test.step("label wholly inside the filled path passes", async () => {
    expect(await inspect()).toEqual([]);
  });
  await test.step("label crosses the same filled path outline", async () => {
    await svg.locator("foreignObject").evaluate(frame => {
      const svg = (frame as SVGForeignObjectElement).ownerSVGElement!;
      const glyph = frame.querySelector(".katex-html .mathnormal")!.getBoundingClientRect();
      const center = new DOMPoint((glyph.left + glyph.right) / 2, glyph.top).matrixTransform(svg.getScreenCTM()!.inverse());
      frame.setAttribute("x", String(Number(frame.getAttribute("x")) + 405 - center.x));
    });
    expect(await inspect()).toEqual(["INTERACTIVE_SCENE_LABEL_LINE_OVERLAP"]);
  });
  expect(failures).toEqual([]);
});

test("verifier detects left-edge KaTeX overhang outside an in-bounds wrapper", async ({ page }) => {
  const failures = await boot(page, "en", true);
  await waitForProductV4Visuals(page, [interactiveSceneSchema.parse(spacedScene)]);
  const frame = page.locator("figure#spaced_scene foreignObject");
  const markup = renderKatexToString(String.raw`\llap{xxxx}y`, { trust: false });
  await frame.evaluate((element, html) => {
    element.firstElementChild!.innerHTML = html;
    element.setAttribute("x", "80");
  }, markup);
  await page.evaluate(() => document.fonts.ready);
  expect((await page.evaluate(inspectProductV4WebDocument)).issues).toEqual([]);
  const bounds = await frame.evaluate(element => {
    element.setAttribute("x", "3");
    const svg = element.closest("svg")!.getBoundingClientRect();
    const wrapper = element.firstElementChild!.getBoundingClientRect();
    const lap = element.querySelector(".katex-html .llap")!;
    const text = document.createRange();
    text.selectNodeContents(lap);
    return { svgLeft: svg.left, wrapperLeft: wrapper.left, glyphLeft: text.getBoundingClientRect().left };
  });
  expect(bounds.wrapperLeft).toBeGreaterThan(bounds.svgLeft);
  expect(bounds.glyphLeft).toBeLessThan(bounds.svgLeft - 1);
  expect((await page.evaluate(inspectProductV4WebDocument)).issues).toEqual(["INTERACTIVE_SCENE_LABEL_CLIPPED"]);
  expect(failures).toEqual([]);
});

for (const { latex, glyph, primitive } of [
  { latex: String.raw`\sqrt{x}`, glyph: "square root", primitive: "path" },
  { latex: String.raw`\overrightarrow{v}`, glyph: "vector arrow", primitive: "path" },
  { latex: String.raw`\cancel{x}`, glyph: "cancellation stroke", primitive: "line" },
]) {
  test(`in-bounds KaTeX ${glyph} passes scene verification`, async ({ page }) => {
    const failures = await boot(page, "en", true);
    await waitForProductV4Visuals(page, [interactiveSceneSchema.parse(spacedScene)]);
    const frame = page.locator("figure#spaced_scene foreignObject");
    await frame.evaluate((element, html) => {
      element.firstElementChild!.innerHTML = html;
      element.setAttribute("x", "360");
    }, renderKatexToString(latex, { trust: false }));
    await page.evaluate(() => document.fonts.ready);
    await expect(frame.locator(`.katex-html svg ${primitive}`).first()).toBeAttached();
    expect((await page.evaluate(inspectProductV4WebDocument)).issues).toEqual([]);
    expect(failures).toEqual([]);
  });
}
