import { studyMarkdown, studyText } from "@/lib/study/presentation";
import { courseDiktatPdfPath } from "@/lib/student/diktat-pdf";
import type { Locale } from "@/lib/i18n/locale";
import type { Metadata } from "next";
import { cache, Suspense } from "react";
import { resolveCanonicalReadingRevision } from "@/lib/student/canonical-reading-revision";
import { resolveChapterReadingAlias } from "@/lib/authoring/chapter-migration-aliases";
import { notFound, redirect } from "next/navigation";
import { Lock } from "lucide-react";
import { CoursePageShell } from "@/components/course/course-page-shell";
import { MaterialViewer } from "@/components/course/material-viewer";
import { MaterialReaderContentSkeleton } from "@/components/course/course-skeletons";
import { Reveal } from "@/components/ui/reveal";
import { TranslatedText } from "@/components/i18n/translated-text";
import { getAppLocale, getTranslations } from "@/lib/i18n/server";
import { StructuredArticleReader } from "@/components/course/structured-article-reader";
import { EnrollmentForm } from "@/components/enrollment-form";
import { createMetadata } from "@/lib/site";
import { getMaterial, type CourseMaterial } from "@/lib/student-course-fixtures";
import {
  getCourse,
  getStudentCourseAccess,
  isFreeChapterScoped,
  getCanonicalPublishedArticle,
  getCanonicalPublishedTextProduct,
  getCourseTermIndex,
} from "@/lib/course-utils";
import { db } from "@/db";
import { relational } from "@/db/relational";
import { aiMaterialInstances, artikel, diktatMateri, diktats, courseMaterials, websiteMaterials, progress, studentMaterialProgress } from "@/db/schema";
import { eq, and, notLike, or } from "drizzle-orm";
import { storage } from "@/lib/storage";
import { getAuthSession } from "@/lib/auth-session";
import { canAccessCourseContent, hasChapterScopeWithin } from "@/lib/student/course-access";
import { getMaterialMetadataTitle } from "./material-metadata";

type Props = { params: Promise<{ id: string; materialId: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> };

const getReaderArticle = cache(getCanonicalPublishedArticle);

function sanitizeMaterialTitle(rawTitle: string): string {
  const trimmed = rawTitle.replace(/^\[DRAF\]\s*/i, "").trim();
  if (/^Staging Product Diktat/i.test(trimmed)) {
    return "Diktat: Sistem Bilangan Real dan Pertaksamaan";
  }
  if (/^Staging Product Article/i.test(trimmed)) {
    return "Catatan Kuliah: Sifat Medan dan Bilangan Real";
  }
  if (/^Staging Product/i.test(trimmed)) {
    return trimmed.replace(/^Staging Product\s*/i, "Materi: ");
  }
  return trimmed;
}

async function fetchMaterialCompletion(studentId: string, materialId: string): Promise<boolean> {
  try {
    const [legacyResult, newResult] = await Promise.allSettled([
      db
        .select({ status: progress.status })
        .from(progress)
        .where(
          and(
            eq(progress.userId, studentId),
            eq(progress.materialId, materialId),
            eq(progress.status, "completed")
          )
        )
        .limit(1),
      db
        .select({ completionPercent: studentMaterialProgress.completionPercent })
        .from(studentMaterialProgress)
        .where(and(
          eq(studentMaterialProgress.studentId, studentId),
          eq(studentMaterialProgress.materialId, materialId),
        ))
        .limit(1),
    ]);

    if (legacyResult.status === "rejected") throw legacyResult.reason;
    if (legacyResult.value[0]) return true;
    if (newResult.status === "rejected") throw newResult.reason;
    return Boolean(newResult.value[0] && newResult.value[0].completionPercent >= 90);
  } catch (err) {
    console.error("Error checking material completion:", err);
    return false;
  }
}

async function fetchMaterial(
  courseId: string,
  materialId: string,
  course: NonNullable<Awaited<ReturnType<typeof getCourse>>>,
  canDownloadDiktat: boolean,
  access: NonNullable<Awaited<ReturnType<typeof getStudentCourseAccess>>>,
  locale: Locale,
  completionPromise: Promise<boolean>,
): Promise<CourseMaterial | undefined> {
  const staticMat = getMaterial(courseId, materialId);
  if (staticMat) return staticMat;
  const compatibilityCourseId = course.legacyId ?? courseId;

  const canonicalProduct = await getCanonicalPublishedTextProduct(courseId, materialId, locale);
  if (canonicalProduct) {
    const isDiktat = canonicalProduct.productType === "diktat";
    const downloadUrl = (isDiktat && canonicalProduct.fileKey)
      ? courseDiktatPdfPath(courseId, canonicalProduct.id, canDownloadDiktat, canonicalProduct.pdfLanguage)
      : undefined;

    return {
      id: canonicalProduct.id,
      courseId,
      title: sanitizeMaterialTitle(canonicalProduct.displayTitle ?? canonicalProduct.title),
      kind: "article",
      docCategory: isDiktat ? "diktat" : "materi",
      fileSize: isDiktat ? undefined : "Rangkuman Materi",
      body: canonicalProduct.contentMarkdown,
      url: downloadUrl,
      completed: await completionPromise,
      isPastYear: false,
      isPreview: false,
      chapterId: canonicalProduct.chapterId ?? undefined,
      subcategory: canonicalProduct.examScope?.exam,
      chapterIds: canonicalProduct.examScope?.chapterIds ?? (canonicalProduct.chapterId ? [canonicalProduct.chapterId] : []),
    };
  }

  // Resolve independent legacy compatibility sources together in a single wave,
  // consuming them in their existing priority order.
  const [diktatResult, webMaterialResult, courseMaterialResult, aiMaterialResult] = await Promise.allSettled([
    db.select({ id: diktats.id, title: diktats.title, translations: diktats.translations, fileUrl: diktats.fileUrl, chapterIds: diktats.chapterIds })
      .from(diktats)
      .where(and(eq(diktats.id, materialId), eq(diktats.courseId, compatibilityCourseId), eq(diktats.status, "ready")))
      .limit(1),
    db.select({
      id: websiteMaterials.id,
      title: websiteMaterials.title, translations: websiteMaterials.translations,
      status: websiteMaterials.status,
      chapterId: websiteMaterials.chapterId,
    }).from(websiteMaterials)
      .where(and(eq(websiteMaterials.id, materialId), eq(websiteMaterials.courseId, compatibilityCourseId)))
      .limit(1),
    db.select({
      id: courseMaterials.id,
      title: courseMaterials.title, translations: courseMaterials.translations,
      type: courseMaterials.type,
      subcategory: courseMaterials.subcategory,
      year: courseMaterials.year,
      fileUrl: courseMaterials.fileUrl,
      chapterIds: courseMaterials.chapterIds,
    }).from(courseMaterials)
      .where(and(eq(courseMaterials.id, materialId), eq(courseMaterials.courseId, compatibilityCourseId)))
      .limit(1),
    relational(db).query.aiMaterialInstances.findFirst({
      where: and(
        eq(aiMaterialInstances.id, materialId),
        eq(aiMaterialInstances.courseId, compatibilityCourseId),
        notLike(aiMaterialInstances.title, "[DRAF]%"),
      ),
      columns: { id: true, title: true, translations: true, chapterIds: true },
    }),
  ]);

  // First check if it is a compiled diktat in the diktats table
  try {
    if (diktatResult.status === "rejected") throw diktatResult.reason;
    const [diktatRecord] = diktatResult.value;

    if (diktatRecord) {
      return {
        id: diktatRecord.id,
        courseId,
        title: studyText(locale, diktatRecord.title, diktatRecord.translations, "title"),
        kind: "pdf",
        docCategory: "diktat",
        fileSize: "PDF File",
        url: diktatRecord.fileUrl
          ? `/api/courses/${encodeURIComponent(courseId)}/diktats/${encodeURIComponent(diktatRecord.id)}/pdf${canDownloadDiktat ? "?download=1" : ""}`
          : undefined,
        completed: await completionPromise,
        isPastYear: false,
        isPreview: true,
        chapterIds: Array.isArray(diktatRecord.chapterIds) ? diktatRecord.chapterIds : [],
      };
    }
  } catch (error) {
    console.error("Error fetching diktat record:", error);
  }

  // Check in websiteMaterials table
  try {
    if (webMaterialResult.status === "rejected") throw webMaterialResult.reason;
    const [webMatRecord] = webMaterialResult.value;

    // Drafts must never be reachable by direct URL ; fall through to 404.
    if (webMatRecord && webMatRecord.status === "published") {
      const [body] = canAccessCourseContent(access.policy, "article", [webMatRecord.chapterId])
        ? await db.select({ canonicalMarkdown: websiteMaterials.canonicalMarkdown, translations: websiteMaterials.translations }).from(websiteMaterials)
            .where(and(eq(websiteMaterials.id, materialId), eq(websiteMaterials.courseId, compatibilityCourseId), eq(websiteMaterials.status, "published"), eq(websiteMaterials.chapterId, webMatRecord.chapterId))).limit(1)
        : [];
      return {
        id: webMatRecord.id,
        source: "website_material",
        courseId,
        title: studyText(locale, webMatRecord.title, webMatRecord.translations, "title"),
        kind: "article" as const,
        docCategory: "materi" as const,
        fileSize: "Disusun otomatis",
        body: body ? studyMarkdown(locale, body.canonicalMarkdown, body.translations, "contentMarkdown") : undefined,
        completed: await completionPromise,
        isPastYear: false,
        isPreview: true,
        chapterId: webMatRecord.chapterId,
        chapterIds: [webMatRecord.chapterId],
      };
    }
  } catch (error) {
    console.error("Error fetching website material record:", error);
  }

  // Check in course_materials table
  try {
    if (courseMaterialResult.status === "rejected") throw courseMaterialResult.reason;
    const [matRecord] = courseMaterialResult.value;

    if (matRecord) {
      let docCategory: "materi" | "soal" | "solusi" = "materi";
      if (matRecord.type === "contoh_soal" || matRecord.type === "soal") {
        docCategory = "soal";
      } else if (matRecord.type === "pembahasan_soal") {
        docCategory = "solusi";
      }

      return {
        id: matRecord.id,
        courseId,
        title: studyText(locale, matRecord.title, matRecord.translations, "title"),
        kind: "pdf",
        docCategory,
        subcategory: matRecord.subcategory,
        year: matRecord.year,
        fileSize: "PDF File",
        url: matRecord.fileUrl ? storage.getUrl(matRecord.fileUrl) : undefined,
        completed: await completionPromise,
        isPastYear: Boolean(matRecord.year),
        isPreview: true,
        chapterIds: Array.isArray(matRecord.chapterIds) ? matRecord.chapterIds : [],
      };
    }
  } catch (error) {
    console.error("Error fetching course material record:", error);
  }

  try {
    if (aiMaterialResult.status === "rejected") throw aiMaterialResult.reason;
    const dbMaterial = aiMaterialResult.value;

    if (dbMaterial) {
      const scopedIds = Array.isArray(dbMaterial.chapterIds) ? dbMaterial.chapterIds : [];
      const fullMaterial = canAccessCourseContent(access.policy, "article", scopedIds)
        ? await relational(db).query.aiMaterialInstances.findFirst({
            where: and(eq(aiMaterialInstances.id, materialId), eq(aiMaterialInstances.courseId, compatibilityCourseId), notLike(aiMaterialInstances.title, "[DRAF]%")),
            with: { sections: { orderBy: (s, { asc }) => [asc(s.orderIndex)], with: { chunks: { orderBy: (c, { asc }) => [asc(c.orderIndex)] } } } },
          })
        : null;
      const resolvedIds = Array.isArray(fullMaterial?.chapterIds) ? fullMaterial.chapterIds : scopedIds;
      const body = fullMaterial && canAccessCourseContent(access.policy, "article", resolvedIds)
        ? fullMaterial.sections.map((s) => {
          const sectionTitle = s.title ? `## ${s.title}\n\n` : "";
          const content = s.chunks.map((c) => c.chunkText).join("\n\n");
          return sectionTitle + content;
        })
        .join("\n\n")
        : undefined;

      return {
        id: dbMaterial.id,
        courseId,
        title: studyText(locale, dbMaterial.title.replace(/^\[DRAF\]\s*/, ""), dbMaterial.translations, "title"),
        kind: "article",
        docCategory: "materi",
        fileSize: "Disusun otomatis",
        body,
        completed: await completionPromise,
        isPastYear: false,
        isPreview: true, // Allow review without enrolling for simplicity
        chapterIds: resolvedIds,
      };
    }
  } catch (error) {
    console.error("Error fetching db material:", error);
  }
  return undefined;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, materialId } = await params;
  const [course, t] = await Promise.all([getCourse(id), getTranslations("learning")]);
  const materialTitle = await getMaterialMetadataTitle(id, materialId, course?.legacyId ?? id);
  const title = course && materialTitle !== null ? `${materialTitle} (${course.title})` : materialTitle ?? t("metadata.materialTitleFallback");
  return createMetadata({
    title,
    description: materialTitle !== null && course ? t("metadata.readMaterial", { title: materialTitle, course: course.title }) : t("metadata.readMaterialFallback"),
    path: `/courses/${id}/material/${materialId}`,
  });
}

function MaterialLocked({ id, course, title }: { id: string; course: NonNullable<Awaited<ReturnType<typeof getCourse>>>; title: string }) {
  return (
        <CoursePageShell title={<TranslatedText namespace="learning" messageKey="materialDetail.locked" />} description={<TranslatedText namespace="learning" messageKey="materialDetail.premiumDescription" values={{ course: course.title }} />} backHref={`/courses/${id}/material`} backLabel={<TranslatedText namespace="learning" messageKey="materialDetail.backToDocuments" />}>
          <Reveal>
            <div className="border-t border-border/70 py-3">
              <div className="flex items-start gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground ring-1 ring-border">
                  <Lock className="size-5" />
                </div>
                <div>
                  <h3 className="font-heading text-body-base font-bold text-foreground"><TranslatedText namespace="learning" messageKey="courseAccess.needToken" /></h3>
                  <p className="mt-1 text-body-sm text-muted-foreground">
                    <TranslatedText namespace="learning" messageKey="materialDetail.activateToOpen" values={{ title }} />
                  </p>
                </div>
              </div>
              <div className="mt-4">
                <EnrollmentForm />
              </div>
            </div>
          </Reveal>
        </CoursePageShell>
      );
}

async function MaterialDetailContent({
  searchParams,
  id,
  materialId,
  studentId,
  course,
}: {
  id: string;
  materialId: string;
  studentId: string;
  searchParams?: Props["searchParams"];
  course: NonNullable<Awaited<ReturnType<typeof getCourse>>>;
}) {
  // Start non-body independent lookups in parallel; verify canonical chapter
  // boundaries before loading article blocks or markdown bodies.
  const localePromise = getAppLocale();
  const completionPromise = fetchMaterialCompletion(studentId, materialId);
  const termIndexPromise = getCourseTermIndex(id);

  // Prevent unhandled rejections if access denies early before speculative promises are awaited.
  void completionPromise.catch(() => {});
  void termIndexPromise.catch(() => {});

  const [access, locale] = await Promise.all([
    getStudentCourseAccess(studentId, id),
    localePromise,
  ]);
  if (!access) notFound();

  const canonicalCourseId = access.policy.canonicalCourseId;
  if (canonicalCourseId) {
    const [articleRows, diktatRows] = await Promise.all([
      db.select({ title: artikel.title, translations: artikel.translations, chapterId: artikel.babId, examScope: artikel.examScope }).from(artikel)
        .where(and(eq(artikel.mataKuliahId, canonicalCourseId), eq(artikel.status, "published"), or(eq(artikel.id, materialId), eq(artikel.slug, materialId)))).limit(1),
      db.select({ title: diktatMateri.title, translations: diktatMateri.translations, chapterId: diktatMateri.babId, examScope: diktatMateri.examScope }).from(diktatMateri)
        .where(and(eq(diktatMateri.mataKuliahId, canonicalCourseId), eq(diktatMateri.status, "published"), eq(diktatMateri.id, materialId))).limit(1),
    ]);
    const product = articleRows[0] ?? diktatRows[0];
    if (product && !canAccessCourseContent(access.policy, articleRows[0] ? "article" : "diktat", product.examScope?.chapterIds ?? [product.chapterId])) {
      return <MaterialLocked id={id} course={course} title={studyText(locale, product.title, product.translations, "title")} />;
    }
  }

  const canonicalArticle = await getReaderArticle(id, materialId, studentId);

  // 1. Canonical structured article first. Published V2 Article and Diktat
  // content falls through to the canonical text product reader below.
  if (canonicalArticle) {
    const articleChapterIds = canonicalArticle.examScope?.chapterIds ?? [
      canonicalArticle.chapterId,
    ].filter((ch): ch is string => Boolean(ch));
    const isFreeChapter = access?.tier === "free" && !access.hasFullContentAccess && isFreeChapterScoped(articleChapterIds, access.freeChapterIds);
    const isAllowed = canAccessCourseContent(access.policy, "article", articleChapterIds);
    if (!isAllowed) {
      return <MaterialLocked id={id} course={course} title={canonicalArticle.title} />;
    }

    return <StructuredArticleReader article={canonicalArticle} studentId={studentId} course={course} pythonBrowserOnly={isFreeChapter} />;
  }

  // 2. Canonical text and legacy compatibility fallback
  const material = await fetchMaterial(
    id,
    materialId,
    course,
    Boolean(access.policy.capabilities.canDownloadDiktat),
    access,
    locale,
    completionPromise,
  );
  if (!material) {
    let target: string | null = null;
    if (canonicalCourseId) {
      const [aliasTarget, revisionTarget] = await Promise.all([
        resolveChapterReadingAlias(canonicalCourseId, materialId,
          ({ kind, chapterId }) => canAccessCourseContent(access.policy, kind, [chapterId])),
        resolveCanonicalReadingRevision(canonicalCourseId, materialId,
          (kind, chapterIds) => canAccessCourseContent(access.policy, kind, chapterIds)),
      ]);
      target = aliasTarget ?? revisionTarget;
    }
    if (target) {
      const section = (await searchParams)?.section;
      const suffix = typeof section === "string" && section.length > 0 && section.length <= 256
        ? `?section=${encodeURIComponent(section)}` : "";
      redirect(`/courses/${encodeURIComponent(id)}/material/${encodeURIComponent(target)}${suffix}`);
    }
    notFound();
  }

  const materialChapterIds = [
    ...(material.chapterIds ?? []),
    ...(material.chapterId ? [material.chapterId] : []),
  ];
  const isFreePdf = material.kind === "pdf" && material.docCategory !== "diktat"
    && hasChapterScopeWithin(materialChapterIds, access.policy.scopedChapterIds);
  const isAccessible = isFreePdf || canAccessCourseContent(access.policy, material.docCategory === "diktat" ? "diktat" : "article", materialChapterIds);

  if (!isAccessible) {
    return <MaterialLocked id={id} course={course} title={material.title} />;
  }

  const termIndex = await termIndexPromise;

  return (
    <Suspense fallback={<MaterialReaderContentSkeleton courseId={id} courseTitle={course.title} />}>
      <MaterialViewer
        material={material}
        studentId={studentId}
        chapterId={material.chapterId}
        ragEnabled
        accessTier={access?.tier}
        termIndex={termIndex}
        materialLiveEnabled={true}
        course={course}
        canDownload={Boolean(access?.policy.capabilities.canDownloadDiktat)}
      />
    </Suspense>
  );
}

export default async function CourseMaterialDetailPage({ params, searchParams }: Props) {
  const { id, materialId } = await params;

  // Run session check and course lookup concurrently while preserving strict auth priority.
  const sessionPromise = getAuthSession();
  const coursePromise = getCourse(id).then(
    (data) => ({ ok: true as const, data }),
    (err: unknown) => ({ ok: false as const, error: err }),
  );

  const session = await sessionPromise;
  const studentId = session?.user?.id;
  if (!studentId) {
    redirect(`/sign-in?next=${encodeURIComponent(`/courses/${id}/material/${materialId}`)}`);
  }

  const courseResult = await coursePromise;
  if (!courseResult.ok) {
    throw courseResult.error;
  }
  const course = courseResult.data;
  if (!course) notFound();

  return (
    <Suspense fallback={<MaterialReaderContentSkeleton courseId={id} courseTitle={course.title} />}>
      <MaterialDetailContent
        searchParams={searchParams}
        id={id}
        materialId={materialId}
        studentId={studentId}
        course={course}
      />
    </Suspense>
  );
}
