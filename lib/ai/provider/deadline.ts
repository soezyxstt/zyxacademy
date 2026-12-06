// Effective provider deadlines, preserved verbatim per calling path.
//
// The rules below intentionally differ by path. Unifying the computation in
// one helper must not change any path's deadline value: the compatible text
// path uses flat deadlines, the generate-content path applies a live progress
// floor, and the interactions path uses the registry deadline only.

export const PROVIDER_DEADLINE_FLOOR_MS = 30_000;
export const COMPATIBLE_TEXT_DEADLINE_MS = 30_000;
export const COMPATIBLE_TEXT_SYSTEM_DEADLINE_MS = 15_000;

export type ProviderDeadlineRule = "compatible-text" | "live-floor" | "registry-only";

export type ProviderDeadlineContext = {
  readonly liveProgress?: boolean;
  readonly cohort?: string;
};

export function resolveProviderDeadlineMs(
  registryDeadlineMs: number,
  rule: ProviderDeadlineRule,
  context: ProviderDeadlineContext = {},
): number {
  switch (rule) {
    case "compatible-text":
      return context.liveProgress || context.cohort !== "system"
        ? COMPATIBLE_TEXT_DEADLINE_MS
        : COMPATIBLE_TEXT_SYSTEM_DEADLINE_MS;
    case "live-floor":
      return context.liveProgress
        ? Math.max(registryDeadlineMs, PROVIDER_DEADLINE_FLOOR_MS)
        : registryDeadlineMs;
    case "registry-only":
      return registryDeadlineMs;
  }
}

/**
 * Upper bound across every rule above for a registry deadline. The worker
 * uses this as the default lease deadline when a caller does not declare
 * one, so a lease can never expire before any path's effective deadline.
 */
export function providerDeadlineUpperBoundMs(registryDeadlineMs: number): number {
  return Math.max(registryDeadlineMs, PROVIDER_DEADLINE_FLOOR_MS);
}

export function isValidProviderDeadlineMs(value: unknown): value is number {
  return typeof value === "number"
    && Number.isInteger(value)
    && value >= 1
    && value <= 600_000;
}
