/**
 * Configured public origin helpers for split marketing and LMS deployments.
 * Pure environment reads only, safe for client, server, and proxy bundles.
 */

/**
 * Normalizes a configured public origin. Returns only the origin for valid
 * http or https URLs without credentials, otherwise undefined.
 */
export function normalizeOriginUrl(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
    if (url.username || url.password) return undefined;
    return url.origin;
  } catch {
    return undefined;
  }
}

export function resolveConfiguredMarketingBaseUrl(): string | undefined {
  return normalizeOriginUrl(process.env.NEXT_PUBLIC_MARKETING_URL);
}

export function resolveConfiguredLmsBaseUrl(): string | undefined {
  return normalizeOriginUrl(process.env.NEXT_PUBLIC_LMS_URL);
}

/**
 * True when a split marketing origin is configured and differs from the
 * supplied (or configured) LMS origin.
 */
export function isSplitMarketingOrigin(origin?: string | null): boolean {
  const marketing = resolveConfiguredMarketingBaseUrl();
  if (!marketing) return false;
  const candidate = normalizeOriginUrl(origin) ??
    normalizeOriginUrl(process.env.BETTER_AUTH_URL) ??
    normalizeOriginUrl(process.env.NEXT_PUBLIC_APP_URL);
  return candidate !== marketing;
}
