import { expect, test } from "bun:test";
import { assertProductV4ExecutionTarget, productV4ExecutionCapability } from "@/lib/compute/product-v4-execution";

const staging = { ZYX_ENVIRONMENT: "staging", ZYX_MCP_ENVIRONMENT: "staging", NEXT_PUBLIC_APP_URL: "https://staging.zyxacademy.com", BETTER_AUTH_URL: "https://staging.zyxacademy.com" };
test("logic execution ignores browser setup while retaining exact target guards", () => {
  for (const provider of [undefined, "cloudflare", "steel", "local_playwright", "invalid-provider"]) {
    const env = { ...staging, AUTHORING_VERIFICATION_BROWSER_PROVIDER: provider, AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION: "invalid", STEEL_API_KEY: undefined };
    expect(assertProductV4ExecutionTarget("logic", env)).toMatchObject({ purpose: "logic", provider: null, environment: "staging", mode: "server_job", available: true, health: "not_checked", nextAction: { kind: "request_verification", purpose: "logic" } });
    expect(productV4ExecutionCapability("logic", env)).not.toHaveProperty("command");
  }
  for (const changed of [{ ZYX_ENVIRONMENT: "production" }, { BETTER_AUTH_URL: "https://www.zyxacademy.com" }, { NEXT_PUBLIC_APP_URL: "https://other.test" }]) expect(() => assertProductV4ExecutionTarget("logic", { ...staging, ...changed })).toThrow("EXECUTOR_UNAVAILABLE");
});
test("PDF execution discovery describes the selected provider without claiming worker health", () => {
  for (const provider of ["cloudflare", "steel"]) expect(productV4ExecutionCapability("pdf", { ...staging, AUTHORING_VERIFICATION_BROWSER_PROVIDER: provider })).toMatchObject({ purpose: "pdf", provider, environment: "staging", mode: "server_job", available: true, health: "not_checked", nextAction: { kind: "request_verification", purpose: "pdf" } });
  expect(productV4ExecutionCapability("pdf", staging).provider).toBe("cloudflare");
  expect(productV4ExecutionCapability("pdf", staging)).not.toHaveProperty("command");
  const invalid = { ...staging, AUTHORING_VERIFICATION_BROWSER_PROVIDER: "invalid-provider" };
  expect(productV4ExecutionCapability("pdf", invalid)).toMatchObject({ purpose: "pdf", available: false, provider: null, configurationFailure: "VERIFICATION_BROWSER_PROVIDER_INVALID", nextAction: { kind: "inspect_runtime", purpose: "pdf" } });
  expect(() => assertProductV4ExecutionTarget("pdf", invalid)).toThrow("EXECUTOR_UNAVAILABLE");
});
test("Fly PDF discovery includes its configured Chromium identity without claiming live readiness", () => {
  const env = { ...staging, AUTHORING_VERIFICATION_BROWSER_PROVIDER: "fly", AUTHORING_VERIFICATION_FLY_BROWSER_VERSION: "151.0.7922.34" };
  expect(productV4ExecutionCapability("pdf", env)).toMatchObject({ provider: "fly", browserVersion: "151.0.7922.34", available: true, health: "not_checked" });
  expect(productV4ExecutionCapability("logic", env)).not.toHaveProperty("browserVersion");
  expect(productV4ExecutionCapability("pdf", { ...env, AUTHORING_VERIFICATION_FLY_BROWSER_VERSION: "invalid" })).toMatchObject({ provider: "fly", available: false, configurationFailure: "VERIFICATION_BROWSER_VERSION_CONFIGURATION_REQUIRED" });
});
test("unsupported local staging and mixed targets fail before an attempt can be created", () => {
  const local = { ...staging, AUTHORING_VERIFICATION_BROWSER_PROVIDER: "local_playwright" };
  expect(productV4ExecutionCapability("pdf", local)).toMatchObject({ mode: "local_operator", available: false, supportedEnvironments: ["production"], nextAction: { kind: "inspect_runtime" } });
  expect(() => assertProductV4ExecutionTarget("pdf", local)).toThrow("EXECUTOR_UNAVAILABLE");
  for (const changed of [{ ZYX_ENVIRONMENT: "production" }, { BETTER_AUTH_URL: "https://www.zyxacademy.com" }, { NEXT_PUBLIC_APP_URL: "https://other.test" }]) expect(() => assertProductV4ExecutionTarget("pdf", { ...staging, ...changed })).toThrow("EXECUTOR_UNAVAILABLE");
  const production = { ...local, ZYX_ENVIRONMENT: "production", ZYX_MCP_ENVIRONMENT: "production", NEXT_PUBLIC_APP_URL: "https://www.zyxacademy.com", BETTER_AUTH_URL: "https://www.zyxacademy.com" };
  expect(assertProductV4ExecutionTarget("pdf", production)).toMatchObject({ mode: "local_operator", available: true, nextAction: { kind: "run_local_operator" } });
});
