import { afterEach, describe, expect, test } from "bun:test";
import {
  BETTER_AUTH_SECRET_MIN_PRODUCTION_LENGTH,
  requiresStrongBetterAuthSecret,
} from "@/lib/auth-secret-policy";
import { resolveAuthSecret } from "@/lib/auth-secret";

process.env.SKIP_ENV_VALIDATION = "1";
const { betterAuthSecretSchema } = await import("@/lib/env");

const STRONG_FIXTURE = "x".repeat(BETTER_AUTH_SECRET_MIN_PRODUCTION_LENGTH);
const SHORT_FIXTURE = "short-fixture-secret";

const MANAGED_KEYS = [
  "BETTER_AUTH_SECRET",
  "NODE_ENV",
  "ZYX_ENVIRONMENT",
  "SKIP_ENV_VALIDATION",
  "npm_lifecycle_event",
] as const;

const saved: Partial<Record<(typeof MANAGED_KEYS)[number], string | undefined>> = {};
for (const key of MANAGED_KEYS) {
  saved[key] = process.env[key];
}

afterEach(() => {
  const target = process.env as Record<string, string | undefined>;
  for (const key of MANAGED_KEYS) {
    if (saved[key] === undefined) {
      delete target[key];
    } else {
      target[key] = saved[key];
    }
  }
});

function setEnv(values: Partial<Record<(typeof MANAGED_KEYS)[number], string | undefined>>) {
  const target = process.env as Record<string, string | undefined>;
  for (const key of MANAGED_KEYS) {
    if (values[key] === undefined) {
      delete target[key];
    } else {
      target[key] = values[key];
    }
  }
}

describe("requiresStrongBetterAuthSecret", () => {
  test("treats NODE_ENV=production as production-like", () => {
    expect(requiresStrongBetterAuthSecret({ NODE_ENV: "production" })).toBe(true);
  });

  test("treats ZYX_ENVIRONMENT staging and production as production-like", () => {
    expect(requiresStrongBetterAuthSecret({ ZYX_ENVIRONMENT: "staging" })).toBe(true);
    expect(requiresStrongBetterAuthSecret({ ZYX_ENVIRONMENT: "production" })).toBe(true);
  });

  test("normalizes case and surrounding whitespace", () => {
    expect(requiresStrongBetterAuthSecret({ NODE_ENV: " Production " })).toBe(true);
    expect(requiresStrongBetterAuthSecret({ ZYX_ENVIRONMENT: "STAGING" })).toBe(true);
  });

  test("keeps local development and test permissive", () => {
    expect(requiresStrongBetterAuthSecret({ NODE_ENV: "development" })).toBe(false);
    expect(requiresStrongBetterAuthSecret({ NODE_ENV: "test" })).toBe(false);
    expect(requiresStrongBetterAuthSecret({})).toBe(false);
    expect(
      requiresStrongBetterAuthSecret({ NODE_ENV: "development", ZYX_ENVIRONMENT: "local" }),
    ).toBe(false);
  });
});

describe("betterAuthSecretSchema", () => {
  test("rejects a short secret in a NODE_ENV=production environment", () => {
    const schema = betterAuthSecretSchema({ NODE_ENV: "production" });
    expect(schema.safeParse(SHORT_FIXTURE).success).toBe(false);
    expect(schema.safeParse("x".repeat(BETTER_AUTH_SECRET_MIN_PRODUCTION_LENGTH - 1)).success).toBe(false);
  });

  test("rejects a short secret when ZYX_ENVIRONMENT=staging", () => {
    const schema = betterAuthSecretSchema({ NODE_ENV: "development", ZYX_ENVIRONMENT: "staging" });
    expect(schema.safeParse(SHORT_FIXTURE).success).toBe(false);
  });

  test("accepts a secret at the minimum length in production-like environments", () => {
    const schema = betterAuthSecretSchema({ NODE_ENV: "production" });
    expect(schema.safeParse(STRONG_FIXTURE).success).toBe(true);
  });

  test("accepts a short secret locally and in test, but still rejects empty", () => {
    const local = betterAuthSecretSchema({ NODE_ENV: "development" });
    const testEnv = betterAuthSecretSchema({ NODE_ENV: "test" });
    expect(local.safeParse(SHORT_FIXTURE).success).toBe(true);
    expect(testEnv.safeParse(SHORT_FIXTURE).success).toBe(true);
    expect(local.safeParse("").success).toBe(false);
    expect(testEnv.safeParse("").success).toBe(false);
  });
});

describe("resolveAuthSecret", () => {
  test("returns an already-strong secret unchanged in every environment", () => {
    setEnv({ BETTER_AUTH_SECRET: STRONG_FIXTURE, NODE_ENV: "production" });
    expect(resolveAuthSecret()).toBe(STRONG_FIXTURE);

    setEnv({
      BETTER_AUTH_SECRET: STRONG_FIXTURE,
      NODE_ENV: "development",
      ZYX_ENVIRONMENT: "staging",
    });
    expect(resolveAuthSecret()).toBe(STRONG_FIXTURE);
  });

  test("stretches a short secret deterministically in local development", () => {
    setEnv({ BETTER_AUTH_SECRET: SHORT_FIXTURE, NODE_ENV: "development" });
    const first = resolveAuthSecret();
    expect(first).not.toBe(SHORT_FIXTURE);
    expect(first.length).toBeGreaterThanOrEqual(BETTER_AUTH_SECRET_MIN_PRODUCTION_LENGTH);
    expect(resolveAuthSecret()).toBe(first);
  });

  test("fails closed for a short secret in production-like environments", () => {
    setEnv({ BETTER_AUTH_SECRET: SHORT_FIXTURE, NODE_ENV: "production" });
    expect(() => resolveAuthSecret()).toThrow("at least 32 characters");

    setEnv({
      BETTER_AUTH_SECRET: SHORT_FIXTURE,
      NODE_ENV: "development",
      ZYX_ENVIRONMENT: "staging",
    });
    expect(() => resolveAuthSecret()).toThrow("at least 32 characters");
  });

  test("keeps the stretch fallback when env validation is explicitly skipped", () => {
    setEnv({
      BETTER_AUTH_SECRET: SHORT_FIXTURE,
      NODE_ENV: "production",
      SKIP_ENV_VALIDATION: "1",
    });
    expect(resolveAuthSecret()).not.toBe(SHORT_FIXTURE);
  });

  test("keeps the missing-secret placeholder behavior when validation is skipped", () => {
    setEnv({ NODE_ENV: "production", SKIP_ENV_VALIDATION: "1" });
    expect(resolveAuthSecret().length).toBeGreaterThanOrEqual(
      BETTER_AUTH_SECRET_MIN_PRODUCTION_LENGTH,
    );
  });
});
