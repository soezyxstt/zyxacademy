import { expect, test, type Page, type TestInfo } from "@playwright/test";

const fixturePath = "/visual-fixtures/desktop-sidebar-cases";
const artifactDir = "artifacts/visual-quality/results/zyra-placement";
const launcherSelector = '[data-tour="zyra"]';

const cases = [
  { id: "student-course", theme: "light", mobile: false, course: true, exerciseDrawer: true },
  { id: "student-course", theme: "dark", mobile: false, course: true, exerciseDrawer: true },
  { id: "student-course-collapsed", theme: "light", mobile: false, course: true, exerciseDrawer: false },
  { id: "student-global", theme: "light", mobile: false, course: false, exerciseDrawer: false },
  { id: "student-course-mobile", theme: "light", mobile: true, course: true, exerciseDrawer: true },
  { id: "student-course-mobile", theme: "dark", mobile: true, course: true, exerciseDrawer: true },
  { id: "student-mobile", theme: "light", mobile: true, course: false, exerciseDrawer: false },
] as const;

async function capture(page: Page, info: TestInfo, name: string) {
  const overflow = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  await expect(page.locator("[data-anchor]")).toHaveCount(0);
  await page.evaluate(async () => { await document.fonts.ready; });
  const path = `${artifactDir}/${name}.png`;
  await page.screenshot({ path, animations: "disabled", scale: "css" });
  await info.attach(name, { path, contentType: "image/png" });
}

for (const scenario of cases) {
  const name = `${scenario.id}-${scenario.theme}`;
  test(`docked Zyra placement in ${name}`, async ({ page }, info) => {
    test.skip(info.project.name !== (scenario.mobile ? "mobile-380" : "laptop-fhd-125"));
    const failedResponses: string[] = [];
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("response", response => {
      if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
    });
    page.on("console", message => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", error => pageErrors.push(error.message));

    await page.setViewportSize(scenario.mobile ? { width: 380, height: 844 } : { width: 1536, height: 864 });
    await page.emulateMedia({ colorScheme: scenario.theme, reducedMotion: "reduce" });
    await page.addInitScript(theme => localStorage.setItem("theme", theme), scenario.theme);
    const url = `${fixturePath}?case=${scenario.id}`;
    const response = await page.goto(url, { waitUntil: "domcontentloaded" });
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL(url);
    await expect(page.locator("html")).toHaveClass(new RegExp(`\\b${scenario.theme}\\b`));
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });

    const sidebar = page.locator('aside[data-desktop-sidebar][data-sidebar-ready="true"]');
    const topNav = page.locator("[data-mobile-navbar]");
    const chrome = scenario.mobile ? topNav : sidebar;
    await expect(chrome).toBeVisible();
    if (scenario.mobile) {
      await expect(page.locator("aside[data-desktop-sidebar]")).toHaveCount(0);
      const bottomLinks = page.locator("[data-mobile-bottom-nav]").getByRole("link");
      await expect(bottomLinks).toHaveCount(5);
      for (const link of await bottomLinks.all()) {
        await expect(link).toBeVisible();
        await expect(link).toBeInViewport();
      }
    }

    const launcher = chrome.locator(launcherSelector);
    if (scenario.course) {
      await expect(page.locator(launcherSelector)).toHaveCount(1);
      await expect(launcher).toBeVisible();
      await expect(launcher).toHaveAttribute("aria-expanded", "false");
    } else {
      await expect(page.locator(launcherSelector)).toHaveCount(0);
      if (!scenario.mobile) await expect(sidebar.getByText(/^5 (hari|days)$/)).toBeVisible();
    }
    if (scenario.id === "student-course-collapsed") {
      await expect(launcher).toHaveCSS("width", "36px");
      await expect(launcher).toHaveText("");
    }

    const drawer = page.locator("#zyra-tutor-drawer");
    await expect(drawer).toBeHidden();
    await capture(page, info, `${name}-closed`);
    if (scenario.exerciseDrawer) {
      if (scenario.mobile) await launcher.tap();
      else await launcher.click();
      await expect(drawer).toBeVisible();
      await expect(drawer).toHaveAttribute("data-state", "open");
      await expect(launcher).toHaveAttribute("aria-expanded", "true");
      await capture(page, info, `${name}-open`);

      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
      await expect(launcher).toHaveAttribute("aria-expanded", "false");
      await expect(launcher).toBeFocused();
    }

    expect(failedResponses, "Failed HTTP responses").toEqual([]);
    expect(pageErrors, "Uncaught page errors").toEqual([]);
    expect(consoleErrors, "Console errors").toEqual([]);
  });
}
