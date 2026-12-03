import { expect, test } from "@playwright/test";
import type { createAgent } from "@ui-sdk/react/agent";
import { buildFixture } from "./fixtures/interactive-document-build";
import { loadVisualFonts } from "./inline-zyra-fixture";

const origin = "http://zyra-streamed-ui.invalid";
const chartName = "Data grafik (Perpindahan benda)";
let bundle: Awaited<ReturnType<typeof buildFixture>>;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  bundle = await buildFixture("tests/visual/fixtures/zyra-streamed-ui.tsx");
});

for (const theme of ["light", "dark"] as const) {
  test(`Zyra keeps chart controls focused and scene state intact while streaming in ${theme}`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
    await page.route(`${origin}/**`, route => route.fulfill({ contentType: "text/html", body:
      `<!doctype html><html lang="id" class="${theme}"><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div></html>`,
    }));
    await page.goto(origin);
    await page.addStyleTag({ content: bundle.styles });
    await loadVisualFonts(page);
    await page.addScriptTag({ content: bundle.script });
    const disclosure = page.getByRole("button", { name: chartName });
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await page.getByRole("button", { name: "Periksa langkah" }).press("Enter");
    await expect(page.locator(".katex").first()).toBeVisible();

    const agentResult = await page.evaluate(async (name) => {
      const agent = (window as Window & { zyraFixtureAgent?: ReturnType<typeof createAgent> }).zyraFixtureAgent!;
      const entry = agent.snapshot().find(control => !control.offPage && control.label === name);
      if (!entry) return { ok: false, message: JSON.stringify(agent.snapshot()) };
      const result = await agent.act({ steps: [{ ref: entry.ref, action: "setOpen", args: [true] }] });
      return { ok: result.ok, message: result.error?.message };
    }, chartName);
    expect(agentResult.ok, agentResult.message).toBe(true);
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    await disclosure.press("Space");
    await expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await disclosure.press("Enter");
    const table = page.getByRole("table", { name: chartName });
    await expect(table.getByRole("columnheader", { name: "Perpindahan (m)" })).toBeVisible();
    await expect(table.getByRole("row", { name: "0 0" })).toBeVisible();

    await page.evaluate(() => window.dispatchEvent(new Event("finish-answer")));
    await expect(page.getByText(/Benda berpindah 2 meter/)).toBeVisible();
    await expect(disclosure).toBeFocused();
    await expect(disclosure).toHaveAttribute("aria-expanded", "true");
    const axisLabel = page.locator("svg.recharts-surface").getByText("Perpindahan (m)", { exact: true });
    await expect(axisLabel).toBeVisible();
    expect(await axisLabel.evaluate(label => {
      const axis = label.getBoundingClientRect();
      const chart = label.closest("svg")!.getBoundingClientRect();
      return axis.top >= chart.top && axis.bottom <= chart.bottom;
    })).toBe(true);
    await table.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath("zyra-chart.png"), animations: "disabled" });

    const scene = page.locator("[data-assessment-scene-3d]");
    await expect(scene).toHaveAttribute("data-scene-view", "3d");
    const slider = scene.getByRole("slider", { name: "Ketebalan" });
    const initial = await slider.inputValue();
    await slider.press("ArrowRight");
    await expect(slider).not.toHaveValue(initial);
    const updated = await slider.inputValue();
    await scene.getByText("2D", { exact: true }).click();
    await expect(scene).toHaveAttribute("data-scene-view", "2d");
    await expect(slider).toHaveValue(updated);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}
