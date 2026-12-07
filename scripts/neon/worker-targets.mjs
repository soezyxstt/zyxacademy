export const PRODUCTION_FLY_ORIGIN = "https://zyx-browser.fly.dev";
export const STAGING_FLY_ORIGIN = "https://zyx-browser-staging.fly.dev";

const project = "muddy-sky-44104897", slug = "zyxcompute";
const profiles = {
  staging: { branch: "br-gentle-scene-azq0gp91", branchName: "staging-neon-cutover-20261102", protected: false,
    databaseHost: "ep-sparkling-lab-azrp3ymj-pooler.c-3.ap-southeast-1.aws.neon.tech", bucket: "zyx-staging", appOrigin: "https://app-staging.zyxacademy.com",
    queueEnvironment: "staging-40f1da25", rendererOrigin: STAGING_FLY_ORIGIN, output: "artifacts/neon-worker" },
  production: { branch: "br-wandering-butterfly-azi11h8r", branchName: "production", protected: true,
    databaseHost: "ep-quiet-math-azyey0mb-pooler.c-3.ap-southeast-1.aws.neon.tech", bucket: "zyx-production", appOrigin: "https://www.zyxacademy.com",
    queueEnvironment: "production-1bedaa8a", rendererOrigin: PRODUCTION_FLY_ORIGIN, output: "artifacts/neon-worker/production" },
};

export function workerTarget(name) {
  if (!Object.hasOwn(profiles, name)) throw new Error("COMPUTE_ENVIRONMENT_REQUIRED");
  const profile = profiles[name];
  return { ...profile, name, project, slug, origin: `https://${profile.branch}-${slug}.compute.c-3.ap-southeast-1.aws.neon.tech` };
}

export function assertWorkerEnvironment(target, env) {
  if (env?.ZYX_ENVIRONMENT !== target.name || env?.ZYX_MCP_ENVIRONMENT !== target.name || env.QUEUE_ENVIRONMENT !== target.queueEnvironment) throw new Error("COMPUTE_ENVIRONMENT_MISMATCH");
  if (!["cloud-tasks"].includes(env.QUEUE_PROVIDER ?? "cloud-tasks")) throw new Error("COMPUTE_QUEUE_PROVIDER_INVALID");
  const database = new URL(env.DATABASE_URL);
  if (!["postgres:", "postgresql:"].includes(database.protocol) || database.hostname !== target.databaseHost || database.pathname !== "/neondb" || database.searchParams.get("sslmode") !== "verify-full") throw new Error("COMPUTE_DATABASE_TARGET_MISMATCH");
  const storage = new URL(env.AWS_ENDPOINT_URL_S3);
  if (storage.origin !== `https://${target.branch}.storage.c-3.ap-southeast-1.aws.neon.tech` || storage.username || storage.password || storage.search || storage.hash || storage.pathname !== "/" || env.NEON_STORAGE_BUCKET !== target.bucket || env.AWS_REGION !== "ap-southeast-1" || env.STORAGE_PROVIDER_MODE !== "neon") throw new Error("COMPUTE_STORAGE_TARGET_MISMATCH");
  const renderer = new URL(env.DIKTAT_RENDERER_URL);
  // Production stays on www until the LMS cutover; app. is accepted so the
  // cutover only flips appOrigin. The legacy staging marketing host stays
  // accepted during the transition off it.
  const acceptedOrigins = target.name === "production"
    ? ["https://www.zyxacademy.com", "https://app.zyxacademy.com"]
    : ["https://app-staging.zyxacademy.com", "https://staging.zyxacademy.com"];
  if (!acceptedOrigins.includes(env.NEXT_PUBLIC_APP_URL) || renderer.origin !== target.rendererOrigin || renderer.username || renderer.password || renderer.search || renderer.hash || renderer.pathname !== "/") throw new Error("COMPUTE_SERVICE_TARGET_MISMATCH");
}
