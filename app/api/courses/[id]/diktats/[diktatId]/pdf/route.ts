import { canonicalDiktatDisplayTitle } from "@/lib/student/diktat-display-title";
import { headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { bab, diktatMateri, diktats } from "@/db/schema";
import { resolveChapterReadingAlias } from "@/lib/authoring/chapter-migration-aliases";
import { auth } from "@/lib/auth";
import { getCourse } from "@/lib/course-utils";
import { resolveCourseAccess } from "@/lib/student/course-access";
import {
  buildDiktatPdfResponse,
  canAccessDiktatPdf,
  downloadDiktatPdfBytes,
  resolveDiktatPdfSource,
  type DiktatPdfChapterScope,
} from "@/lib/student/diktat-pdf";
import { storage } from "@/lib/storage";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string; diktatId: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id: courseId, diktatId } = await context.params;
  const course = await getCourse(courseId);
  if (!course) return NextResponse.json({ error: "COURSE_NOT_FOUND" }, { status: 404 });
  const compatibilityCourseId = course?.legacyId ?? courseId;
  const params = new URL(request.url).searchParams;
  const languages = params.getAll("language");
  const english = languages[0] === "en";
  if (languages.length > 1 || languages.some(language => language !== "id" && language !== "en")) {
    return NextResponse.json({ error: "DIKTAT_PDF_LANGUAGE_INVALID" }, { status: 400 });
  }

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
  } else if (!english) {
    // 2. Fallback to compiled legacy diktat in diktats table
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

    if (legacyRow) {
      exactLegacyRow = true;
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
    const plainRead = params.size === 0 || (params.size === 1 && ["0","1"].includes(params.get("download") ?? ""));
    if (!row && !exactLegacyRow && plainRead && course.canonicalId) {
      const access = await resolveCourseAccess({courseId,userId:session.user.id,roleHint:(session.user as {role?:string|null}).role});
      const download = params.get("download") === "1";
      const target = await resolveChapterReadingAlias(course.canonicalId, diktatId, ({kind,chapterId,legacyChapterId}) =>
        kind === "diktat" && (!download || access.capabilities.canDownloadDiktat) &&
        canAccessDiktatPdf(access, {kind:"canonical",chapterIds:[chapterId,legacyChapterId]}));
      if (target) return new Response(null,{status:307,headers:{
        Location:`/api/courses/${encodeURIComponent(courseId)}/diktats/${encodeURIComponent(target)}/pdf${download ? "?download=1" : ""}`,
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
  if (english && course.canonicalId && row?.fileKey) {
    const headers = { "Cache-Control": "private, no-store" };
    try {
      const { readPublishedEnglishDiktatPdf } = await import("@/lib/student/diktat-english-pdf");
      const edition = await readPublishedEnglishDiktatPdf({
        id: diktatId, courseId: course.canonicalId, courseIds: [course.canonicalId, compatibilityCourseId],
        fileKey: row.fileKey, version: row.version, generationHash: row.generationHash,
      });
      if (!edition) return NextResponse.json({ error: "DIKTAT_PDF_NOT_FOUND" }, { status: 404, headers });
      return buildDiktatPdfResponse(edition.bytes, edition.title, wantsDownload, "en");
    } catch {
      return NextResponse.json({ error: "DIKTAT_PDF_UNAVAILABLE" }, { status: 503, headers });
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
