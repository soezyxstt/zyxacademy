import { canonicalDiktatDisplayTitle } from "@/lib/student/diktat-display-title";
import { localizedAssessmentTitle } from "@/lib/asesmen/english";
import { getAppLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import { studyText } from "@/lib/study/presentation";
import { currentCanonicalChapterEdition } from "@/lib/student/current-canonical-chapter-edition";
import { hasPublishedEnglishDiktatPdf } from "@/lib/student/diktat-english-pdf";
import { courseDiktatPdfPath } from "@/lib/student/diktat-pdf";
import { and, desc, eq, ne, notLike } from "drizzle-orm";
import { db } from "@/db";
import { aiMaterialInstances, websiteMaterials, diktats, diktatMateri, bab, courseMaterials, progress, studentMaterialProgress, quizTemplates, studentQuizAttempts, exams } from "@/db/schema";
import { getMaterialArticleSummaries } from "@/app/(student)/courses/[id]/material/canonical-summaries";
import { getCourse, getCourseChapterOutline, getStudentCourseAccess, extractFreeQuizChapterScope, isFreeChapterScoped, isFreeQuizTemplate } from "@/lib/course-utils";
import { canAccessStudentQuizTemplate } from "@/lib/quiz/student-access";
import { listPublishedSolutionCollections } from "@/lib/solutions/repository";
import { storage } from "@/lib/storage";

export async function loadCourseMaterialData({
  id,
  studentId,
  course,
  locale: requestedLocale,
}: {
  id: string;
  studentId: string;
  course: NonNullable<Awaited<ReturnType<typeof getCourse>>>;
  locale?: Locale;
}) {
  const [compatibilityCourseId, locale] = [course.legacyId ?? id, requestedLocale ?? await getAppLocale()];

  // Progress loads with its own error boundary preserving existing error logging
  const progressPromise = (async () => {
    const completedSet = new Set<string>();
    if (!studentId) return completedSet;
    try {
      const [userProgressResult, legacyProgressResult] = await Promise.allSettled([
        db
          .select({ materialId: studentMaterialProgress.materialId, completionPercent: studentMaterialProgress.completionPercent })
          .from(studentMaterialProgress)
          .where(eq(studentMaterialProgress.studentId, studentId)),
        db
          .select({ materialId: progress.materialId })
          .from(progress)
          .where(and(eq(progress.userId, studentId), eq(progress.status, "completed"))),
      ]);
      if (userProgressResult.status === "rejected") throw userProgressResult.reason;
      for (const p of userProgressResult.value) if (p.completionPercent >= 90) completedSet.add(p.materialId);
      if (legacyProgressResult.status === "rejected") throw legacyProgressResult.reason;
      for (const p of legacyProgressResult.value) if (p.materialId) completedSet.add(p.materialId);
    } catch (err) {
      console.error("Error loading progress in materials list:", err);
    }
    return completedSet;
  })();

  // User quiz attempts load with its own error boundary preserving existing error logging
  const attemptsPromise = (async () => {
    const completedSet = new Set<string>();
    if (!studentId) return completedSet;
    try {
      const userAttempts = await db
        .select({ templateId: studentQuizAttempts.templateId, status: studentQuizAttempts.status })
        .from(studentQuizAttempts)
        .where(eq(studentQuizAttempts.studentId, studentId));
      for (const a of userAttempts) if (a.status === "completed") completedSet.add(a.templateId);
    } catch (err) {
      console.error("Error loading student quiz attempts:", err);
    }
    return completedSet;
  })();

  // Independent queries run concurrently in parallel after auth and course resolution
  const [
    studentAccess,
    completedMaterialIds,
    canonicalArticles,
    rawCourseChapters,
    dbMaterials,
    courseDiktats,
    canonicalDiktats,
    webMaterials,
    manualMaterials,
    courseQuizzes,
    courseTryouts,
    completedQuizIds,
    solutionCollections,
  ] = await Promise.all([
    getStudentCourseAccess(studentId, id),
    progressPromise,
    getMaterialArticleSummaries(id, studentId, undefined, locale),
    getCourseChapterOutline(id, undefined, locale),
    db
      .select({ id: aiMaterialInstances.id, title: aiMaterialInstances.title, translations: aiMaterialInstances.translations, chapterIds: aiMaterialInstances.chapterIds, thumbnailUrl: aiMaterialInstances.thumbnailUrl })
      .from(aiMaterialInstances)
      .where(and(eq(aiMaterialInstances.courseId, compatibilityCourseId), notLike(aiMaterialInstances.title, "[DRAF]%"))),
    db
      .select({ id: diktats.id, title: diktats.title, translations: diktats.translations, fileUrl: diktats.fileUrl, updatedAt: diktats.updatedAt, chapterIds: diktats.chapterIds, thumbnailUrl: diktats.thumbnailUrl })
      .from(diktats)
      .where(and(eq(diktats.courseId, compatibilityCourseId), eq(diktats.status, "ready"))),
    course.canonicalId
      ? db
          .select({ id: diktatMateri.id, title: diktatMateri.title, translations: diktatMateri.translations, fileKey: diktatMateri.fileKey, babId: diktatMateri.babId, examScope: diktatMateri.examScope, legacyChapterId: bab.legacyChapterId,
            chapterTitle: bab.title, chapterOrder: bab.orderIndex,
            ...(locale === "en" && { englishPdf: hasPublishedEnglishDiktatPdf([course.canonicalId, compatibilityCourseId]) }),
          })
          .from(diktatMateri)
          .leftJoin(bab, eq(diktatMateri.babId, bab.id))
          .where(and(eq(diktatMateri.mataKuliahId, course.canonicalId), eq(diktatMateri.status, "published"), currentCanonicalChapterEdition("diktat")))
      : Promise.resolve([]),
    db
      .select({ id: websiteMaterials.id, title: websiteMaterials.title, translations: websiteMaterials.translations, chapterId: websiteMaterials.chapterId, thumbnailUrl: websiteMaterials.thumbnailUrl })
      .from(websiteMaterials)
      .where(and(eq(websiteMaterials.courseId, compatibilityCourseId), eq(websiteMaterials.status, "published"))),
    db
      .select({ id: courseMaterials.id, title: courseMaterials.title, translations: courseMaterials.translations, type: courseMaterials.type, subcategory: courseMaterials.subcategory, year: courseMaterials.year, fileUrl: courseMaterials.fileUrl, chapterIds: courseMaterials.chapterIds, updatedAt: courseMaterials.updatedAt, thumbnailUrl: courseMaterials.thumbnailUrl })
      .from(courseMaterials)
      .where(eq(courseMaterials.courseId, compatibilityCourseId)),
    db
      .select({
        id: quizTemplates.id,
        title: quizTemplates.title,
        titleEn: quizTemplates.titleEn,
        category: quizTemplates.category,
        visibility: quizTemplates.visibility,
        status: quizTemplates.status,
        selectionRules: quizTemplates.selectionRules,
      })
      .from(quizTemplates)
      .where(and(eq(quizTemplates.courseId, compatibilityCourseId), eq(quizTemplates.status, "published"), ne(quizTemplates.category, "simulation")))
      .orderBy(desc(quizTemplates.createdAt)),
    db
      .select({ id: exams.id, title: exams.title, titleEn: exams.titleEn, settings: exams.settings })
      .from(exams)
      .where(and(eq(exams.courseId, compatibilityCourseId), eq(exams.type, "tryout"), eq(exams.status, "published"))),
    attemptsPromise,
    listPublishedSolutionCollections({ courseId: id, userId: studentId, locale }),
  ]);

  const isFreeAccess = studentAccess?.tier === "free" && !studentAccess.hasFullContentAccess;
  const canDownloadDiktat = Boolean(studentAccess?.policy.capabilities.canDownloadDiktat);
  const freeChapterIds = new Set(studentAccess?.freeChapterIds ?? []);

  const canonicalMappedChapterIds = new Set<string>();
  for (const art of canonicalArticles) {
    if (art.examScope) continue;
    if (art.chapterId) canonicalMappedChapterIds.add(art.chapterId);
    if (art.legacyChapterId) canonicalMappedChapterIds.add(art.legacyChapterId);
    if (art.babId) canonicalMappedChapterIds.add(art.babId);
  }

  const courseChapters = rawCourseChapters.map((chapter) => ({
    id: chapter.id,
    title: chapter.title,
    orderIndex: chapter.orderIndex,
    canonicalId: chapter.canonicalId,
    legacyChapterId: chapter.legacyChapterId,
  }));

  function sanitizeMaterialTitle(rawTitle: string): string {
    const trimmed = rawTitle.replace(/^\[DRAF\]\s*/i, "").trim();
    if (/^Staging Product Diktat/i.test(trimmed)) return "Diktat: Sistem Bilangan Real dan Pertaksamaan";
    if (/^Staging Product Article/i.test(trimmed)) return "Catatan Kuliah: Sifat Medan dan Bilangan Real";
    if (/^Staging Product/i.test(trimmed)) return trimmed.replace(/^Staging Product\s*/i, "Materi: ");
    return trimmed;
  }

  const mappedCanonical = canonicalArticles.map((a) => ({
    id: a.id,
    courseId: id,
    title: sanitizeMaterialTitle(a.title),
    kind: "article" as const,
    docCategory: "materi" as const,
    tabGroup: "materi" as const,
    fileSize: `${a.totalEstimatedReadingMinutes} menit baca`,
    completed: a.completed,
    isPastYear: false,
    isPreview: false,
    thumbnailUrl: `/api/courses/${encodeURIComponent(id)}/material/${encodeURIComponent(a.id)}/cover.svg`,
    chapterId: a.chapterId ?? undefined,
    subcategory: a.examScope?.exam,
    chapterIds: a.examScope?.chapterIds ?? [a.chapterId, a.babId, a.legacyChapterId].filter((chId): chId is string => Boolean(chId)),
    href: `/courses/${id}/material/${a.id}`,
  }));

  const mappedCanonicalDiktats = canonicalDiktats.map((diktat) => ({
    id: diktat.id,
    courseId: id,
    title: studyText(locale, sanitizeMaterialTitle(canonicalDiktatDisplayTitle(diktat.title, { ...diktat, courseId: course.canonicalId })), diktat.translations, "title"),
    kind: "article" as const,
    docCategory: "diktat" as const,
    tabGroup: "diktat" as const,
    completed: completedMaterialIds.has(diktat.id),
    isPastYear: false,
    isPreview: false,
    thumbnailUrl: `/api/courses/${encodeURIComponent(id)}/material/${encodeURIComponent(diktat.id)}/cover.svg`,
    chapterId: diktat.legacyChapterId ?? diktat.babId ?? undefined,
    subcategory: diktat.examScope?.exam,
    chapterIds: diktat.examScope?.chapterIds ?? [diktat.legacyChapterId, diktat.babId].filter((chapterId): chapterId is string => Boolean(chapterId)),
    url: diktat.fileKey
      ? courseDiktatPdfPath(id, diktat.id, canDownloadDiktat, diktat.englishPdf ? "en" : "id")
      : undefined,
    href: `/courses/${id}/material/${diktat.id}`,
    source: "canonical-diktat" as const,
  }));

  const canonicalDiktatChapterIds = new Set(canonicalDiktats.flatMap((diktat) => diktat.examScope
    ? []
    : [diktat.legacyChapterId, diktat.babId].filter((chapterId): chapterId is string => Boolean(chapterId))));
  const visibleCourseDiktats = courseDiktats.filter((diktat) => {
    const chapterIds = Array.isArray(diktat.chapterIds) ? diktat.chapterIds : [];
    return !chapterIds.some((chapterId) => canonicalDiktatChapterIds.has(chapterId));
  });

  const mappedDiktats = visibleCourseDiktats.map((d) => ({
    id: d.id, courseId: id, title: studyText(locale, sanitizeMaterialTitle(d.title), d.translations, "title"), kind: "pdf" as const, docCategory: "diktat" as const, tabGroup: "diktat" as const,
    fileSize: "PDF Diktat", completed: completedMaterialIds.has(d.id), isPastYear: false, isPreview: true,
    url: d.fileUrl
      ? courseDiktatPdfPath(id, d.id, canDownloadDiktat)
      : undefined,
    thumbnailUrl: d.thumbnailUrl ? storage.getUrl(d.thumbnailUrl) : d.fileUrl ? `/api/courses/${id}/material/${d.id}/thumbnail` : undefined,
    chapterIds: d.chapterIds as string[], href: `/courses/${id}/material/${d.id}`, source: "legacy-diktat" as const,
  }));

  const mappedDb = dbMaterials.filter((material) => {
    const chapterIds = Array.isArray(material.chapterIds) ? material.chapterIds : [];
    return !chapterIds.some((chapterId) => canonicalMappedChapterIds.has(chapterId));
  }).map((m) => ({
    id: m.id, courseId: id, title: studyText(locale, sanitizeMaterialTitle(m.title), m.translations, "title"), kind: "article" as const, docCategory: "materi" as const, tabGroup: "materi" as const,
    fileSize: "Rangkuman Materi", completed: completedMaterialIds.has(m.id), isPastYear: false, isPreview: true,
    thumbnailUrl: m.thumbnailUrl ? storage.getUrl(m.thumbnailUrl) : undefined, chapterIds: m.chapterIds as string[], href: `/courses/${id}/material/${m.id}`,
  }));

  const isAssessmentMaterial = (type: string, subcategory?: string | null) => {
    if (type === "soal" || type === "contoh_soal" || type === "pembahasan_soal") return true;
    if (subcategory && ["kuis", "kbf", "uts", "uas", "tutorial"].includes(subcategory)) return true;
    return false;
  };

  const mappedManual = manualMaterials.map((m) => {
    const isAssessment = isAssessmentMaterial(m.type, m.subcategory);
    let docCategory: "materi" | "soal" | "solusi" = "materi";
    if (m.type === "contoh_soal" || m.type === "soal") docCategory = "soal";
    else if (m.type === "pembahasan_soal") docCategory = "solusi";
    else if (isAssessment) docCategory = "soal";
    const tabGroup = isAssessment ? ("bank_soal" as const) : ("pdf" as const);
    const fileSizeLabel = isAssessment ? m.type === "pembahasan_soal" ? "Pembahasan Soal" : "Lembar Soal" : "Berkas PDF ITB";
    return {
      id: m.id, courseId: id, title: studyText(locale, sanitizeMaterialTitle(m.title), m.translations, "title"), kind: "pdf" as const, docCategory, tabGroup, subcategory: m.subcategory, year: m.year,
      fileSize: fileSizeLabel, completed: completedMaterialIds.has(m.id), isPastYear: Boolean(m.year), isPreview: true, url: storage.getUrl(m.fileUrl),
      thumbnailUrl: m.thumbnailUrl ? storage.getUrl(m.thumbnailUrl) : m.fileUrl ? `/api/courses/${id}/material/${m.id}/thumbnail` : undefined,
      chapterIds: m.chapterIds as string[], href: `/courses/${id}/material/${m.id}`,
    };
  });

  const mappedWeb = webMaterials.filter((m) => !canonicalMappedChapterIds.has(m.chapterId)).map((m) => ({
    id: m.id, courseId: id, title: studyText(locale, sanitizeMaterialTitle(m.title), m.translations, "title"), kind: "article" as const, docCategory: "materi" as const, tabGroup: "materi" as const,
    fileSize: undefined, completed: completedMaterialIds.has(m.id), isPastYear: false, isPreview: true,
    thumbnailUrl: m.thumbnailUrl ? storage.getUrl(m.thumbnailUrl) : undefined, chapterId: m.chapterId, chapterIds: m.chapterId ? [m.chapterId] : [], href: `/courses/${id}/material/${m.id}`,
  }));

  const freeQuizIds = new Set(
    courseQuizzes
      .filter((quiz) => isFreeQuizTemplate(quiz, freeChapterIds))
      .map((q) => q.id)
  );

  const mappedQuizzes = courseQuizzes.map((q) => {
    let qCount = 10;
    let quizChapterIds: string[] = [];
    try {
      const rules = typeof q.selectionRules === "string" ? JSON.parse(q.selectionRules) : q.selectionRules;
      if (rules?.count) qCount = Number(rules.count);
      quizChapterIds = extractFreeQuizChapterScope(q.selectionRules) ?? [];
    } catch {}
    const isFree = freeQuizIds.has(q.id);
    return {
      id: q.id,
      courseId: id,
      title: localizedAssessmentTitle(q.title, q.titleEn, locale),
      kind: "quiz" as const,
      docCategory: "soal" as const,
      tabGroup: "bank_soal" as const,
      subcategory: "kuis",
      fileSize: `${qCount} Soal \u00b7 Kuis Interaktif`,
      completed: completedQuizIds.has(q.id),
      isPastYear: false,
      isPreview: isFree,
      canOpen: Boolean(studentAccess && canAccessStudentQuizTemplate(studentAccess.policy, q)),
      chapterIds: quizChapterIds,
      href: `/courses/${id}/quiz/${q.id}`,
    };
  });

  const mappedTryouts = courseTryouts.map((t) => {
    let duration = 90;
    try {
      const parsed = typeof t.settings === "string" ? JSON.parse(t.settings) : t.settings;
      if (parsed?.timeLimitMinutes) duration = parsed.timeLimitMinutes;
    } catch {}
    return { id: t.id, courseId: id, title: localizedAssessmentTitle(t.title, t.titleEn, locale), kind: "tryout" as const, docCategory: "soal" as const, tabGroup: "bank_soal" as const, subcategory: "tryout", fileSize: `${duration} Menit \u00b7 Tryout Ujian`, completed: false, isPastYear: false, isPreview: false, chapterIds: [], href: `/courses/${id}/tryout/${t.id}` };
  });

  const mappedSolutions = solutionCollections.map((collection) => ({
    id: collection.id,
    courseId: id,
    title: collection.title,
    kind: "solution_collection" as const,
    docCategory: "solusi" as const,
    tabGroup: "bank_soal" as const,
    source: "canonical-solution-collection",
    completed: false,
    isPastYear: false,
    isPreview: false,
    chapterId: collection.chapterId,
    chapterIds: [collection.chapterId, collection.legacyChapterId].filter((chapterId): chapterId is string => Boolean(chapterId)),
    href: `/courses/${encodeURIComponent(id)}/solutions/${encodeURIComponent(collection.id)}`,
  }));

  const allMaterials = [...mappedSolutions, ...mappedCanonical, ...mappedCanonicalDiktats, ...mappedDiktats, ...mappedDb, ...mappedWeb, ...mappedManual, ...mappedQuizzes, ...mappedTryouts];
  const hasFullContentAccess = Boolean(studentAccess?.hasFullContentAccess);
  const materialsWithLockState = allMaterials.map((material) => {
    const materialChapterIds = [
      ...("chapterIds" in material && Array.isArray(material.chapterIds) ? material.chapterIds : []),
      ...("chapterId" in material && typeof material.chapterId === "string" ? [material.chapterId] : []),
    ];
    const isFreeChapterContent = isFreeChapterScoped(materialChapterIds, freeChapterIds);
    // PDF materials (materi PDF, bank soal ITB / lembar soal tutorial / ujian), qualifying free quizzes,
    // and all first-chapter materials (artikel, diktat, kuis) are free
    const isFreeContent = Boolean(studentAccess) && (
      (material.kind === "pdf" && material.docCategory !== "diktat") ||
      (material.kind === "quiz" && freeQuizIds.has(material.id)) ||
      isFreeChapterContent
    );
    const locked = !hasFullContentAccess && !isFreeContent;
    return {
      ...material,
      locked,
    };
  });
  const lockedMaterialCount = materialsWithLockState.filter((m) => m.locked).length;

  return {
    hasFullContentAccess,
    isFreeAccess,
    accessTier: studentAccess?.hasFullContentAccess ? "standard" as const : studentAccess?.tier,
    materialsWithLockState,
    courseChapters,
    lockedMaterialCount,
  };
}
