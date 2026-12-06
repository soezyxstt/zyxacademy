import { describe, expect, it } from "bun:test";
import { validateWorkerEnv } from "./env";

describe("validateWorkerEnv COMPUTE_SERVICE_SECRET", () => {
  it("throws outside test env when the secret is missing", () => {
    expect(() => validateWorkerEnv({ NODE_ENV: "production" })).toThrow("INVALID_WORKER_ENV");
    expect(() => validateWorkerEnv({ NODE_ENV: "production", COMPUTE_SERVICE_SECRET: "   " })).toThrow("INVALID_WORKER_ENV");
    expect(() => validateWorkerEnv({})).toThrow("INVALID_WORKER_ENV");
  });

  it("passes outside test env when the secret is set", () => {
    expect(validateWorkerEnv({ NODE_ENV: "production", COMPUTE_SERVICE_SECRET: "fixture-secret" }).COMPUTE_SERVICE_SECRET).toBe("fixture-secret");
  });

  it("allows a missing secret in test env", () => {
    expect(validateWorkerEnv({ NODE_ENV: "test" }).COMPUTE_SERVICE_SECRET).toBeUndefined();
  });
});
