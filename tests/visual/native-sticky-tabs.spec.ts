import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { expect, test } from "@playwright/test";
import { tabListStickyBarClassName, tabTriggerActiveClassName, tabTriggerClassName } from "../../components/ui/tab-styles";

let styles: string;
test.beforeAll(async () => {
  const from = resolve("app/globals.css");
  // Compile real cascade layers, not an approximation of Tailwind's sticky utility.
  const css = (await readFile(from, "utf8")) + '\n@source inline("sticky top-(--mobile-navbar-height,0px) md:top-0");';
  styles = (await postcss([tailwind({ base: process.cwd(), optimize: false })]).process(css, { from })).css;
});

test("app page tabs sit flush under mobile chrome before and after scrolling", async ({ page }, info) => {
  await page.setViewportSize({ width: 380, height: 844 });
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1">
    <header data-mobile-navbar style="height:52px;position:sticky;top:0;z-index:30;padding:12px;background:var(--background)">Course</header>
    <main><div data-application-page style="padding-inline:var(--page-gutter)">
      <nav data-slot="tabs-list" data-sticky-tabs-bar="flush" data-tabs-sticky="true" class="${tabListStickyBarClassName}" style="height:44px">
        <button class="${tabTriggerClassName} ${tabTriggerActiveClassName}">All</button><button class="${tabTriggerClassName}">TPB</button>
      </nav>
      <div style="min-height:1500px;padding-block:12px">Fisika Dasar I</div>
    </div></main>`);
  await page.addStyleTag({ content: styles });
  await page.evaluate(() => { document.documentElement.classList.add("dark"); });
  const nav = page.locator("nav");
  const expectFlush = async () => {
    await expect(nav).toHaveCSS("position", "sticky");
    const gap = await page.evaluate(() => document.querySelector("nav")!.getBoundingClientRect().top
      - document.querySelector("header")!.getBoundingClientRect().bottom);
    expect(Math.abs(gap)).toBeLessThan(1);
  };
  await expectFlush();
  expect((await nav.getByRole("button", { name: "All" }).boundingBox())!.x).toBeGreaterThanOrEqual(0);
  await page.screenshot({ path: info.outputPath("native-sticky-tabs-dark.png") });
  await page.evaluate(() => window.scrollTo(0, 400));
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(200);
  await expectFlush();
  await page.locator("header").evaluate((header) => {
    header.dataset.pullState = "error";
    header.style.height = "94px";
  });
  await expectFlush();
});
