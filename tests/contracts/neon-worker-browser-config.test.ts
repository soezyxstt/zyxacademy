import { describe, expect, test } from "bun:test";
import { verificationBrowserProvider } from "../../lib/compute/product-v4-browser-config";
import { resolveWorkerBrowserEnvironment } from "../../scripts/neon/worker-browser-config.mjs";
import { WorkerEnvSchema } from "../../workers/neon-background/env";

describe("Neon worker browser provider deployment config", () => {
  test("WorkerEnvSchema accepts fly provider and Fly browser settings", () => {
    const parsed = WorkerEnvSchema.parse({
      AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly",
      AUTHORING_VERIFICATION_FLY_BROWSER_VERSION: "151.0.7922.34",
      FLY_BROWSER_URL: "https://zyx-browser-staging.fly.dev",
      FLY_BROWSER_SECRET: "test-secret",
    });
    expect(parsed.AUTHORING_VERIFICATION_BROWSER_PROVIDER).toBe("fly");
    expect(parsed.AUTHORING_VERIFICATION_FLY_BROWSER_VERSION).toBe("151.0.7922.34");
    expect(parsed.FLY_BROWSER_URL).toBe("https://zyx-browser-staging.fly.dev");
    expect(parsed.FLY_BROWSER_SECRET).toBe("test-secret");
  });

  test("staging validates fly configuration when staging config selects fly", () => {
    const expected = {
      AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly",
      AUTHORING_VERIFICATION_FLY_BROWSER_VERSION: "151.0.7922.34",
    };
    const origin = "https://zyx-browser-staging.fly.dev";
    const environment = {
      ...expected,
      FLY_BROWSER_URL: origin + "/",
      DIKTAT_RENDERER_URL: origin,
      FLY_BROWSER_SECRET: "real-secret",
      STEEL_API_KEY: "stale",
      DIKTAT_RENDERER_SECRET: "stale",
      CF_BROWSER_API_TOKEN: "stale",
      CF_API_TOKEN: "kv",
    };
    const valid = resolveWorkerBrowserEnvironment("staging", environment, expected);
    expect(valid).toEqual({ ...expected, FLY_BROWSER_URL: origin, DIKTAT_RENDERER_URL: origin, FLY_BROWSER_SECRET: "real-secret", CF_API_TOKEN: "kv" });

    for (const patch of [
      { FLY_BROWSER_URL: "http://insecure.fly.dev" },
      { DIKTAT_RENDERER_URL: "https://legacy-Renderer.example" },
      { FLY_BROWSER_SECRET: "[SENSITIVE]" },
      { AUTHORING_VERIFICATION_BROWSER_PROVIDER: "steel" },
    ]) {
      expect(() => resolveWorkerBrowserEnvironment("staging", { ...environment, ...patch }, expected))
        .toThrow("COMPUTE_STAGING_FLY_CONFIGURATION_REQUIRED");
    }
  });

  test("production defaults to cloudflare and preserves fly when configured", () => {
    const defaultProd = resolveWorkerBrowserEnvironment("production", {});
    expect(defaultProd.AUTHORING_VERIFICATION_BROWSER_PROVIDER).toBe("cloudflare");

    const flyProd = resolveWorkerBrowserEnvironment("production", {
      AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly",
      AUTHORING_VERIFICATION_FLY_BROWSER_VERSION: "151.0.7922.34",
      FLY_BROWSER_URL: "https://zyx-browser.fly.dev",
      FLY_BROWSER_SECRET: "prod-secret",
    });
    expect(flyProd.AUTHORING_VERIFICATION_BROWSER_PROVIDER).toBe("fly");

    expect(() =>
      resolveWorkerBrowserEnvironment("production", {
        AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly",
        FLY_BROWSER_URL: "https://zyx-browser.fly.dev",
      }),
    ).toThrow("COMPUTE_PRODUCTION_FLY_CONFIGURATION_REQUIRED");
  });

  test("production web and worker select Cloudflare when only Fly credentials are present", () => {
    const environment: NodeJS.ProcessEnv = {
      ZYX_ENVIRONMENT: "production",
      NODE_ENV: "production",
      FLY_BROWSER_URL: "https://zyx-browser.fly.dev",
      FLY_BROWSER_SECRET: "prod-secret",
    };
    const worker = resolveWorkerBrowserEnvironment("production", environment);
    expect(worker.AUTHORING_VERIFICATION_BROWSER_PROVIDER).toBe("cloudflare");
    expect(verificationBrowserProvider(environment)).toBe(worker.AUTHORING_VERIFICATION_BROWSER_PROVIDER);
  });
});
