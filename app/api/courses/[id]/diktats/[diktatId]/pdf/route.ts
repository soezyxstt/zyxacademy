import { canonicalDiktatDisplayTitle } from "@/lib/student/diktat-display-title";
import { DEFAULT_LOCALE, normalizeLocale, resolveLocale } from "@/lib/i18n/locale";
import { getUserLocalePreference } from "@/lib/i18n/preferences";
import { LOCALE_COOKIE_NAME } from "@/lib/i18n/shared";
import { and, eq } from "drizzle-orm";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { bab, diktatMateri, diktats } from "@/db/schema";
import { resolveChapterReadingAlias } from "@/lib/authoring/chapter-migration-aliases";
import { auth } from "@/lib/auth";
import { getCourse } from "@/lib/course-utils";
import { resolveCourseAccess } from "@/lib/student/course-access";
import {
  buildDiktatPdfResponse,
  canAccessDiktatPdf,
  courseDiktatPdfPath,
  downloadDiktatPdfBytes,
  resolveDiktatPdfSource,
  type DiktatPdfChapterScope,
} from "@/lib/student/diktat-pdf";
import { storage } from "@/lib/storage";

export const runtime = "nodejs";

async function getDiktatPdfRequestLocale(request: Request, userId: string) {
  const explicitUrlLocale = normalizeLocale(request.headers.get("x-app-locale"));
  if (explicitUrlLocale) return explicitUrlLocale;
  const { cookies } = request instanceof NextRequest ? request : new NextRequest(request);
  return resolveLocale({
    accountPreference: await getUserLocalePreference(userId),
    cookieLocale: cookies.get(LOCALE_COOKIE_NAME)?.value,
    acceptLanguage: request.headers.get("accept-language"),
  });
}

export async function GET(request: Request, context: { params: Promise<{ id: string; diktatId: string }> }) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id: courseId, diktatId } = await context.params;
  const course = await getCourse(courseId, DEFAULT_LOCALE);
  if (!course) return NextResponse.json({ error: "COURSE_NOT_FOUND" }, { status: 404 });
  const compatibilityCourseId = course?.legacyId ?? courseId;
  const params = new URL(request.url).searchParams;
  const languages = params.getAll("language");
  const [explicitLanguage] = languages;
  if (languages.length > 1 || (explicitLanguage !== undefined && explicitLanguage !== "id" && explicitLanguage !== "en")) {
    return NextResponse.json({ error: "DIKTAT_PDF_LANGUAGE_INVALID" }, { status: 400 });
  }
  const explicitEnglish = explicitLanguage === "en";

  // 1. Try finding published canonical diktat in diktatMateri
  const [row] = course.canonicalId
    ? await db
        .select({
          fileKey: diktatMateri.fileKey,
          title: diktatMateri.title,
          version: diktatMateri.version,
          generationHash: diktatMateri.generationHash,
          chapterId: diktatMateri.babId,
          examScope: diktatMateri.examScope,
          legacyChapterId: bab.legacyChapterId,
          chapterTitle: bab.title,
          chapterOrder: bab.orderIndex,
        })
        .from(diktatMateri)
        .leftJoin(bab, eq(diktatMateri.babId, bab.id))
        .where(and(
          eq(diktatMateri.id, diktatId),
          eq(diktatMateri.mataKuliahId, course.canonicalId),
          eq(diktatMateri.status, "published"),
        ))
        .limit(1)
    : [];

  let exactLegacyRow = false;
  let targetFileKey: string | null = null;
  let targetTitle: string = "diktat";
  let targetScope: DiktatPdfChapterScope = { kind: "legacy", chapterIds: [] };

  if (row?.fileKey) {
    targetFileKey = row.fileKey;
    targetTitle = canonicalDiktatDisplayTitle(row.title, { ...row, courseId: course.canonicalId });
    targetScope = row.examScope
      ? { kind: "canonical-exam", chapterIds: row.examScope.chapterIds }
      : { kind: "canonical", chapterIds: [row.chapterId, row.legacyChapterId] };
  } else {
    // Check for an exact legacy edition before considering a reading alias.
    const [legacyRow] = await db
      .select({
        fileUrl: diktats.fileUrl,
        title: diktats.title,
        courseId: diktats.courseId,
        chapterIds: diktats.chapterIds,
      })
      .from(diktats)
      .where(and(
        eq(diktats.id, diktatId),
        eq(diktats.status, "ready"),
        eq(diktats.courseId, compatibilityCourseId),
      ))
      .limit(1);

    exactLegacyRow = Boolean(legacyRow);
    if (legacyRow && !explicitEnglish) {
      targetFileKey = legacyRow.fileUrl;
      targetTitle = legacyRow.title;
      targetScope = {
        kind: "legacy",
        chapterIds: Array.isArray(legacyRow.chapterIds) ? legacyRow.chapterIds : [],
      };
    }
  }

  const pdfSource = resolveDiktatPdfSource(targetFileKey);
  if (!pdfSource) {
    // Numeric grants, old keys and PDF bytes stay bound to their exact edition.
    // A plain public reading link may redirect after the target's normal entitlement check.
    const allowedKeys = new Set(["download", "language"]);
    const downloadParams = params.getAll("download");
    const plainRead = [...params.keys()].every((key) => allowedKeys.has(key))
      && downloadParams.length <= 1
      && (downloadParams.length === 0 || ["0", "1"].includes(downloadParams[0]));
    if (!row && !exactLegacyRow && plainRead && course.canonicalId) {
      const access = await resolveCourseAccess({courseId,userId:session.user.id,roleHint:(session.user as {role?:string|null}).role});
      const download = params.get("download") === "1";
      const target = await resolveChapterReadingAlias(course.canonicalId, diktatId, ({kind,chapterId,legacyChapterId}) =>
        kind === "diktat" && (!download || access.capabilities.canDownloadDiktat) &&
        canAccessDiktatPdf(access, {kind:"canonical",chapterIds:[chapterId,legacyChapterId]}));
      if (target) return new Response(null,{status:307,headers:{
        Location: courseDiktatPdfPath(courseId, target, download, explicitLanguage, { preserveExplicitLanguage: true }),
        "Cache-Control":"private, no-store",
      }});
    }
    return NextResponse.json({ error: "DIKTAT_PDF_NOT_FOUND" }, { status: 404 });
  }

  const access = await resolveCourseAccess({
    courseId,
    userId: session.user.id,
    roleHint: (session.user as { role?: string | null }).role,
  });
  if (!canAccessDiktatPdf(access, targetScope)) {
    return NextResponse.json({ error: "Diktat ini tersedia setelah aktivasi kelas." }, { status: 403 });
  }
  const wantsDownload = params.get("download") === "1";
  if (wantsDownload && !access.capabilities.canDownloadDiktat) {
    return NextResponse.json({ error: "Unduhan diktat tersedia setelah aktivasi kelas." }, { status: 403 });
  }
  if (explicitLanguage !== "id" && course.canonicalId && row?.fileKey) {
    const responseHeaders = { "Cache-Control": "private, no-store" };
    try {
      const language = explicitLanguage ?? await getDiktatPdfRequestLocale(request, session.user.id);
      if (language === "en") {
        const { readPublishedEnglishDiktatPdf } = await import("@/lib/student/diktat-english-pdf");
        const edition = await readPublishedEnglishDiktatPdf({
          id: diktatId, courseId: course.canonicalId, courseIds: [course.canonicalId, compatibilityCourseId],
          fileKey: row.fileKey, version: row.version, generationHash: row.generationHash,
        });
        if (edition) return buildDiktatPdfResponse(edition.bytes, edition.title, wantsDownload, "en");
        if (explicitEnglish) return NextResponse.json({ error: "DIKTAT_PDF_NOT_FOUND" }, { status: 404, headers: responseHeaders });
      }
    } catch (err) {
      if (explicitEnglish) return NextResponse.json({ error: "DIKTAT_PDF_UNAVAILABLE" }, { status: 503, headers: responseHeaders });
      console.error("[Course Diktat PDF GET] Implicit English lookup failed, falling back to canonical PDF:", err);
    }
  }
  if (pdfSource.kind === "storage" && typeof storage.download !== "function") {
    return NextResponse.json({ error: "DIKTAT_PDF_UNAVAILABLE" }, { status: 503 });
  }
  try {
    const bytes = await downloadDiktatPdfBytes(pdfSource, {
      downloadFromStorage: typeof storage.download === "function" ? (key) => storage.download!(key) : undefined,
    });
    return buildDiktatPdfResponse(bytes, targetTitle, wantsDownload);
  } catch (err) {
    console.error("[Course Diktat PDF GET] Download failed:", err);
    return NextResponse.json({ error: "DIKTAT_PDF_UNAVAILABLE" }, { status: 503 });
  }
}
