import { expect, test } from "@playwright/test";
import { buildFixture } from "./fixtures/interactive-document-build";
const origin = "http://zyra-assessment-review.invalid";
let bundle: Awaited<ReturnType<typeof buildFixture>>;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  bundle = await buildFixture("tests/visual/fixtures/zyra-post-assessment-review.tsx");
});
for (const state of ["released","essay","held"]) {
  test(`Zyra post-submit review: ${state}`, async ({page},info) => {
    await page.route(origin + "/**", route => route.fulfill({contentType:"text/html",
      body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>'}));
    await page.goto(origin + "/?state=" + state);
    await page.addStyleTag({content:bundle.styles});
    await page.addScriptTag({content:bundle.script});
    const panel = page.getByRole("region", {name: state === "held" ? "Zyra review" : "Ulasan Zyra"});
    await expect(panel).toBeVisible();
    if (state === "held") {
      await expect(panel.getByText(/release schedule/)).toBeVisible();
      await expect(panel.getByRole("link")).toHaveCount(0);
      await expect(panel.getByRole("button", { name: /Chart data/ })).toHaveCount(0);
      await expect(panel.getByText(/Volume tetap/)).toHaveCount(0);
    } else {
      await expect(panel.getByText("Lampiran diterima:")).toBeVisible();
      await expect(panel.getByText("Tidak ada jawaban terkirim:")).toBeVisible();
      await expect(panel.getByRole("link",{name:"Soal 3",exact:true})).toHaveAttribute("href","/review?q=3#assessment-answer-review");
      if (state === "released") {
        await expect(panel.getByText("B. Volume tetap")).toBeVisible();
        await expect(panel.getByRole("link",{name:"Bahas soal 2"})).toBeVisible();
      } else {
        const name = "Data grafik (Hasil penilaian)";
        const data = panel.getByRole("button", { name });
        await expect(data).toHaveAttribute("aria-expanded", "false");
        await data.press("Enter");
        await expect(data).toBeFocused();
        await expect(panel.getByRole("table", { name }).getByRole("row", { name: "Benar 0" })).toBeVisible();
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await page.screenshot({path:info.outputPath("zyra-review-"+state+".png"),animations:"disabled"});
  });
}
