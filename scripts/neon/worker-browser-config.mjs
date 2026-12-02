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
    const provider = expectedStagingConfig?.AUTHORING_VERIFICATION_BROWSER_PROVIDER;
    if (provider === "steel") {
      if (
        !BROWSER_VERSION_RE.test(expectedStagingConfig.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION ?? "") ||
        next.AUTHORING_VERIFICATION_BROWSER_PROVIDER !== "steel" ||
        next.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION !== expectedStagingConfig.AUTHORING_VERIFICATION_STEEL_BROWSER_VERSION ||
        !isNonEmptySecret(next.STEEL_API_KEY)
      ) {
        throw new Error("COMPUTE_STAGING_STEEL_CONFIGURATION_REQUIRED");
      }
      return next;
    }

    if (provider === "fly") {
      if (
        !BROWSER_VERSION_RE.test(expectedStagingConfig.AUTHORING_VERIFICATION_FLY_BROWSER_VERSION ?? "") ||
        next.AUTHORING_VERIFICATION_BROWSER_PROVIDER !== "fly" ||
        next.AUTHORING_VERIFICATION_FLY_BROWSER_VERSION !== expectedStagingConfig.AUTHORING_VERIFICATION_FLY_BROWSER_VERSION ||
        !isValidFlyBrowserUrl(next.FLY_BROWSER_URL) ||
        !isNonEmptySecret(next.FLY_BROWSER_SECRET)
      ) {
        throw new Error("COMPUTE_STAGING_FLY_CONFIGURATION_REQUIRED");
      }
      return next;
    }

    throw new Error("COMPUTE_STAGING_BROWSER_PROVIDER_UNSUPPORTED");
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
