import { describe, expect, test } from "bun:test";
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
    const valid = resolveWorkerBrowserEnvironment(
      "staging",
      {
        AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly",
        AUTHORING_VERIFICATION_FLY_BROWSER_VERSION: "151.0.7922.34",
        FLY_BROWSER_URL: "https://zyx-browser-staging.fly.dev",
        FLY_BROWSER_SECRET: "real-secret",
      },
      expected,
    );
    expect(valid.AUTHORING_VERIFICATION_BROWSER_PROVIDER).toBe("fly");
    expect(valid.FLY_BROWSER_URL).toBe("https://zyx-browser-staging.fly.dev");

    expect(() =>
      resolveWorkerBrowserEnvironment(
        "staging",
        {
          AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly",
          AUTHORING_VERIFICATION_FLY_BROWSER_VERSION: "151.0.7922.34",
          FLY_BROWSER_URL: "http://insecure.fly.dev",
          FLY_BROWSER_SECRET: "real-secret",
        },
        expected,
      ),
    ).toThrow("COMPUTE_STAGING_FLY_CONFIGURATION_REQUIRED");

    expect(() =>
      resolveWorkerBrowserEnvironment(
        "staging",
        {
          AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly",
          AUTHORING_VERIFICATION_FLY_BROWSER_VERSION: "151.0.7922.34",
          FLY_BROWSER_URL: "https://zyx-browser-staging.fly.dev",
          FLY_BROWSER_SECRET: "[SENSITIVE]",
        },
        expected,
      ),
    ).toThrow("COMPUTE_STAGING_FLY_CONFIGURATION_REQUIRED");
  });

  test("staging still validates steel configuration when staging config selects steel", () => {
    const expected = {
      AUTHORING_VERIFICATION_BROWSER_PROVIDER: "steel",
      AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION: "158.0.8127.88",
    };
    const valid = resolveWorkerBrowserEnvironment(
      "staging",
      {
        AUTHORING_VERIFICATION_BROWSER_PROVIDER: "steel",
        AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION: "158.0.8127.88",
        STEEL_API_KEY: "steel-key",
      },
      expected,
    );
    expect(valid.AUTHORING_VERIFICATION_BROWSER_PROVIDER).toBe("steel");

    expect(() =>
      resolveWorkerBrowserEnvironment(
        "staging",
        {
          AUTHORING_VERIFICATION_BROWSER_PROVIDER: "steel",
          AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION: "158.0.8127.88",
          STEEL_API_KEY: "",
        },
        expected,
      ),
    ).toThrow("COMPUTE_STAGING_STEEL_CONFIGURATION_REQUIRED");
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
});
