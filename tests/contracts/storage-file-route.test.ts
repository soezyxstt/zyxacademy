import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { isProtectedCourseDiktatPdfKey } from "@/lib/storage/keys";
import { isConditionalRequestFresh, isImmutablePublicThumbnailKey, matchesIfNoneMatch } from "@/lib/storage/cache-headers";

const routeSource = readFileSync("app/api/storage/file/[...key]/route.ts", "utf8");

describe("storage file authorization boundary", () => {
  test("authorizes Diktat delivery before fetching bytes, independent of disposition", () => {
    const authorization = routeSource.indexOf("await resolveDiktatAuthorization(key)");
    const objectFetch = routeSource.indexOf("const command = new GetObjectCommand");

    expect(authorization).toBeGreaterThan(-1);
    expect(authorization).toBeLessThan(objectFetch);
    expect(routeSource).toContain("if (diktatAuthorization.matched && !diktatAuthorization.allowed)");
    expect(routeSource).toContain("inArray(diktatMateri.fileKey, candidates)");
    expect(routeSource).toContain("inArray(diktats.fileUrl, candidates)");
    expect(routeSource).toMatch(/if \(isScopedFile \|\| isFormFile \|\| diktatAuthorization\.matched \|\| quizAuthorization\.matched \|\| videoAuthorization\.matched\) \{\s*headers\.set\("Cache-Control", "private, no-store"\)/);
    expect(routeSource).not.toContain('headers.set("Cache-Control", "public, max-age=3600")');
    expect(routeSource).not.toContain("if (isDownload && !(await resolveDiktatAuthorization");
  });

  test("does not scan all published or ready Diktats for unrelated storage keys", () => {
    expect(routeSource).not.toContain(".where(and(eq(diktatMateri.status, \"published\"), isNotNull(diktatMateri.fileKey)))");
    expect(routeSource).not.toContain('.where(eq(diktats.status, "ready")),');
    expect(routeSource).toContain("function storageKeyCandidates(key: string)");
  });
});


test("unreferenced course Diktat keys fail closed, including rollback PDFs", () => {
  expect(routeSource).toContain("const protectedKey = isProtectedCourseDiktatPdfKey(key)");
  expect(routeSource).toContain("return { matched: protectedKey, allowed: !protectedKey }");
});


describe("immutable cache for public content-addressed thumbnails", () => {
  const hash = "a".repeat(64);

  test("treats versioned and timestamp-hash thumbnails as immutable", () => {
    expect(isImmutablePublicThumbnailKey(`thumbnails/courses/ma1101/mat-1-${hash}.webp`)).toBe(true);
    expect(isImmutablePublicThumbnailKey(`thumbnails/courses/ma1101/mat-1-${hash}.png`)).toBe(true);
    expect(isImmutablePublicThumbnailKey("thumbnails/courses/ma1101/1719000000000-a1b2c3d4-cover.png")).toBe(true);
    expect(isImmutablePublicThumbnailKey("courses/kalkulus-1/videos/thumbnails/1719000000000-a1b2c3d4-thumb.jpg")).toBe(true);
  });

  test("keeps legacy unversioned keys and protected paths revalidatable", () => {
    expect(isImmutablePublicThumbnailKey("thumbnails/courses/ma1101/mat-1.png")).toBe(false);
    expect(isImmutablePublicThumbnailKey("thumbnails/courses/ma1101/bab01-thumbnail.webp")).toBe(false);
    expect(isImmutablePublicThumbnailKey(`forms/form/question-1/1719000000000-a1b2c3d4-${hash}.png`)).toBe(false);
    expect(isImmutablePublicThumbnailKey(`discussions/channel/images/${hash}.png`)).toBe(false);
    expect(isImmutablePublicThumbnailKey(`courses/calculus/diktats/versions/${hash}/cover.png`)).toBe(false);
    expect(isImmutablePublicThumbnailKey(`courses/calculus/videos/${hash}.mp4`)).toBe(false);
    expect(isImmutablePublicThumbnailKey(`thumbnails/courses/ma1101/../../secret-${hash}.png`)).toBe(false);
  });

  test("route gives immutable headers only after the protected private branch", () => {
    const privateBranch = routeSource.indexOf('headers.set("Cache-Control", "private, no-store")');
    const immutableBranch = routeSource.indexOf('headers.set("Cache-Control", "public, max-age=31536000, immutable")');
    expect(privateBranch).toBeGreaterThan(-1);
    expect(immutableBranch).toBeGreaterThan(privateBranch);
    expect(routeSource).toContain("isVideoThumbnail || isImmutablePublicThumbnailKey(key)");
    expect(routeSource).toContain("isScopedFile || isFormFile || diktatAuthorization.matched || quizAuthorization.matched || videoAuthorization.matched");
  });
});

describe("ETag conditional revalidation", () => {
  test("matches weak, strong, list, and star If-None-Match values", () => {
    expect(matchesIfNoneMatch('"abc"', '"abc"')).toBe(true);
    expect(matchesIfNoneMatch('W/"abc"', '"abc"')).toBe(true);
    expect(matchesIfNoneMatch('"other", "abc"', 'W/"abc"')).toBe(true);
    expect(matchesIfNoneMatch("*", '"abc"')).toBe(true);
    expect(matchesIfNoneMatch('"other"', '"abc"')).toBe(false);
    expect(matchesIfNoneMatch("*", undefined)).toBe(false);
    expect(matchesIfNoneMatch(null, '"abc"')).toBe(false);
  });

  test("applies If-None-Match precedence over If-Modified-Since", () => {
    const lastModified = new Date("2026-01-01T00:00:00.000Z");
    expect(isConditionalRequestFresh({ ifNoneMatch: '"abc"' }, { etag: '"abc"', lastModified })).toBe(true);
    expect(isConditionalRequestFresh(
      { ifNoneMatch: '"other"', ifModifiedSince: "Wed, 01 Jan 2031 00:00:00 GMT" },
      { etag: '"abc"', lastModified },
    )).toBe(false);
    expect(isConditionalRequestFresh({ ifModifiedSince: "Thu, 01 Jan 2026 00:00:00 GMT" }, { lastModified })).toBe(true);
    expect(isConditionalRequestFresh({ ifModifiedSince: "Wed, 01 Jan 2020 00:00:00 GMT" }, { lastModified })).toBe(false);
    expect(isConditionalRequestFresh({ ifModifiedSince: "not-a-date" }, { lastModified })).toBe(false);
    expect(isConditionalRequestFresh({}, { etag: '"abc"', lastModified })).toBe(false);
  });

  test("route answers 304 only for non-protected, non-range requests after authorization", () => {
    expect(routeSource).toContain("isConditionalRequestFresh");
    expect(routeSource).toContain('return new Response(null, { status: 304, headers })');
    expect(routeSource).toContain("!isProtectedDelivery && !rangeHeader");
    const authorization = routeSource.indexOf("await resolveCourseVideoAuthorization(key)");
    const conditional = routeSource.indexOf("isConditionalRequestFresh(");
    const objectFetch = routeSource.indexOf("const command = new GetObjectCommand");
    expect(authorization).toBeGreaterThan(-1);
    expect(conditional).toBeGreaterThan(authorization);
    expect(conditional).toBeLessThan(objectFetch);
  });
});


test("classifies current and historical Diktat paths without protecting unrelated media", () => {
  expect(isProtectedCourseDiktatPdfKey("courses/calculus/diktats/lesson.pdf")).toBe(true);
  expect(isProtectedCourseDiktatPdfKey(`courses/calculus/diktats/versions/${"a".repeat(64)}/${"b".repeat(64)}/lesson.pdf`)).toBe(true);
  expect(isProtectedCourseDiktatPdfKey("courses/calculus/materials/lesson.pdf")).toBe(false);
  expect(isProtectedCourseDiktatPdfKey("courses/calculus/diktats/cover.png")).toBe(false);
});
