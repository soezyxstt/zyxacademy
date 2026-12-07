import { test, expect } from "bun:test";
import { assertWorkerEnvironment, workerTarget } from "./worker-targets.mjs";

function envFor(name: string, appUrl: string) {
  const target = workerTarget(name);
  return {
    ZYX_ENVIRONMENT: name, ZYX_MCP_ENVIRONMENT: name, QUEUE_PROVIDER: "cloud-tasks",
    QUEUE_ENVIRONMENT: target.queueEnvironment,
    DATABASE_URL: `postgresql://synthetic:synthetic@${target.databaseHost}/neondb?sslmode=verify-full`,
    AWS_ENDPOINT_URL_S3: `https://${target.branch}.storage.c-3.ap-southeast-1.aws.neon.tech`,
    NEON_STORAGE_BUCKET: target.bucket, AWS_REGION: "ap-southeast-1", STORAGE_PROVIDER_MODE: "neon",
    NEXT_PUBLIC_APP_URL: appUrl, DIKTAT_RENDERER_URL: target.rendererOrigin,
  };
}

test("staging targets the LMS app host and production stays on www", () => {
  expect(workerTarget("staging").appOrigin).toBe("https://app-staging.zyxacademy.com");
  expect(workerTarget("production").appOrigin).toBe("https://www.zyxacademy.com");
});

test("assertWorkerEnvironment accepts transition origins and rejects cross-environment origins", () => {
  expect(() => assertWorkerEnvironment(workerTarget("staging"), envFor("staging", "https://app-staging.zyxacademy.com"))).not.toThrow();
  expect(() => assertWorkerEnvironment(workerTarget("staging"), envFor("staging", "https://staging.zyxacademy.com"))).not.toThrow();
  expect(() => assertWorkerEnvironment(workerTarget("production"), envFor("production", "https://www.zyxacademy.com"))).not.toThrow();
  expect(() => assertWorkerEnvironment(workerTarget("production"), envFor("production", "https://app.zyxacademy.com"))).not.toThrow();
  expect(() => assertWorkerEnvironment(workerTarget("staging"), envFor("staging", "https://app.zyxacademy.com"))).toThrow("COMPUTE_SERVICE_TARGET_MISMATCH");
  expect(() => assertWorkerEnvironment(workerTarget("production"), envFor("production", "https://app-staging.zyxacademy.com"))).toThrow("COMPUTE_SERVICE_TARGET_MISMATCH");
});
