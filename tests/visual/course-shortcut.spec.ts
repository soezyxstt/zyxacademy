import { expect, test } from "@playwright/test";

for (const platform of ["android", "windows", "web"] as const) {
  test(`course shortcut affordance and native handoff: ${platform}`, async ({ page }, info) => {
    test.skip(platform === "android" ? info.project.name !== "mobile-380" : info.project.name !== "laptop-fhd-125");
    await page.addInitScript((platform) => {
      const calls: unknown[] = [];
      Object.defineProperty(window, "__courseShortcutRequests", { value: calls });
      if (platform === "android") Object.defineProperty(window, "Capacitor", { configurable: true, value: {
        isNativePlatform: () => true, getPlatform: () => "android",
        Plugins: { CourseShortcuts: { isSupported: async () => ({ supported: true }), create: async (payload: unknown) => {
          calls.push(payload);
          return { status: "requested" };
        } } },
      } });
      if (platform === "windows") Object.defineProperty(window, "__TAURI_INTERNALS__", { configurable: true, value: {
        invoke: async (command: string, payload: unknown) => {
          if (command === "course_shortcut_supported") return true;
          if (command === "create_course_shortcut") {
            calls.push(payload);
            return { status: "created" };
          }
          return undefined;
        },
      } });
    }, platform);
    await page.goto("/visual-fixtures/course-polish");
    const action = page.getByRole("button", { name: "Tambah pintasan", exact: true });
    await expect(page.getByText("Matematika I", { exact: true }).first()).toBeAttached();
    if (platform === "web") {
      await expect(action).toHaveCount(0);
      return;
    }
    await expect(action).toBeVisible();
    await page.screenshot({ path: info.outputPath(`course-shortcut-${platform}-button.png`), animations: "disabled", fullPage: false });
    await action.click();
    const dialog = page.getByRole("dialog", { name: "Tambah pintasan" });
    const confirm = dialog.getByRole("button", { name: "Tambah pintasan" });
    await expect(confirm).toBeEnabled();
    const accent = await dialog.locator("canvas").evaluate(canvas =>
      Array.from((canvas as HTMLCanvasElement).getContext("2d")!.getImageData(96, 134, 1, 1).data),
    );
    expect(accent).toEqual([204, 84, 43, 255]);
    await page.screenshot({ path: info.outputPath(`course-shortcut-${platform}-dialog.png`), animations: "disabled", fullPage: false });
    await confirm.click();
    await expect(dialog.getByRole("status")).toContainText(platform === "android" ? "Konfirmasikan" : "ditambahkan ke desktop");
    const [payload] = await page.evaluate(() => (window as unknown as { __courseShortcutRequests: { courseId: string; label: string; iconPng: string }[] }).__courseShortcutRequests);
    expect(payload.courseId).toBe("fixture-math");
    expect(payload.label).toBe("Matematika I");
    expect(payload.iconPng).toMatch(/^iVBORw0KGgo/);
  });
}
