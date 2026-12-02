import { STAGING_FLY_ORIGIN } from "./worker-targets.mjs";

const BROWSER_VERSION_RE = /^\d+\.\d+\.\d+\.\d+$/;

function isValidFlyBrowserUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.search && !parsed.hash;
}

function isNonEmptySecret(value) {
  return typeof value === "string" && value.trim().length > 0 && value !== "[SENSITIVE]";
}

/**
 * Validate and normalize the authoring verification browser provider settings
 * for Neon background worker deployments (staging and production).
 *
 * @param {string} targetName
 * @param {Record<string, string | undefined>} environment
 * @param {Record<string, string | undefined> | null} [expectedStagingConfig]
 * @returns {Record<string, string | undefined>}
 */
export function resolveWorkerBrowserEnvironment(targetName, environment, expectedStagingConfig = null) {
  const next = { ...environment };

  if (targetName === "staging") {
    if (
      expectedStagingConfig?.AUTHORING_VERIFICATION_BROWSER_PROVIDER !== "fly" ||
      !BROWSER_VERSION_RE.test(expectedStagingConfig.AUTHORING_VERIFICATION_FLY_BROWSER_VERSION ?? "") ||
      next.AUTHORING_VERIFICATION_BROWSER_PROVIDER !== "fly" ||
      next.AUTHORING_VERIFICATION_FLY_BROWSER_VERSION !== expectedStagingConfig.AUTHORING_VERIFICATION_FLY_BROWSER_VERSION ||
      ![STAGING_FLY_ORIGIN, STAGING_FLY_ORIGIN + "/"].includes(next.FLY_BROWSER_URL) ||
      ![STAGING_FLY_ORIGIN, STAGING_FLY_ORIGIN + "/"].includes(next.DIKTAT_RENDERER_URL) ||
      !isNonEmptySecret(next.FLY_BROWSER_SECRET)
    ) {
      throw new Error("COMPUTE_STAGING_FLY_CONFIGURATION_REQUIRED");
    }
    for (const key of ["STEEL_API_KEY", "CF_BROWSER_API_TOKEN", "DIKTAT_RENDERER_SECRET", "AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION"]) {
      delete next[key];
    }
    return { ...next, FLY_BROWSER_URL: STAGING_FLY_ORIGIN, DIKTAT_RENDERER_URL: STAGING_FLY_ORIGIN };
  }

  const prodProvider = next.AUTHORING_VERIFICATION_BROWSER_PROVIDER || "cloudflare";
  if (prodProvider === "cloudflare") {
    next.AUTHORING_VERIFICATION_BROWSER_PROVIDER = "cloudflare";
    return next;
  }

  if (prodProvider === "fly") {
    if (
      !isValidFlyBrowserUrl(next.FLY_BROWSER_URL) ||
      !isNonEmptySecret(next.FLY_BROWSER_SECRET) ||
      (next.AUTHORING_VERIFICATION_FLY_BROWSER_VERSION && !BROWSER_VERSION_RE.test(next.AUTHORING_VERIFICATION_FLY_BROWSER_VERSION))
    ) {
      throw new Error("COMPUTE_PRODUCTION_FLY_CONFIGURATION_REQUIRED");
    }
    next.AUTHORING_VERIFICATION_BROWSER_PROVIDER = "fly";
    return next;
  }

  throw new Error("COMPUTE_PRODUCTION_BROWSER_PROVIDER_UNSUPPORTED");
}
