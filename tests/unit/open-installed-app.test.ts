import { expect, test } from "bun:test";
import { ANDROID_NIGHTLY_PACKAGE, ANDROID_STABLE_PACKAGE } from "@/lib/native/android-app-registration";
import { buildOpenInstalledAppHref, resolveOpenAppPath, selectInstalledAndroidApp } from "@/lib/native/installed-app";

const stable = "https://www.zyxacademy.com";
const staging = "https://staging.zyxacademy.com";
const app = (id: string) => ({ id, platform: "play" });

test("only the matching verified Android package changes the browser action", () => {
  expect(selectInstalledAndroidApp([], stable)).toBeNull();
  expect(selectInstalledAndroidApp([app(ANDROID_STABLE_PACKAGE)], stable)).toBe(ANDROID_STABLE_PACKAGE);
  expect(selectInstalledAndroidApp([app(ANDROID_NIGHTLY_PACKAGE)], stable)).toBeNull();
  expect(selectInstalledAndroidApp([app(ANDROID_STABLE_PACKAGE), app(ANDROID_NIGHTLY_PACKAGE)], staging)).toBe(ANDROID_NIGHTLY_PACKAGE);
  expect(selectInstalledAndroidApp([{ platform: "windows", id: ANDROID_STABLE_PACKAGE }], stable)).toBeNull();
  expect(selectInstalledAndroidApp([app("com.zyx.academy.expo")], staging)).toBeNull();
  expect(selectInstalledAndroidApp([app(ANDROID_STABLE_PACKAGE)], "https://www.zyxacademy.com.evil.test")).toBeNull();
});

test("opens a known course or root, with the same-origin website as fallback", () => {
  expect(resolveOpenAppPath("/courses/math/tryout")).toBe("/courses/math/tryout");
  expect(resolveOpenAppPath("/dashboard")).toBe("/dashboard");
  expect(resolveOpenAppPath("/admin/ops/analytics")).toBe("/admin");
  expect(resolveOpenAppPath("/tutor/local")).toBe("/tutor");
  for (const path of ["//evil.test", "/courses/x#Intent;scheme=https;end", "/courses/x%2F..", "/api/admin", "/courses/../admin"]) {
    expect(resolveOpenAppPath(path)).toBe("/dashboard");
  }
  const href = buildOpenInstalledAppHref(staging, "/admin/ops/analytics", ANDROID_NIGHTLY_PACKAGE);
  expect(href).toBe(`intent://admin#Intent;scheme=${ANDROID_NIGHTLY_PACKAGE};package=${ANDROID_NIGHTLY_PACKAGE};S.browser_fallback_url=https%3A%2F%2Fstaging.zyxacademy.com%2Fadmin%2Fops%2Fanalytics;end`);
  expect(buildOpenInstalledAppHref(staging, "/admin", ANDROID_STABLE_PACKAGE)).toBeNull();
});
