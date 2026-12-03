import { expect, test, type Locator } from "@playwright/test";
import { hallQuiz } from "../fixtures/engineering-3d-hall-review";

const journeyUrl = "/visual-fixtures/engineering-3d-hall-review";

test.use({
  launchOptions: {
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  },
});

test("Hall quiz takes an answer, waits for release, then opens the signed-field investigation", async ({ page }, testInfo) => {
  test.setTimeout(75000);
  const mobile = testInfo.project.name === "mobile-380";
  const theme = mobile ? "dark" : "light";
  const failures: string[] = [];
  const preReleaseBodies: Promise<string>[] = [];
  const trackPreRelease = (response: import("@playwright/test").Response) => {
    if (response.url().includes(journeyUrl) || response.request().resourceType() === "script") {
      preReleaseBodies.push(response.text().catch(() => ""));
    }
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
  const verifyHidden = async () => {
    await expect(inspect).toHaveCount(0);
    await expect(page.getByText("Track the sign", { exact: true })).toHaveCount(0);
    await expect(figure).toHaveCount(0);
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
  await capture("01-hall-question");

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
  for (const body of await Promise.all(preReleaseBodies)) {
    expect(body).not.toContain("hall-sign-reason");
    expect(body).not.toContain("A reading of +20 µT accounts");
  }

  // The fixture route simulates the discussion becoming available for this same recorded answer.
  await page.goto(journeyUrl);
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

test("the correct signed answer receives positive review feedback", async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === "mobile-380";
  await page.goto(journeyUrl);
  const correct = page.getByRole("radio", { name: "−20 µT" });
  if (mobile) await correct.tap();
  else await correct.press("Space");
  await expect(correct).toBeChecked();
  const submit = page.getByRole("button", { name: "Submit answer" });
  if (mobile) await submit.tap();
  else await submit.press("Enter");
  await expect(page.getByRole("heading", { name: "Answer review" })).toBeFocused();
  await expect(page.getByText("Correct", { exact: true })).toBeVisible();
  await expect(page.getByText("Incorrect", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("definition").filter({ hasText: "−20 µT" })).toHaveCount(2);
});
