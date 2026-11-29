import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: true });

test("landscape Capacitor refreshes despite a hidden mobile navbar; wide web does not", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/visual-fixtures/discussions?question=none&state=pull-refresh-host");
  const wrapper = page.locator("[data-pull-to-refresh]");
  const content = page.locator("[data-fixture-refresh-attempts]");
  const indicator = wrapper.locator("[data-pull-indicator]");
  const mobileHost = page.locator("[data-fixture-pull-host]");
  await expect(mobileHost).toBeAttached();
  await expect(mobileHost).toBeHidden();
  await expect(indicator).toBeHidden();

  const cdp = await page.context().newCDPSession(page);
  const box = (await content.boundingBox())!;
  const x = Math.round(box.x + box.width / 2);
  const startY = Math.round(box.y + 180);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", y = 0) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const pull = async () => {
    await touch("touchStart", startY);
    for (const step of [20, 70, 140, 205]) await touch("touchMove", startY + step);
  };

  await pull();
  await touch("touchEnd");
  await expect(wrapper).toHaveAttribute("data-pull-to-refresh", "idle");
  await expect(content).toHaveAttribute("data-fixture-refresh-attempts", "0");

  await page.evaluate(() => {
    Object.defineProperty(window, "Capacitor", {
      configurable: true,
      value: { isNativePlatform: () => true, getPlatform: () => "android" },
    });
  });
  await pull();
  await expect(wrapper).toHaveAttribute("data-pull-to-refresh", "ready");
  await expect(indicator).toBeVisible();
  await expect.poll(() => indicator.evaluate(el => el.style.getPropertyValue("--pull-distance"))).not.toBe("0px");
  await touch("touchEnd");
  await expect(content).toHaveAttribute("data-fixture-refresh-attempts", "1");
  await expect(wrapper).toHaveAttribute("data-pull-to-refresh", "error");
  await wrapper.getByRole("button", { name: "Coba lagi", exact: true }).click();
  await expect(content).toHaveAttribute("data-fixture-refresh-attempts", "2");
  await expect(wrapper).toHaveAttribute("data-pull-to-refresh", "idle");
});
