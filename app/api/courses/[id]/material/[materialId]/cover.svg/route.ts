import { createHash } from "node:crypto";
import { and, eq, or } from "drizzle-orm";
import { canonicalDiktatDisplayTitle } from "@/lib/student/diktat-display-title";
import { db } from "@/db";
import { artikel, bab, diktatMateri, mataKuliah } from "@/db/schema";
import { createMaterialCoverSvg } from "@/lib/material-cover";
import { resolveCourseIdentity } from "@/lib/admin/course-identity";

function displayTitle(rawTitle: string): string {
  const trimmed = rawTitle.replace(/^\[DRAF\]\s*/i, "").trim();
  if (/^Staging Product Diktat/i.test(trimmed)) return "Diktat: Sistem Bilangan Real dan Pertaksamaan";
  if (/^Staging Product Article/i.test(trimmed)) return "Catatan Kuliah: Sifat Medan dan Bilangan Real";
  if (/^Staging Product/i.test(trimmed)) return trimmed.replace(/^Staging Product\s*/i, "Materi: ");
  return trimmed;
}

// Covers are deterministic functions of published content (generationHash
// and version). Only a URL whose ?v= or ?generationHash= matches the loaded
// product's current hash or version may be cached immutably; unversioned or
// mismatched URLs get a shared-cache lifetime with ETag revalidation.
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const REVALIDATE_CACHE_CONTROL = "public, max-age=86400, stale-while-revalidate=604800";

function requestedVersionToken(request: Request): string | null {
  try {
    const params = new URL(request.url).searchParams;
    const token = params.get("v")?.trim() || params.get("generationHash")?.trim() || "";
    return token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

function matchesVersionToken(
  requested: string | null,
  generationHash: string | null | undefined,
  version: number | null | undefined,
): boolean {
  if (!requested) return false;
  if (generationHash && requested === generationHash) return true;
  if (version !== null && version !== undefined && requested === String(version)) return true;
  if (generationHash && version !== null && version !== undefined && requested === `${generationHash}-${version}`) {
    return true;
  }
  return false;
}

function cacheControlFor(immutable: boolean): string {
  return immutable ? IMMUTABLE_CACHE_CONTROL : REVALIDATE_CACHE_CONTROL;
}

function ifNoneMatchMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  if (header.trim() === "*") return true;
  return header
    .split(",")
    .some((candidate) => candidate.trim().replace(/^W\//, "") === etag);
}

// Short-lived in-process LRU so repeat renders (for example the material
// list re-rendering the same cards) are served from memory instead of the
// database. Entries expire quickly, so a republished cover still refreshes
// through normal ETag revalidation within a minute.
const COVER_CACHE_TTL_MS = 60_000;
const COVER_CACHE_MAX_ENTRIES = 512;

type CachedCover = {
  svg: string;
  etag: string;
  generationHash: string | null;
  version: number | null;
  expiresAt: number;
};

const coverCache = new Map<string, CachedCover>();

function readCoverCache(key: string): CachedCover | null {
  const entry = coverCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    coverCache.delete(key);
    return null;
  }
  coverCache.delete(key);
  coverCache.set(key, entry);
  return entry;
}

function writeCoverCache(
  key: string,
  svg: string,
  etag: string,
  generationHash: string | null,
  version: number | null,
): void {
  coverCache.delete(key);
  coverCache.set(key, { svg, etag, generationHash, version, expiresAt: Date.now() + COVER_CACHE_TTL_MS });
  while (coverCache.size > COVER_CACHE_MAX_ENTRIES) {
    const oldest = coverCache.keys().next().value;
    if (oldest === undefined) break;
    coverCache.delete(oldest);
  }
}

function coverResponse(request: Request, svg: string, etag: string, immutable: boolean): Response {
  const cacheControl = cacheControlFor(immutable);
  if (ifNoneMatchMatches(request.headers.get("if-none-match"), etag)) {
    return new Response(null, {
      status: 304,
      headers: { ETag: etag, "Cache-Control": cacheControl },
    });
  }
  return new Response(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": cacheControl,
      ETag: etag,
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; materialId: string }> },
) {
  const { id: courseId, materialId } = await context.params;
  if (!courseId || !materialId) return new Response("Missing parameters", { status: 400 });

  const requestedToken = requestedVersionToken(request);
  const cacheKey = `${courseId.trim().toLowerCase()}:${materialId}`;
  const cached = readCoverCache(cacheKey);
  if (cached) {
    const cachedMatchesVersion = matchesVersionToken(requestedToken, cached.generationHash, cached.version);
    // Bypass the short-lived LRU when a versioned URL asks for a newer hash or
    // version than the cached entry so a republished cover is never served stale.
    if (!requestedToken || cachedMatchesVersion) {
      return coverResponse(request, cached.svg, cached.etag, cachedMatchesVersion);
    }
  }

  const identity = await resolveCourseIdentity(courseId);
  if (!identity || identity.status !== "active" || !identity.canonicalId) {
    return new Response("Course not found", { status: 404 });
  }
  const canonicalId = identity.canonicalId;

  // One parallel wave: article and diktat lookups each JOIN the course and
  // chapter rows, replacing the previous sequential chain of course,
  // article, diktat, and chapter queries.
  const [articleRows, diktatRows] = await Promise.all([
    db
      .select({
        id: artikel.id,
        title: artikel.title,
        babId: artikel.babId,
        generationHash: artikel.generationHash,
        version: artikel.version,
        courseId: mataKuliah.id,
        courseCode: mataKuliah.code,
        courseTitle: mataKuliah.title,
        chapterId: bab.id,
        chapterTitle: bab.title,
        chapterOrder: bab.orderIndex,
      })
      .from(artikel)
      .innerJoin(mataKuliah, eq(artikel.mataKuliahId, mataKuliah.id))
      .leftJoin(
        bab,
        and(
          eq(artikel.babId, bab.id),
          eq(bab.mataKuliahId, mataKuliah.id),
          eq(bab.status, "active"),
        ),
      )
      .where(
        and(
          eq(artikel.mataKuliahId, canonicalId),
          eq(mataKuliah.status, "active"),
          eq(artikel.status, "published"),
          or(eq(artikel.id, materialId), eq(artikel.slug, materialId)),
        ),
      )
      .limit(2),
    db
      .select({
        id: diktatMateri.id,
        title: diktatMateri.title,
        babId: diktatMateri.babId,
        examScope: diktatMateri.examScope,
        generationHash: diktatMateri.generationHash,
        version: diktatMateri.version,
        courseId: mataKuliah.id,
        courseCode: mataKuliah.code,
        courseTitle: mataKuliah.title,
        chapterId: bab.id,
        chapterTitle: bab.title,
        chapterOrder: bab.orderIndex,
      })
      .from(diktatMateri)
      .innerJoin(mataKuliah, eq(diktatMateri.mataKuliahId, mataKuliah.id))
      .leftJoin(
        bab,
        and(
          eq(diktatMateri.babId, bab.id),
          eq(bab.mataKuliahId, mataKuliah.id),
          eq(bab.status, "active"),
        ),
      )
      .where(
        and(
          eq(diktatMateri.mataKuliahId, canonicalId),
          eq(mataKuliah.status, "active"),
          eq(diktatMateri.status, "published"),
          eq(diktatMateri.id, materialId),
        ),
      )
      .limit(2),
  ]);

  if (articleRows.length > 1) return new Response("Material not found", { status: 404 });
  if (diktatRows.length > 1) return new Response("Material not found", { status: 404 });

  // Articles keep precedence over diktat rows with the same identifier,
  // matching the previous article-first lookup order.
  const article = articleRows[0] ?? null;
  const diktat = article ? null : (diktatRows[0] ?? null);
  const product = article ?? diktat;
  if (!product) return new Response("Material not found", { status: 404 });
  if (product.babId && !product.chapterId) return new Response("Material not found", { status: 404 });

  const title = diktat ? canonicalDiktatDisplayTitle(diktat.title, {
    courseId: product.courseId, chapterTitle: product.chapterTitle, chapterOrder: product.chapterOrder, examScope: diktat.examScope,
  }) : product.title;
  const titleVersion = title === product.title ? "" : `-${createHash("sha256").update(title).digest("hex").slice(0, 12)}`;
  const etag = `"${product.generationHash}-${product.version}${titleVersion}"`;
  const immutable = matchesVersionToken(requestedToken, product.generationHash, product.version);

  if (ifNoneMatchMatches(request.headers.get("if-none-match"), etag)) {
    return new Response(null, { status: 304, headers: { ETag: etag, "Cache-Control": cacheControlFor(immutable) } });
  }

  const svg = createMaterialCoverSvg({
    kind: article ? "article" : "diktat",
    title: displayTitle(title),
    courseCode: product.courseCode,
    courseTitle: product.courseTitle,
    chapterTitle: product.chapterTitle ?? null,
  });

  writeCoverCache(cacheKey, svg, etag, product.generationHash ?? null, product.version ?? null);
  return coverResponse(request, svg, etag, immutable);
}
