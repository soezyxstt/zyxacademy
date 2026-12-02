import { expect, test } from "bun:test";
import { verificationBrowserIdentity, verificationBrowserProvider } from "@/lib/compute/product-v4-browser-config";
import { acquireConfiguredVerificationBrowser } from "@/lib/compute/product-v4-browser-session";
import { expectedChromiumRuntime } from "@/lib/compute/product-v4-runtime-binding";

test("Local operator identity matches the installed pinned browser and cannot acquire a remote browser", async () => {
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", AUTHORING_VERIFICATION_BROWSER_PROVIDER: "local_playwright", CF_ACCOUNT_ID: "a".repeat(32), CF_API_TOKEN: "unused" };
  expect(verificationBrowserIdentity(env)).toEqual({ browserProvider: "local_playwright", browserVersion: expectedChromiumRuntime().browserVersion });
  await expect(acquireConfiguredVerificationBrowser(env)).rejects.toThrow("LOCAL_OPERATOR_REQUIRED");
});

test("provider defaults retain Cloudflare and reject typos and unreviewed Steel versions", () => {
  expect(verificationBrowserIdentity({ NODE_ENV: "test",})).toEqual({ browserProvider: "cloudflare", browserVersion: "152.0.7977.64" });
  expect(() => verificationBrowserProvider({ NODE_ENV: "test", AUTHORING_VERIFICATION_BROWSER_PROVIDER: "typo" })).toThrow("PROVIDER_INVALID");
  for (const version of [undefined, "latest", "128", "*"]) {
    expect(() => verificationBrowserIdentity({ NODE_ENV: "test", AUTHORING_VERIFICATION_BROWSER_PROVIDER: "steel", AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION: version })).toThrow("VERSION_CONFIGURATION_REQUIRED");
  }
  expect(verificationBrowserIdentity({ NODE_ENV: "test", AUTHORING_VERIFICATION_BROWSER_PROVIDER: "steel", AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION: "140.0.1.2" })).toEqual({ browserProvider: "steel", browserVersion: "140.0.1.2" });
});

test("selected provider cannot fall back to the other provider credentials", async () => {
  await expect(acquireConfiguredVerificationBrowser({ NODE_ENV: "test", AUTHORING_VERIFICATION_BROWSER_PROVIDER: "steel", CF_ACCOUNT_ID: "a".repeat(32), CF_API_TOKEN: "token" })).rejects.toThrow("STEEL_CONFIGURATION_REQUIRED");
  await expect(acquireConfiguredVerificationBrowser({ NODE_ENV: "test", STEEL_API_KEY: "token" })).rejects.toThrow("BROWSER_CONFIGURATION_REQUIRED");
});

test("runtime identity rejects a legacy unbound plan, provider switches and version drift", async () => {
  const { assertVerificationBrowserIdentity } = await import("@/lib/compute/product-v4-browser-config");
  const steel: NodeJS.ProcessEnv = { NODE_ENV: "test", AUTHORING_VERIFICATION_BROWSER_PROVIDER: "steel", AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION: "140.0.1.2" };
  const identity = verificationBrowserIdentity(steel);
  expect(() => assertVerificationBrowserIdentity(identity, steel)).not.toThrow();
  for (const binding of [{ browserVersion: identity.browserVersion }, { ...identity, browserProvider: "cloudflare" }, { ...identity, browserVersion: "140.0.1.3" }]) {
    expect(() => assertVerificationBrowserIdentity(binding, steel)).toThrow("BROWSER_IDENTITY_MISMATCH");
  }
});

test("Fly provider defaults to the pinned Playwright Chromium version, validates overrides, and does not fall back to other credentials", async () => {
  const { FLY_VERIFICATION_BROWSER_VERSION } = await import("@/lib/compute/product-v4-browser-config");
  expect(verificationBrowserIdentity({ NODE_ENV: "test", AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly" })).toEqual({
    browserProvider: "fly",
    browserVersion: FLY_VERIFICATION_BROWSER_VERSION,
  });
  expect(verificationBrowserIdentity({ NODE_ENV: "test", AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly", AUTHORING_VERIFICATION_FLY_BROWSER_VERSION: "152.0.1.2" })).toEqual({
    browserProvider: "fly",
    browserVersion: "152.0.1.2",
  });
  for (const version of ["latest", "151", "*"]) {
    expect(() => verificationBrowserIdentity({ NODE_ENV: "test", AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly", AUTHORING_VERIFICATION_FLY_BROWSER_VERSION: version })).toThrow("VERSION_CONFIGURATION_REQUIRED");
  }
  await expect(acquireConfiguredVerificationBrowser({ NODE_ENV: "test", AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly", CF_ACCOUNT_ID: "a".repeat(32), CF_API_TOKEN: "token", STEEL_API_KEY: "steel-key" })).rejects.toThrow("VERIFICATION_FLY_CONFIGURATION_REQUIRED");
});

test("Fly defaults only in staging with both bindings and explicit providers retain precedence", () => {
  const fly = { FLY_BROWSER_URL: "https://fly.example", FLY_BROWSER_SECRET: "test-secret" };
  const staging: NodeJS.ProcessEnv = { ...fly, NODE_ENV: "production", ZYX_ENVIRONMENT: "staging" };
  expect(verificationBrowserIdentity(staging).browserProvider).toBe("fly");
  expect(verificationBrowserProvider({ ...staging, AUTHORING_VERIFICATION_BROWSER_PROVIDER: "" })).toBe("fly");
  expect(verificationBrowserProvider({ ...staging, FLY_BROWSER_SECRET: undefined })).toBe("cloudflare");
  expect(verificationBrowserProvider({ ...staging, AUTHORING_VERIFICATION_BROWSER_PROVIDER: "cloudflare" })).toBe("cloudflare");
  expect(verificationBrowserProvider({ ...fly, NODE_ENV: "test" })).toBe("cloudflare");
});
