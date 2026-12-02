import { workerTarget } from "./worker-targets.mjs";

const BROWSER_VERSION_RE = /^\d+\.\d+\.\d+\.\d+$/;
const LEGACY_BROWSER_KEYS = [
  "STEEL_API_KEY", "CF_BROWSER_API_TOKEN", "DIKTAT_RENDERER_SECRET",
  "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION",
];

export function resolveWorkerBrowserEnvironment(targetName, environment, reviewedConfig) {
  const { rendererOrigin } = workerTarget(targetName);
  const origins = [rendererOrigin, rendererOrigin + "/"];
  const version = reviewedConfig?.AUTHORING_VERIFICATION_FLY_BROWSER_VERSION;
  const secret = environment.FLY_BROWSER_SECRET;
  if (
    reviewedConfig?.AUTHORING_VERIFICATION_BROWSER_PROVIDER !== "fly" ||
    !BROWSER_VERSION_RE.test(version ?? "") ||
    environment.AUTHORING_VERIFICATION_BROWSER_PROVIDER !== "fly" ||
    environment.AUTHORING_VERIFICATION_FLY_BROWSER_VERSION !== version ||
    !origins.includes(environment.FLY_BROWSER_URL) ||
    !origins.includes(environment.DIKTAT_RENDERER_URL) ||
    typeof secret !== "string" || !secret.trim() || secret === "[SENSITIVE]"
  ) {
    throw new Error(`COMPUTE_${targetName.toUpperCase()}_FLY_CONFIGURATION_REQUIRED`);
  }

  const next = { ...environment, FLY_BROWSER_URL: rendererOrigin, DIKTAT_RENDERER_URL: rendererOrigin };
  for (const key of LEGACY_BROWSER_KEYS) delete next[key];
  return next;
}
