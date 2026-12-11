import { isCourseVideoThumbnailKey, isSafeKey } from "./keys";

const IMAGE_EXTENSION = /\.(?:png|jpe?g|webp|avif|gif)$/i;
const CONTENT_HASH_SUFFIX = /-[a-f0-9]{64}\.(?:png|jpe?g|webp|avif|gif)$/i;
const TIMESTAMP_HASH_PREFIX = /^\d{10,}-[a-f0-9]{8}-.+\.(?:png|jpe?g|webp|avif|gif)$/i;
const CONTENT_HASH_SEGMENT = /^[a-f0-9]{64}$/;

/**
 * True for public, content-addressed thumbnail objects whose bytes can never
 * change at the same key. Covers versioned PDF page thumbnails
 * (`thumbnails/courses/{slug}/{materialId}-{sha256}.{ext}`), timestamp-hash
 * upload leaves, and any thumbnail under a 64-hex content-hash path segment.
 * Legacy unversioned thumbnail keys intentionally return false so a later
 * regeneration at the same key stays revalidatable.
 */
export function isImmutablePublicThumbnailKey(key: string): boolean {
  if (!isSafeKey(key) || !IMAGE_EXTENSION.test(key)) return false;
  // Protected roots must never become publicly immutable through this helper.
  if (/^(?:discussions|zyx-attachments|forms|exams|schedules|quizzes|quizzes\/|overhaul)\//.test(key)) return false;
  if (/^courses\/[^/]+\/diktats\//.test(key)) return false;
  if (/^courses\/[^/]+\/videos\//.test(key)) return isCourseVideoThumbnailKey(key);

  const segments = key.split("/");
  const leaf = segments[segments.length - 1] ?? "";
  const hasContentHash =
    CONTENT_HASH_SUFFIX.test(leaf) ||
    TIMESTAMP_HASH_PREFIX.test(leaf) ||
    segments.slice(0, -1).some((segment) => CONTENT_HASH_SEGMENT.test(segment));

  if (!hasContentHash) return false;
  return key.startsWith("thumbnails/") && segments.length >= 2;
}

function normalizeETag(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith("W/") ? trimmed.slice(2).trim() : trimmed;
}

/** Weak comparison for If-None-Match entity-tag lists, including `*`. */
export function matchesIfNoneMatch(ifNoneMatch: string | null, etag: string | null | undefined): boolean {
  if (!ifNoneMatch?.trim() || !etag) return false;
  const current = normalizeETag(etag);
  if (!current) return false;
  return ifNoneMatch.split(",").some((candidate) => {
    const value = normalizeETag(candidate);
    return value === "*" || value === current;
  });
}

/**
 * RFC 9110 conditional freshness for GET/HEAD revalidation. If-None-Match
 * takes precedence over If-Modified-Since when both are present.
 */
export function isConditionalRequestFresh(
  conditionals: { ifNoneMatch?: string | null; ifModifiedSince?: string | null },
  representation: { etag?: string | null; lastModified?: Date | string | null },
): boolean {
  if (conditionals.ifNoneMatch?.trim()) {
    return matchesIfNoneMatch(conditionals.ifNoneMatch, representation.etag);
  }
  if (!conditionals.ifModifiedSince?.trim() || !representation.lastModified) return false;
  const since = Date.parse(conditionals.ifModifiedSince);
  if (Number.isNaN(since)) return false;
  const modified = representation.lastModified instanceof Date
    ? representation.lastModified.getTime()
    : Date.parse(representation.lastModified);
  if (Number.isNaN(modified)) return false;
  return Math.floor(modified / 1000) <= Math.floor(since / 1000);
}
