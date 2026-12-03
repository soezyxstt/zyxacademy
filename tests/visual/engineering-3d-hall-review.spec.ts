import { expect, test, type Locator, type Response } from "@playwright/test";
import { hallQuiz } from "../fixtures/engineering-3d-hall-review";

const journeyUrl = "/visual-fixtures/engineering-3d-hall-review";
const answerKeyField = /\bcorrectIndex\b(?:\\?["'])?\s*:/;

test.use({
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  },
});

test("Hall quiz takes an answer, waits for release, then opens the signed-field investigation", async ({ page, baseURL }, testInfo) => {
  test.setTimeout(75000);
  const mobile = testInfo.project.name === "mobile-380";
  const theme = mobile ? "dark" : "light";
  const failures: string[] = [];
  const fixtureOrigin = new URL(journeyUrl, baseURL).origin;
  const quizPayloadTypes = new Set(["document", "fetch", "xhr"]);
  const bodylessStatuses = new Set([204, 205, 301, 302, 303, 304, 307, 308]);
  const preReleasePayloads: { url: string; type: string; content: Promise<PromiseSettledResult<string>> }[] = [];
  const trackPreRelease = (response: Response) => {
    const url = new URL(response.url());
    const type = response.request().resourceType();
    const carriesQuizContent = type === "script" || (url.pathname === journeyUrl && quizPayloadTypes.has(type));
    if (url.origin !== fixtureOrigin || !carriesQuizContent || bodylessStatuses.has(response.status())) return;
    const content = response.text().then<PromiseSettledResult<string>, PromiseSettledResult<string>>(
      value => ({ status: "fulfilled", value }),
      reason => ({ status: "rejected", reason }),
    );
    preReleasePayloads.push({ url: url.pathname, type, content });
  };
  page.on("pageerror", error => failures.push(error.message));
  page.on("response", trackPreRelease);
  await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
  await page.addInitScript(value => {
    localStorage.setItem("theme", value);
    const getContext = HTMLCanvasElement.prototype.getContext;
    document.documentElement?.setAttribute("data-hall-webgl-requests", "0");
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, options?: unknown) {
      if (kind === "webgl2") {
        const root = document.documentElement;
        root.setAttribute("data-hall-webgl-requests", String(Number(root.getAttribute("data-hall-webgl-requests")) + 1));
      }
      return Reflect.apply(getContext, this, [kind, options]);
    } as typeof getContext;
  }, theme);
  const capture = (name: string) => page.screenshot({
    path: testInfo.outputPath(name + ".png"), fullPage: true, style: "nextjs-portal { display: none; }",
  });
  const activate = (element: Locator) => mobile ? element.tap() : element.press("Enter");
  const inspect = page.getByRole("button", { name: "Inspect the field" });
  const figure = page.locator("[data-assessment-scene-3d='hall-probe']");
  const setup = page.getByRole("region", { name: "Setup for the question" });
  const verifyHidden = async () => {
    await expect(inspect).toHaveCount(0);
    await expect(page.getByText("Track the sign", { exact: true })).toHaveCount(0);
    await expect(figure).toHaveCount(0);
    await expect(page.getByText(/Hall reading/)).toHaveCount(0);
  };

  // An open release schedule still requires this browser to submit an answer.
  await page.goto(journeyUrl);
  await expect(page.getByRole("button", { name: "Submit answer" })).toBeDisabled();
  await verifyHidden();
  const response = await page.goto(journeyUrl + "?discussion=pending");
  expect(response?.ok()).toBe(true);
  await expect(page.getByRole("heading", { name: hallQuiz.title })).toBeVisible();
  await expect(page.getByText(hallQuiz.prompt)).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit answer" })).toBeDisabled();
  await verifyHidden();
  await expect(setup.getByRole("img", { name: "Final wire and probe setup" })).toBeVisible();
  await expect(setup.locator('svg polyline[stroke-width="2.7"]')).toHaveCount(1);
  await expect(setup.locator('svg polyline[stroke-width="3.15"]')).toHaveCount(0);
  await expect(setup.locator("canvas")).toHaveCount(0);
  await capture("01-hall-question");

  await activate(setup.getByRole("button", { name: "Enable WebGL" }));
  await expect(setup.locator("canvas")).toBeVisible();
  const solveStage = setup.getByRole("img", { name: "Final wire and probe setup" });
  const marker = solveStage.locator("span[style*='left:']").filter({ has: page.locator("annotation").filter({ hasText: /hat n/ }) });
  const originalMarker = await marker.getAttribute("style");
  if (mobile) await activate(setup.getByRole("button", { name: "Orbit right" }));
  else await solveStage.press("ArrowRight");
  await expect(marker).not.toHaveAttribute("style", originalMarker ?? "");
  await verifyHidden();
  await capture("01b-hall-orbit-before-answer");

  const wrong = page.getByRole("radio", { name: "+20 µT" });
  if (mobile) await wrong.tap();
  else await wrong.press("Space");
  await expect(wrong).toBeChecked();
  await activate(page.getByRole("button", { name: "Submit answer" }));
  await expect(page.getByRole("heading", { name: "Answer submitted" })).toBeVisible();
  await expect(page.getByText("Review opens when the quiz discussion is released.")).toBeVisible();
  await verifyHidden();
  await capture("02-hall-pending");

  page.off("response", trackPreRelease);
  expect(preReleasePayloads.filter(payload => payload.type === "document" && payload.url === journeyUrl).length).toBeGreaterThanOrEqual(2);
  await Promise.all(preReleasePayloads.map(async ({ url, type, content }) => {
    const result = await content;
    const source = `${type} payload from ${url}`;
    if (result.status === "rejected") throw new Error(`Could not inspect ${source}`, { cause: result.reason });
    expect(result.value, source).not.toMatch(answerKeyField);
    expect(result.value, source).not.toContain("hall-sign-reason");
    expect(result.value, source).not.toContain("A reading of +20 µT accounts");
  }));

  // The fixture route simulates the discussion becoming available for this same recorded answer.
  const releasedResponse = await page.goto(journeyUrl);
  expect(await releasedResponse?.text()).toMatch(answerKeyField);
  await expect(page.getByRole("heading", { name: "Answer review" })).toBeFocused();
  await expect(page.getByText("Incorrect", { exact: true })).toBeVisible();
  await expect(page.getByText("Your answer", { exact: true })).toBeVisible();
  await expect(page.getByText("Correct answer", { exact: true })).toBeVisible();
  await expect(page.getByText("Track the sign", { exact: true })).toBeVisible();
  await activate(page.getByRole("button", { name: "Next step" }));
  await expect(page.getByText("Work out the magnitude", { exact: true })).toBeVisible();
  await activate(page.getByRole("button", { name: "Next step" }));
  await expect(page.getByText("Combine sign and magnitude", { exact: true })).toBeVisible();
  await expect(page.getByText(/A reading of \+20 µT accounts for the probe's move/)).toBeVisible();
  await activate(page.getByRole("button", { name: "Show all" }));
  await expect(inspect).toHaveAttribute("aria-expanded", "false");
  await expect(figure).toHaveCount(0);
  await capture("03-hall-released-review");

  await activate(inspect);
  await expect(inspect).toHaveAttribute("aria-expanded", "true");
  await expect(figure.getByText("Hall reading +40.0 µT", { exact: true })).toBeVisible();
  await expect(figure.locator("canvas")).toHaveCount(0);
  const projectedDirection = async (width: number) => {
    return figure.locator(`svg polyline[stroke-width="${width}"]`).evaluate(element => {
      const [from, to] = element.getAttribute("points")!.split(" ").map(point => point.split(",").map(Number));
      return [to[0] - from[0], to[1] - from[1]];
    });
  };
  const projectedAlignment = async () => {
    const [nx, ny] = await projectedDirection(2.7);
    const [bx, by] = await projectedDirection(3.15);
    return (nx * bx + ny * by) / (Math.hypot(nx, ny) * Math.hypot(bx, by));
  };
  expect(await projectedAlignment()).toBeGreaterThan(0.95);
  const align = figure.getByRole("button", { name: "Align probe with the wire" });
  await activate(align);
  await expect(align).toHaveAttribute("aria-pressed", "true");
  await expect(figure.getByText("Hall reading 0.0 µT", { exact: true })).toBeVisible();
  const [dx, dy] = await projectedDirection(2.7);
  expect(Math.abs(dy)).toBeGreaterThan(3 * Math.abs(dx));
  await activate(align);
  await expect(figure.getByText("Hall reading +40.0 µT", { exact: true })).toBeVisible();
  expect(Number(await page.locator("html").getAttribute("data-hall-webgl-requests"))).toBe(0);
  await activate(figure.getByRole("button", { name: "Enable WebGL" }));
  const canvas = figure.locator("canvas");
  await expect(canvas).toBeVisible();
  const paintedProbeBounds = () => canvas.evaluate(element => {
    const gl = (element as HTMLCanvasElement).getContext("webgl2")!;
    const width = gl.drawingBufferWidth;
    const height = gl.drawingBufferHeight;
    const pixels = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let left = width, right = 0, bottom = height, top = 0, count = 0;
    for (let pixel = 0; pixel < width * height; pixel++) {
      const offset = pixel * 4;
      const [r, g, b, a] = pixels.subarray(offset, offset + 4);
      if (a < 252 || g <= r + 12 || g <= b + 10) continue;
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
      count++;
    }
    return { count, width: right - left, height: top - bottom };
  });
  const tangentPixels = await paintedProbeBounds();
  expect(tangentPixels.count).toBeGreaterThan(20);
  await activate(align);
  await expect(figure.getByText("Hall reading 0.0 µT", { exact: true })).toBeVisible();
  const alignedPixels = await paintedProbeBounds();
  expect(alignedPixels.count).toBeGreaterThan(20);
  expect(alignedPixels.height).toBeGreaterThan(2 * alignedPixels.width);
  expect(alignedPixels.width).toBeLessThan(tangentPixels.width);
  await activate(align);
  await expect(figure.getByText("Hall reading +40.0 µT", { exact: true })).toBeVisible();
  const view = figure.getByRole("img", { name: "Field at the Hall probe" });
  const projectedLabel = view.locator("span[style*='left:']").first();
  const initialPosition = await projectedLabel.getAttribute("style");
  if (mobile) await activate(figure.getByRole("button", { name: "Orbit right" }));
  else await view.press("ArrowRight");
  await expect(projectedLabel).not.toHaveAttribute("style", initialPosition ?? "");
  await capture("04-hall-inspection-webgl");

  await activate(figure.getByRole("button", { name: "Reverse supply" }));
  await expect(figure.getByText("Hall reading −40.0 µT", { exact: true })).toBeVisible();
  const radius = figure.getByRole("slider", { name: "Distance from wire axis" });
  await radius.press("End");
  await radius.press("ArrowLeft");
  await expect(figure.getByText("Hall reading −20.0 µT", { exact: true })).toBeVisible();
  await capture("05-hall-reversed-and-moved");

  await activate(figure.getByRole("button", { name: "Cross-section" }));
  await expect(figure.getByText("Hall reading −20.0 µT", { exact: true })).toBeVisible();
  await expect(figure.getByRole("img", { name: "Cross-section" })).toHaveAttribute("data-scene-view", "2d");
  expect(await projectedAlignment()).toBeLessThan(-0.99);
  const beforeAlign = await projectedDirection(3.15);
  await capture("06-hall-cross-section");
  await activate(align);
  await expect(figure.getByText("Hall reading 0.0 µT", { exact: true })).toBeVisible();
  expect(await projectedDirection(3.15)).toEqual(beforeAlign);
  await expect(figure.locator('svg polyline[stroke-width="2.7"]')).toHaveCount(0);
  await expect(figure.locator("annotation").filter({ hasText: /hat n.*odot/ })).toHaveCount(1);
  await capture("07-hall-axis-along-wire");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()?.width);
  expect(failures).toEqual([]);
});

test("opposite setups change the grade while camera orbit keeps the selected answer", async ({ page }, testInfo) => {
  test.setTimeout(75000);
  const mobile = testInfo.project.name === "mobile-380";
  const activate = (element: Locator) => mobile ? element.tap() : element.press("Enter");
  const setup = page.getByRole("region", { name: "Setup for the question" });
  const prompt = page.locator("#hall-quiz-prompt");
  const solver = setup.getByRole("img", { name: "Final wire and probe setup" });
  const answerForm = page.getByRole("radiogroup");
  const projectedNormal = () => setup.locator('svg polyline[stroke-width="2.7"]').evaluate(element => {
    const [tail, tip] = element.getAttribute("points")!.split(" ").map(point => point.split(",").map(Number));
    const dx = tip[0] - tail[0], dy = tip[1] - tail[1];
    const length = Math.hypot(dx, dy);
    return { x: dx / length, y: dy / length };
  });
  const dot2 = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x * b.x + a.y * b.y;
  const selectAnswer = async (answer: string) => {
    const option = page.getByRole("radio", { name: answer });
    if (mobile) await option.tap();
    else await option.press("Space");
    await expect(option).toBeChecked();
    return option;
  };
  const submit = async () => {
    await activate(page.getByRole("button", { name: "Submit answer" }));
    await expect(page.getByRole("heading", { name: "Answer review" })).toBeFocused();
  };

  await page.goto(journeyUrl);
  await expect(prompt).toHaveText(hallQuiz.prompt);
  const formula = await page.locator("main form annotation").first().textContent();
  const original = await projectedNormal();
  await activate(setup.getByRole("button", { name: "Geometry in words" }));
  await expect(setup.getByText(/positive axis pointing along −z/)).toBeVisible();
  const answer = await selectAnswer("−20 µT");
  if (mobile) await activate(setup.getByRole("button", { name: "Orbit right" }));
  else await solver.press("ArrowRight");
  await expect.poll(projectedNormal).not.toEqual(original);
  await expect(setup.getByText(/positive axis pointing along −z/)).toBeVisible();
  await expect(answer).toBeChecked();
  await submit();
  await expect(page.getByText("Correct", { exact: true })).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: "−20 µT" })).toHaveCount(2);

  await page.getByRole("link", { name: "Try the other setup" }).click();
  await expect(prompt).toHaveText(hallQuiz.prompt);
  await expect(page.locator("main form annotation").first()).toHaveText(formula ?? "");
  for (const option of hallQuiz.options) await expect(answerForm.getByRole("radio", { name: option })).toBeVisible();
  const opposite = await projectedNormal();
  expect(dot2(original, opposite)).toBeLessThan(-0.99);
  await activate(setup.getByRole("button", { name: "Geometry in words" }));
  await expect(setup.getByText(/positive axis pointing along \+z/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("02-opposite-probe-before-answer.png"), fullPage: true, style: "nextjs-portal { display: none; }" });
  await selectAnswer("−20 µT");
  await submit();
  await expect(page.getByText("Incorrect", { exact: true })).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: "+20 µT" })).toHaveCount(1);

  // Start again with the first geometry, then turn the sensor itself before selecting.
  await page.getByRole("link", { name: "Try the other setup" }).click();
  await expect.poll(async () => dot2(await projectedNormal(), original)).toBeGreaterThan(0.99);
  const priorChoice = await selectAnswer("−20 µT");
  await activate(setup.getByRole("button", { name: "Rotate probe 180°" }));
  await expect(priorChoice).not.toBeChecked();
  expect(dot2(await projectedNormal(), original)).toBeLessThan(-0.99);
  await selectAnswer("+20 µT");
  await submit();
  await expect(page.getByText("Correct", { exact: true })).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: "+20 µT" })).toHaveCount(2);
});
