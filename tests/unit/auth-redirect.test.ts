import { describe, expect, test } from "bun:test";
import {
  DEFAULT_AUTH_CALLBACK_PATH,
  resolveSameOriginCallbackUrl,
} from "@/lib/auth-redirect";

describe("resolveSameOriginCallbackUrl", () => {
  const origin = "https://app.zyxacademy.com";

  test("resolves encoded course paths with query and hash against the same origin", () => {
    expect(
      resolveSameOriginCallbackUrl("/courses/Matematika%20I?section=1", origin)
    ).toBe("https://app.zyxacademy.com/courses/Matematika%20I?section=1");

    expect(
      resolveSameOriginCallbackUrl("/courses/foo%20bar#top", origin)
    ).toBe("https://app.zyxacademy.com/courses/foo%20bar#top");
  });

  test("resolves simple relative paths against the same origin", () => {
    expect(resolveSameOriginCallbackUrl("/dashboard", origin)).toBe(
      "https://app.zyxacademy.com/dashboard"
    );
  });

  test("rejects malicious external and protocol-relative inputs before resolving", () => {
    expect(resolveSameOriginCallbackUrl("https://evil.com/x", origin)).toBe(
      `https://app.zyxacademy.com${DEFAULT_AUTH_CALLBACK_PATH}`
    );
    expect(resolveSameOriginCallbackUrl("//evil.com/x", origin)).toBe(
      `https://app.zyxacademy.com${DEFAULT_AUTH_CALLBACK_PATH}`
    );
    expect(resolveSameOriginCallbackUrl("/\\evil.com/x", origin)).toBe(
      `https://app.zyxacademy.com${DEFAULT_AUTH_CALLBACK_PATH}`
    );
  });

  test("preserves relative safe path fallback when no browser origin is available", () => {
    expect(
      resolveSameOriginCallbackUrl("/courses/Matematika%20I?section=1", null)
    ).toBe("/courses/Matematika%20I?section=1");
    expect(resolveSameOriginCallbackUrl("/dashboard", null)).toBe("/dashboard");
    expect(resolveSameOriginCallbackUrl("https://evil.com/x", null)).toBe(
      DEFAULT_AUTH_CALLBACK_PATH
    );
  });

  test("falls back to safe relative path for non-http origins", () => {
    expect(resolveSameOriginCallbackUrl("/dashboard", "null")).toBe("/dashboard");
    expect(resolveSameOriginCallbackUrl("/dashboard", "file://")).toBe("/dashboard");
    expect(resolveSameOriginCallbackUrl("/dashboard", "not-a-valid-origin")).toBe(
      "/dashboard"
    );
  });

  test("uses window.location.origin when origin argument is omitted in a browser", () => {
    const previousWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      value: { location: { origin: "https://staging.zyxacademy.com" } },
      configurable: true,
      writable: true,
    });
    try {
      expect(
        resolveSameOriginCallbackUrl("/courses/Matematika%20I?section=1")
      ).toBe("https://staging.zyxacademy.com/courses/Matematika%20I?section=1");
      expect(resolveSameOriginCallbackUrl("//evil.com/x")).toBe(
        "https://staging.zyxacademy.com/dashboard"
      );
    } finally {
      if (previousWindow === undefined) {
        Reflect.deleteProperty(globalThis, "window");
      } else {
        Object.defineProperty(globalThis, "window", {
          value: previousWindow,
          configurable: true,
          writable: true,
        });
      }
    }
  });
});
