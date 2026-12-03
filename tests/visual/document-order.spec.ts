import { expect, test } from "@playwright/test";
import { waitForVisualReadiness } from "./visual-readiness";

const fixture = "/visual-fixtures/document-order";
const documentIds = ["one", "two", "ten", "midterm", "final"];

for (const role of ["admin", "student"]) {
  test(`${role} Documents follow chapter and exam order`, async ({ page }, info) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    page.on("response", (response) => {
      if (response.status() >= 400) errors.push(`${response.status()} ${new URL(response.url()).pathname}`);
    });
    await page.route("**/api/auth/get-session**", (route) => route.fulfill({ json: null }));

    async function visit(tab: string) {
      const response = await page.goto(`${fixture}?role=${role}&tab=${tab}`);
      expect(response?.status()).toBe(200);
      expect(new URL(page.url()).pathname).toBe(fixture);
      await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    }

    async function capture(name: string) {
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
        await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${colorScheme}\\b`));
        await waitForVisualReadiness(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          await page.evaluate(() => document.documentElement.clientWidth),
        );
        await page.screenshot({ path: info.outputPath(`${name}-${colorScheme}.png`), fullPage: true });
      }
    }

    await visit("all");
    const sections = page.getByRole("button", { name: /Bab \d+|Midterm exam|Final exam/ });
    await expect(sections).toHaveText([/Bab 1.*Real numbers/, /Bab 2.*Functions and limits/, /Bab 10.*Transcendental functions/, /Midterm exam/, /Final exam/]);
    await expect(sections.first()).toHaveAttribute("aria-expanded", "true");
    await capture("all");

    for (const tab of ["materi", "diktat", "bank_soal", "pdf"]) {
      await visit(tab);
      const rows = page.locator(`a[aria-label][href^="${fixture}?document=${tab}-"]`);
      const expected = documentIds.map((id) => `${fixture}?document=${tab}-${id}`);
      await expect(rows).toHaveCount(expected.length);
      expect(await rows.evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual(expected);
      if (tab === "materi") {
        await capture("materials-list");
        const grid = page.getByRole("button", { name: "Grid view" });
        await grid.click();
        await expect(grid).toHaveAttribute("aria-pressed", "true");
        await expect(rows).toHaveCount(expected.length);
        expect(await rows.evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual(expected);
        await capture("materials-grid");
        await page.getByRole("button", { name: "Filter", exact: true }).click();
        await page.getByRole("checkbox", { name: "Bab 10: Transcendental functions" }).click();
        await expect(rows).toHaveCount(2);
        expect(await rows.evaluateAll((links) => links.map((link) => link.getAttribute("href")))).toEqual([
          expected[2], expected[4],
        ]);
        await page.keyboard.press("Escape");
        await capture("materials-chapter-filter");
      }
    }
    expect(errors).toEqual([]);
  });
}
