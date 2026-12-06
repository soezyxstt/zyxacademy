export const BETTER_AUTH_SECRET_MIN_PRODUCTION_LENGTH = 32;

export type AuthSecretValidationEnvironment = {
  NODE_ENV?: string;
  ZYX_ENVIRONMENT?: string;
};

/**
 * Production-like environments require a strong BETTER_AUTH_SECRET.
 * The trigger is NODE_ENV=production, or ZYX_ENVIRONMENT set to staging
 * or production. Values are trimmed and compared case-insensitively.
 * Local development and test environments stay permissive so existing
 * short fixture secrets keep working through the stretch fallback.
 *
 * This module stays free of node:crypto and validation imports so that
 * lib/env.ts can import it without pulling server-only code into
 * client bundles that import lib/env.ts.
 */
export function requiresStrongBetterAuthSecret(
  source: AuthSecretValidationEnvironment = process.env,
): boolean {
  const nodeEnv = source.NODE_ENV?.trim().toLowerCase();
  const zyxEnvironment = source.ZYX_ENVIRONMENT?.trim().toLowerCase();
  return (
    nodeEnv === "production" ||
    zyxEnvironment === "staging" ||
    zyxEnvironment === "production"
  );
}
