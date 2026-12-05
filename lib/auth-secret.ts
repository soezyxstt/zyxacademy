import { createHash } from "node:crypto";
import {
  BETTER_AUTH_SECRET_MIN_PRODUCTION_LENGTH,
  requiresStrongBetterAuthSecret,
} from "@/lib/auth-secret-policy";

const STRETCH_SALT = "zyx-edu:better-auth:secret-stretch:v1";

/**
 * Material passed to Better Auth as `secret`.
 *
 * If `BETTER_AUTH_SECRET` is already long (at least 32 chars), it is used
 * as-is so production can use `openssl rand -base64 32` directly. Existing
 * sessions for already-strong secrets are unaffected.
 *
 * Shorter values are stretched with SHA-256 only outside production-like
 * environments, so local `.env` files with simple passphrases still satisfy
 * Better Auth length checks. In production-like environments (see
 * lib/auth-secret-policy.ts), shorter values fail closed instead of being
 * stretched, unless env validation is explicitly skipped with
 * SKIP_ENV_VALIDATION (used by CI and build placeholders).
 */
export function resolveAuthSecret(): string {
  const raw = process.env.BETTER_AUTH_SECRET;
  if (raw == null || raw === "") {
    if (process.env.SKIP_ENV_VALIDATION || process.env.npm_lifecycle_event === "build") {
      return "build-time-placeholder-auth-secret-32-chars-long";
    }
    throw new Error("Missing required environment variable: BETTER_AUTH_SECRET");
  }

  if (raw.length >= BETTER_AUTH_SECRET_MIN_PRODUCTION_LENGTH) {
    return raw;
  }

  if (requiresStrongBetterAuthSecret() && !process.env.SKIP_ENV_VALIDATION) {
    throw new Error(
      `BETTER_AUTH_SECRET must be at least ${BETTER_AUTH_SECRET_MIN_PRODUCTION_LENGTH} characters outside local development`,
    );
  }

  return createHash("sha256").update(`${STRETCH_SALT}:${raw}`, "utf8").digest("base64url");
}
