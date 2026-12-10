"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { recordAuthorizedGlobalDisclosures } from "@/lib/gamification/question-exposure";
import {
  courses,
  chapters,
  mataKuliah,
  bab,
  sumberMateri,
  courseMaterials,
  quizTemplates,
  studentQuizAttempts,
  quizAiInsights,
  aiQuestionBank,
} from "@/db/schema";
import { assertAdmin } from "@/lib/auth/admin-guards";
import { z } from "zod";
import { eq, asc, desc, inArray, and, or, sql } from "drizzle-orm";
import { randomUUID } from "crypto";
import { inspectDemoSelection, writeDemoSelection, revalidateDemoSelection } from "@/lib/demo/course-selection";
import { storage } from "@/lib/storage";
import { isSafeKey, joinKey, slugifySegment } from "@/lib/storage/keys";
import { generateAndSavePdfThumbnail } from "@/lib/thumbnail";
import {
  isValidSubcategory,
  type CourseMaterialCategory,
  type CourseMaterialSubcategory,
  type MaterialLevel1Category,
} from "@/lib/course-materials";
import {
  archiveChapterWithLegacyDeletion,
  archiveCourseWithLegacyDeletion,
  reorderChaptersWithCanonicalProjection,
  saveChapterWithCanonicalProjection,
  saveCourseWithCanonicalProjection,
} from "@/lib/academic/course-canonical-sync";
import { PREMIUM_PRICING, parseCoursePricingInput, type CoursePricing } from "@/lib/student/course-pricing";
import { getDemoCourseEligibility } from "@/app/(marketing)/demo/demo-data";
import { courseChapterRevision } from "@/lib/academic/course-chapter-revision";
import { revalidateChapterPaths } from "@/lib/academic/revalidate-chapter-paths";
import { catalogTranslationsSchema, documentTranslationsSchema, type StudyTranslations } from "@/lib/study/presentation";
import { isTextDocumentSource, writeCourseTextDocument, writeCourseDocumentTranslation } from "@/lib/academic/course-text-document";
import { resolveCourseIdentity } from "@/lib/admin/course-identity";
import { courseSaveErrors } from "./save-errors";

export async function getCourses() {
  await assertAdmin();
  const [canonicalCourses, legacyList] = await Promise.all([
    db
      .select()
      .from(mataKuliah)
      .where(eq(mataKuliah.status, "active"))
      .orderBy(asc(mataKuliah.title)),
    db.select().from(courses).orderBy(asc(courses.title)),
  ]);
  const legacyMap = new Map(legacyList.map((c) => [c.id, c]));

  if (canonicalCourses.length > 0) {
    return canonicalCourses.map((mk) => {
      const legacy = legacyMap.get(mk.legacyCourseId ?? "") || legacyMap.get(mk.id);
      return {
        id: mk.id,
        title: mk.title,
        category: legacy?.category ?? "Umum",
        pricing: { category: mk.pricingCategory, startsAt: mk.freeStartsAt, endsAt: mk.freeEndsAt },
        description: legacy?.description ?? null,
        status: mk.status,
        createdAt: mk.createdAt,
        updatedAt: mk.updatedAt,
      };
    });
  }

  return legacyList.map((course) => ({ ...course, pricing: PREMIUM_PRICING }));
}

export async function getCoursesWithStats() {
  await assertAdmin();

  const [canonicalCourses, babCounts, materialCounts, quizCounts, legacyList] = await Promise.all([
    db.select().from(mataKuliah).where(eq(mataKuliah.status, "active")).orderBy(asc(mataKuliah.title)),
    db
      .select({ courseId: bab.mataKuliahId, count: sql<number>`count(*)` })
      .from(bab)
      .where(eq(bab.status, "active"))
      .groupBy(bab.mataKuliahId),
    db
      .select({ courseId: courseMaterials.courseId, count: sql<number>`count(*)` })
      .from(courseMaterials)
      .groupBy(courseMaterials.courseId),
    db
      .select({ courseId: quizTemplates.courseId, count: sql<number>`count(*)` })
      .from(quizTemplates)
      .groupBy(quizTemplates.courseId),
    db.select().from(courses).orderBy(asc(courses.title)),
  ]);

  const chapterCountMap: Record<string, number> = {};
  for (const ch of babCounts) {
    if (ch.courseId) chapterCountMap[ch.courseId] = Number(ch.count) || 0;
  }

  const materialCountMap: Record<string, number> = {};
  for (const m of materialCounts) {
    if (m.courseId) materialCountMap[m.courseId] = Number(m.count) || 0;
  }

  const quizCountMap: Record<string, number> = {};
  for (const q of quizCounts) {
    if (q.courseId) quizCountMap[q.courseId] = Number(q.count) || 0;
  }

  const legacyMap = new Map(legacyList.map((c) => [c.id, c]));

  if (canonicalCourses.length > 0) {
    return canonicalCourses.map((mk) => {
      const legacy = legacyMap.get(mk.legacyCourseId ?? "") || legacyMap.get(mk.id);
      const legacyId = mk.legacyCourseId ?? mk.id;
      return {
        id: mk.id,
        title: mk.title,
        category: legacy?.category ?? "Umum",
        pricing: { category: mk.pricingCategory, startsAt: mk.freeStartsAt, endsAt: mk.freeEndsAt },
        description: legacy?.description ?? null,
        status: mk.status,
        createdAt: mk.createdAt,
        updatedAt: mk.updatedAt,
        chapterCount: chapterCountMap[mk.id] || 0,
        materialCount: (materialCountMap[mk.id] || 0) + (materialCountMap[legacyId] && legacyId !== mk.id ? materialCountMap[legacyId] : 0),
        quizCount: (quizCountMap[mk.id] || 0) + (quizCountMap[legacyId] && legacyId !== mk.id ? quizCountMap[legacyId] : 0),
      };
    });
  }

  const legacyChapterCounts = await db
    .select({ courseId: chapters.courseId, count: sql<number>`count(*)` })
    .from(chapters)
    .groupBy(chapters.courseId);
  const legacyChapterCountMap: Record<string, number> = {};
  for (const ch of legacyChapterCounts) {
    if (ch.courseId) legacyChapterCountMap[ch.courseId] = Number(ch.count) || 0;
  }

  return legacyList.map((c) => ({
    ...c,
    pricing: PREMIUM_PRICING,
    chapterCount: legacyChapterCountMap[c.id] || 0,
    materialCount: materialCountMap[c.id] || 0,
    quizCount: quizCountMap[c.id] || 0,
  }));
}

import { allowedCategories, type Category } from "./constants";
export type { Category } from "./constants";

export async function saveCourse(
  id: string,
  title: string,
  category: string,
  description: string | null,
  isNew: boolean,
  pricing?: CoursePricing,
  translations?: StudyTranslations<"title" | "description"> | null,
) {
  const { user: admin } = await assertAdmin();

  const cleanId = id.trim().toLowerCase();
  const cleanTitle = title.trim();
  const cleanCategory = category.trim();
  const cleanDesc = description?.trim() || null;

  if (!cleanId || !/^[a-z0-9-]+$/.test(cleanId)) {
    return { success: false, error: courseSaveErrors.invalidSlug };
  }
  if (!cleanTitle) {
    return { success: false, error: courseSaveErrors.missingTitle };
  }
  if (!cleanCategory) {
    return { success: false, error: courseSaveErrors.missingCategory };
  }
  // Canonical-only records have no stored legacy category; loaders display Umum.
  const [canonicalOnly] = !isNew
    ? await db.select({ id: mataKuliah.id }).from(mataKuliah)
        .leftJoin(courses, or(eq(courses.id, mataKuliah.legacyCourseId), eq(courses.id, mataKuliah.id)))
        .where(and(eq(mataKuliah.id, cleanId), sql`${courses.id} IS NULL`)).limit(1)
    : [];
  if (canonicalOnly && (cleanCategory !== "Umum" || cleanDesc)) {
    return { success: false, error: courseSaveErrors.lockedMetadata };
  }
  if (!(allowedCategories as readonly string[]).includes(cleanCategory) && !(canonicalOnly && cleanCategory === "Umum")) {
    return { success: false, error: courseSaveErrors.invalidCategory };
  }

  let validatedPricing: CoursePricing | undefined;
  if (pricing !== undefined) {
    try {
      validatedPricing = parseCoursePricingInput(pricing);
    } catch {
      return { success: false, error: courseSaveErrors.invalidPricing };
    }
  }

  try {
    await saveCourseWithCanonicalProjection({
      id: cleanId,
      title: cleanTitle,
      category: cleanCategory as Category | "Umum",
      description: cleanDesc,
      isNew,
      pricing: validatedPricing,
      translations: catalogTranslationsSchema.parse(translations),
      actorId: admin.id,
    });

    revalidatePath("/admin/courses");
    revalidatePath(`/admin/courses/${cleanId}`);
    revalidatePath("/courses");
    revalidatePath(`/courses/${cleanId}`);
    revalidatePath("/dashboard");
    return { success: true };
  } catch (err: any) {
    console.error("Failed to save course:", err);
    if (err instanceof Error && err.message === "COURSE_ALREADY_EXISTS") {
      return { success: false, error: courseSaveErrors.alreadyExists };
    }
    return { success: false, error: courseSaveErrors.saveFailed };
  }
}

export async function deleteCourse(id: string) {
  const { user: admin } = await assertAdmin();

  try {
    await archiveCourseWithLegacyDeletion(id, admin.id);

    revalidatePath("/admin/courses");
    revalidatePath("/courses");
    revalidatePath(`/courses/${id}`);
    revalidatePath("/dashboard");
    return { success: true };
  } catch (err: any) {
    console.error("Failed to delete course:", err);
    return { success: false, error: "Gagal menghapus mata kuliah. Pastikan tidak ada data terkait." };
  }
}

/**
 * Selects the one public demo course after checking every published asset that
 * the demo shell needs. The clear and set operations share one transaction so
 * the partial unique index on mata_kuliah.is_demo cannot leave two selections.
 */
export async function setDemoCourse(courseId: string, enabled: boolean) {
  await assertAdmin();

  const selection = await inspectDemoSelection(courseId, enabled);
  if (!selection.success) return selection;
  try {
    await db.transaction(tx => writeDemoSelection(tx, selection.canonicalId, enabled));
    revalidateDemoSelection(selection.canonicalId);
    return { success: true, isDemo: enabled };
  } catch (error) {
    console.error("Failed to update demo course selection:", error);
    return {
      success: false,
      error: "Pilihan demo tidak dapat diperbarui. Muat ulang halaman dan coba lagi.",
    };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Detailed Course Hub Server Action
// ─────────────────────────────────────────────────────────────────────────────

/** Loads the course projection needed by settings without the course hub lists. */
export async function getCourseSettingsData(courseId: string) {
  await assertAdmin();

  const cleanCourseId = courseId.trim().toLowerCase();
  const canonicalCourse = await db
      .select({ id: mataKuliah.id, legacyCourseId: mataKuliah.legacyCourseId, title: mataKuliah.title, translations: mataKuliah.translations, isDemo: mataKuliah.isDemo, pricingCategory: mataKuliah.pricingCategory, freeStartsAt: mataKuliah.freeStartsAt, freeEndsAt: mataKuliah.freeEndsAt })
      .from(mataKuliah)
      .where(and(eq(mataKuliah.status, "active"), or(eq(mataKuliah.id, cleanCourseId), eq(mataKuliah.legacyCourseId, cleanCourseId))))
      .limit(1)
      .then((rows) => rows[0] ?? null);
  const [legacyCourse, demoEligibility] = await Promise.all([
    db
      .select({ id: courses.id, title: courses.title, translations: courses.translations, category: courses.category, description: courses.description })
      .from(courses)
      .where(eq(courses.id, canonicalCourse?.legacyCourseId ?? canonicalCourse?.id ?? cleanCourseId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    canonicalCourse ? getDemoCourseEligibility(canonicalCourse.id) : Promise.resolve(null),
  ]);

  if (!canonicalCourse && !legacyCourse) return null;

  return {
    id: canonicalCourse?.id ?? legacyCourse!.id,
    title: canonicalCourse?.title ?? legacyCourse!.title,
    translations: canonicalCourse?.translations ?? legacyCourse?.translations ?? null,
    category: legacyCourse?.category ?? "Umum",
    description: legacyCourse?.description ?? null,
    isDemo: canonicalCourse?.isDemo ?? false,
    pricing: canonicalCourse ? { category: canonicalCourse.pricingCategory, startsAt: canonicalCourse.freeStartsAt, endsAt: canonicalCourse.freeEndsAt } : PREMIUM_PRICING,
    demoEligibility,
  };
}

export interface CourseDetailQueryOptions {
  includeChapters?: boolean;
  includeMaterials?: boolean;
  includeQuizzes?: boolean;
  includeQuestions?: boolean;
  includeQuestionCount?: boolean;
  includeDemoEligibility?: boolean;
}

/**
 * Retrieves course detail data including optional chapters, materials, quiz templates, and active question bank records.
 *
 * @param courseId - The course identifier (canonical or legacy).
 * @param includeQuestionsOrOptions - Legacy boolean for `includeQuestions`, or fine-grained section flags.
 * @returns The structured course detail dataset, or null if the course does not exist.
 */
export async function getCourseDetailData(
  courseId: string,
  includeQuestionsOrOptions: boolean | CourseDetailQueryOptions = false,
) {
  const { user } = await assertAdmin();

  const opts: Required<CourseDetailQueryOptions> =
    typeof includeQuestionsOrOptions === "boolean"
      ? {
          includeChapters: true,
          includeMaterials: true,
          includeQuizzes: true,
          includeQuestions: includeQuestionsOrOptions,
          includeQuestionCount: true,
          includeDemoEligibility: true,
        }
      : {
          includeChapters: includeQuestionsOrOptions.includeChapters ?? true,
          includeMaterials: includeQuestionsOrOptions.includeMaterials ?? true,
          includeQuizzes: includeQuestionsOrOptions.includeQuizzes ?? true,
          includeQuestions: includeQuestionsOrOptions.includeQuestions ?? false,
          includeQuestionCount: includeQuestionsOrOptions.includeQuestionCount ?? (includeQuestionsOrOptions.includeQuestions ?? true),
          includeDemoEligibility: includeQuestionsOrOptions.includeDemoEligibility ?? true,
        };

  const cleanCourseId = courseId.trim().toLowerCase();
  const [identity, canonicalCourse, directLegacyCourse] = await Promise.all([
    resolveCourseIdentity(cleanCourseId),
    db
      .select()
      .from(mataKuliah)
      .where(and(eq(mataKuliah.status, "active"), or(eq(mataKuliah.id, cleanCourseId), eq(mataKuliah.legacyCourseId, cleanCourseId))))
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select()
      .from(courses)
      .where(eq(courses.id, cleanCourseId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);
  if (!identity) return null;

  const legacyCourse = canonicalCourse?.legacyCourseId && canonicalCourse.legacyCourseId !== cleanCourseId
    ? await db.select().from(courses).where(eq(courses.id, canonicalCourse.legacyCourseId)).limit(1).then((rows) => rows[0] ?? null)
    : directLegacyCourse;

  if (!canonicalCourse && !legacyCourse) {
    return null;
  }

  const course = {
    id: canonicalCourse?.id ?? legacyCourse!.id,
    title: canonicalCourse?.title ?? legacyCourse!.title,
    category: legacyCourse?.category ?? "Umum",
    description: legacyCourse?.description ?? null,
    status: canonicalCourse?.status ?? (legacyCourse as { status?: string } | null)?.status ?? "active",
    isDemo: canonicalCourse?.isDemo ?? false,
    createdAt: canonicalCourse?.createdAt ?? (legacyCourse as { createdAt?: Date } | null)?.createdAt ?? new Date(),
    updatedAt: canonicalCourse?.updatedAt ?? (legacyCourse as { updatedAt?: Date } | null)?.updatedAt ?? new Date(),
  };

  const canonicalCourseId = canonicalCourse?.id ?? cleanCourseId;
  const legacyCourseId = canonicalCourse?.legacyCourseId ?? legacyCourse?.id ?? cleanCourseId;

  const [demoEligibility, allBab, legacyChapters, materialsList, quizTemplatesList, rawQuestions, questionCount] = await Promise.all([
    opts.includeDemoEligibility && canonicalCourse
      ? getDemoCourseEligibility(canonicalCourse.id)
      : Promise.resolve(null),
    opts.includeChapters
      ? db
          .select()
          .from(bab)
          .where(eq(bab.mataKuliahId, canonicalCourseId))
          .orderBy(asc(bab.orderIndex))
      : Promise.resolve([]),
    opts.includeChapters
      ? db
          .select()
          .from(chapters)
          .where(or(eq(chapters.courseId, canonicalCourseId), eq(chapters.courseId, legacyCourseId)))
          .orderBy(asc(chapters.orderIndex))
      : Promise.resolve([]),
    opts.includeMaterials
      ? db
          .select()
          .from(courseMaterials)
          .where(or(eq(courseMaterials.courseId, canonicalCourseId), eq(courseMaterials.courseId, legacyCourseId)))
          .orderBy(desc(courseMaterials.createdAt))
      : Promise.resolve([]),
    opts.includeQuizzes
      ? db
          .select()
          .from(quizTemplates)
          .where(or(eq(quizTemplates.courseId, canonicalCourseId), eq(quizTemplates.courseId, legacyCourseId)))
          .orderBy(desc(quizTemplates.createdAt))
      : Promise.resolve([]),
    opts.includeQuestions
      ? db
          .select()
          .from(aiQuestionBank)
          .where(
            and(
              or(eq(aiQuestionBank.courseId, canonicalCourseId), eq(aiQuestionBank.courseId, legacyCourseId)),
              sql`${aiQuestionBank.status} != 'retired'`
            )
          )
          .orderBy(desc(aiQuestionBank.createdAt))
      : Promise.resolve([]),
    !opts.includeQuestions && opts.includeQuestionCount
      ? db
          .select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(aiQuestionBank)
          .where(
            and(
              or(eq(aiQuestionBank.courseId, canonicalCourseId), eq(aiQuestionBank.courseId, legacyCourseId)),
              sql`${aiQuestionBank.status} != 'retired'`
            )
          )
          .then((rows) => rows[0]?.count ?? 0)
      : Promise.resolve(0),
  ]);
  const babList = allBab.filter((chapter) => chapter.status === "active");
  const representedLegacyIds = new Set(allBab.flatMap((chapter) => chapter.legacyChapterId ? [chapter.id, chapter.legacyChapterId] : [chapter.id]));
  const unprojectedLegacy = legacyChapters.filter((chapter) => !representedLegacyIds.has(chapter.id));

  // Map chapters from canonical bab if available, preserving legacy descriptions
  let chaptersList: Array<{
    id: string;
    courseId: string;
    title: string;
    translations?: StudyTranslations<"title" | "description"> | null;
    orderIndex: number;
    description: string | null;
    status: string;
    createdAt?: Date;
    updatedAt?: Date;
    legacyChapterId?: string | null;
  }>;

  if (babList.length > 0) {
    const legacyMap = new Map(legacyChapters.map((lc) => [lc.id, lc]));
    chaptersList = [...babList.map((b) => {
      const legacy = legacyMap.get(b.legacyChapterId ?? "") || legacyMap.get(b.id);
      return {
        id: b.id,
        courseId: canonicalCourseId,
        title: b.title,
        translations: b.translations ?? legacy?.translations,
        orderIndex: b.orderIndex,
        description: legacy?.description ?? null,
        status: b.status,
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
        legacyChapterId: b.legacyChapterId ?? null,
      };
    }), ...unprojectedLegacy.map((ch) => ({
      id: ch.id, courseId: canonicalCourseId, title: ch.title, orderIndex: ch.orderIndex,
      description: ch.description, translations: ch.translations, status: ch.status, createdAt: ch.createdAt,
      updatedAt: ch.updatedAt, legacyChapterId: ch.id,
    }))];
    chaptersList.sort((a, b) => a.orderIndex - b.orderIndex || a.id.localeCompare(b.id));
  } else {
    chaptersList = unprojectedLegacy.map((ch) => ({
      id: ch.id,
      courseId: canonicalCourseId,
      title: ch.title,
      orderIndex: ch.orderIndex,
      description: ch.description, translations: ch.translations,
      status: ch.status,
      createdAt: ch.createdAt,
      updatedAt: ch.updatedAt,
      legacyChapterId: ch.id,
    }));
  }

  // Aggregate quiz attempts & AI insights for quizzes in this course
  const quizIds = quizTemplatesList.map((q) => q.id);

  let attemptsData: Array<{ templateId: string; score: number | null; status: string }> = [];
  let insightsMap: Record<string, { id: string; createdAt: Date }> = {};

  if (quizIds.length > 0) {
    const [fetchedAttempts, insights] = await Promise.all([
      db
        .select({
          templateId: studentQuizAttempts.templateId,
          score: studentQuizAttempts.score,
          status: studentQuizAttempts.status,
        })
        .from(studentQuizAttempts)
        .where(inArray(studentQuizAttempts.templateId, quizIds)),
      db
        .select({
          id: quizAiInsights.id,
          templateId: quizAiInsights.templateId,
          createdAt: quizAiInsights.createdAt,
        })
        .from(quizAiInsights)
        .where(inArray(quizAiInsights.templateId, quizIds)),
    ]);
    attemptsData = fetchedAttempts;

    for (const ins of insights) {
      if (ins.templateId) {
        insightsMap[ins.templateId] = {
          id: ins.id,
          createdAt: ins.createdAt,
        };
      }
    }
  }

  // Calculate per-quiz metrics
  const quizzesWithMetrics = quizTemplatesList.map((tpl) => {
    const tplAttempts = attemptsData.filter((a) => a.templateId === tpl.id && a.status === "completed");
    const totalAttempts = tplAttempts.length;
    const scores = tplAttempts.map((a) => a.score ?? 0);
    const avgScore = totalAttempts > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / totalAttempts) : 0;
    const passCount = scores.filter((s) => s >= 70).length;
    const passRate = totalAttempts > 0 ? Math.round((passCount / totalAttempts) * 100) : 0;

    return {
      ...tpl,
      totalAttempts,
      avgScore,
      passRate,
      lastAiInsight: insightsMap[tpl.id] || null,
    };
  });

  // Calculate overall course metrics
  const completedAttempts = attemptsData.filter((a) => a.status === "completed");
  const totalCompletedAttempts = completedAttempts.length;
  const allScores = completedAttempts.map((a) => a.score ?? 0);
  const overallAvgScore = totalCompletedAttempts > 0 ? Math.round(allScores.reduce((a, b) => a + b, 0) / totalCompletedAttempts) : 0;
  const overallPassRate = totalCompletedAttempts > 0 ? Math.round((allScores.filter((s) => s >= 70).length / totalCompletedAttempts) * 100) : 0;

  if (opts.includeQuestions) await db.transaction(tx => recordAuthorizedGlobalDisclosures(tx, { userId: user.id, questions: rawQuestions.map(q => ({ questionId: q.id, courseId: q.courseId })), requestId: randomUUID() }));
  return {
    course: {
      ...course,
      demoEligibility,
    },
    chapters: chaptersList,
    chapterEdit: canonicalCourse ? {
      revision: courseChapterRevision(canonicalCourse.id, canonicalCourse.legacyCourseId, allBab, legacyChapters),
      allowsDescription: Boolean(legacyCourse),
    } : null,
    materials: materialsList,
    quizzes: quizzesWithMetrics,
    questions: opts.includeQuestions ? rawQuestions : [],
    stats: {
      totalChapters: chaptersList.length,
      totalMaterials: materialsList.length,
      totalQuizzes: quizTemplatesList.length,
      totalQuestions: opts.includeQuestions ? rawQuestions.length : questionCount,
      totalAttempts: totalCompletedAttempts,
      avgScore: overallAvgScore,
      passRate: overallPassRate,
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Chapter Management Server Actions
// ─────────────────────────────────────────────────────────────────────────────

export async function getCourseChapters(courseId: string) {
  await assertAdmin();
  const cleanCourseId = courseId.trim().toLowerCase();

  const [mk] = await db
    .select({ id: mataKuliah.id })
    .from(mataKuliah)
    .where(or(eq(mataKuliah.id, cleanCourseId), eq(mataKuliah.legacyCourseId, cleanCourseId)))
    .limit(1);

  const targetId = mk?.id ?? cleanCourseId;

  const babList = await db
    .select()
    .from(bab)
    .where(and(eq(bab.mataKuliahId, targetId), eq(bab.status, "active")))
    .orderBy(asc(bab.orderIndex));

  if (babList.length > 0) {
    return babList.map((b) => ({
      id: b.id,
      courseId: targetId,
      title: b.title,
      orderIndex: b.orderIndex,
      description: null,
      status: b.status,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
    }));
  }

  return db
    .select()
    .from(chapters)
    .where(eq(chapters.courseId, cleanCourseId))
    .orderBy(asc(chapters.orderIndex));
}

export async function getAllChapters() {
  await assertAdmin();
  const babList = await db
    .select()
    .from(bab)
    .where(eq(bab.status, "active"))
    .orderBy(asc(bab.orderIndex));

  if (babList.length > 0) {
    return babList.map((b) => ({
      id: b.id,
      courseId: b.mataKuliahId,
      title: b.title,
      orderIndex: b.orderIndex,
      description: null,
      status: b.status,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
    }));
  }

  return db
    .select()
    .from(chapters)
    .orderBy(asc(chapters.orderIndex));
}

export async function saveChapter(
  id: string | null,
  courseId: string,
  title: string,
  orderIndex: number,
  description?: string | null,
  translations?: StudyTranslations<"title" | "description"> | null,
) {
  const { user: admin } = await assertAdmin();

  const cleanTitle = title.trim();
  const cleanDesc = description?.trim() || null;

  if (!cleanTitle) {
    return { success: false, error: "Judul bab tidak boleh kosong" };
  }

  try {
    const identity = await resolveCourseIdentity(courseId);
    if (!identity) throw new Error("COURSE_IDENTITY_AMBIGUOUS");
    const result = await saveChapterWithCanonicalProjection({
      id,
      courseId,
      title: cleanTitle,
      orderIndex,
      description: cleanDesc,
      translations: catalogTranslationsSchema.parse(translations),
      actorId: admin.id,
      append: !id,
    });

    revalidateChapterPaths(identity.allIds);
    return {
      success: true,
      chapter: id
        ? undefined
        : { id: result.id, courseId, title: cleanTitle, orderIndex: result.orderIndex, description: cleanDesc },
    };
  } catch (err: any) {
    console.error("Failed to save chapter:", err);
    if (err?.message === "CHAPTER_PROJECTION_UNAVAILABLE") {
      return { success: false, error: "Deskripsi bab belum didukung untuk mata kuliah ini.", code: "CHAPTER_DESCRIPTION_UNAVAILABLE" };
    }
    return { success: false, error: "Gagal menyimpan bab" };
  }
}

export async function deleteChapter(id: string) {
  const { user: admin } = await assertAdmin();

  try {
    const result = await archiveChapterWithLegacyDeletion(id, admin.id);
    revalidateChapterPaths([result.courseId, ...(result.legacyCourseId ? [result.legacyCourseId] : [])]);
    return { success: true };
  } catch (err: any) {
    console.error("Failed to delete chapter:", err);
    return { success: false, error: "Gagal menghapus bab. Pastikan tidak ada data terkait." };
  }
}

export async function reorderChapters(courseId: string, chapterIds: string[]) {
  const { user: admin } = await assertAdmin();

  if (!courseId || !Array.isArray(chapterIds)) {
    return { success: false, error: "Data urutan bab tidak valid" };
  }

  try {
    const identity = await resolveCourseIdentity(courseId);
    if (!identity) throw new Error("COURSE_IDENTITY_AMBIGUOUS");
    await reorderChaptersWithCanonicalProjection(courseId, chapterIds, admin.id);

    revalidateChapterPaths(identity.allIds);
    return { success: true };
  } catch (err: any) {
    console.error("Failed to reorder chapters:", err);
    return { success: false, error: "Gagal memperbarui urutan bab" };
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// PDF Course Materials Server Actions
// ─────────────────────────────────────────────────────────────────────────────

export async function getUploadedMaterials(courseId?: string) {
  await assertAdmin();
  
  if (courseId) {
    return db
      .select()
      .from(courseMaterials)
      .where(eq(courseMaterials.courseId, courseId))
      .orderBy(desc(courseMaterials.createdAt));
  } else {
    return db
      .select()
      .from(courseMaterials)
      .orderBy(desc(courseMaterials.createdAt));
  }
}

export async function saveCourseMaterial(
  courseId: string,
  title: string,
  type: CourseMaterialCategory,
  chapterIds: string[],
  fileKey: string,
  subcategory?: CourseMaterialSubcategory | null,
  year?: number | null,
  _checksum?: string | null
) {
  const { user } = await assertAdmin();

  const cleanCourseId = typeof courseId === "string" ? courseId.trim() : "";
  const cleanTitle = typeof title === "string" ? title.trim() : "";
  const cleanFileKey = typeof fileKey === "string" ? fileKey.trim() : "";
  const cleanSubcategory = typeof subcategory === "string" && subcategory.trim() ? subcategory.trim() as CourseMaterialSubcategory : null;
  const cleanYear = typeof year === "number" && !isNaN(year) && year >= 1900 && year <= 2100 ? Math.floor(year) : null;

  const validTypes = ["materi", "soal", "pembahasan_soal", "materi_kelas", "contoh_soal"];
  const courseMaterialsPrefix = joinKey(
    "courses",
    slugifySegment(cleanCourseId),
    "materials"
  );

  if (
    !cleanCourseId ||
    !cleanTitle ||
    !validTypes.includes(type) ||
    !Array.isArray(chapterIds) ||
    chapterIds.length === 0 ||
    chapterIds.some((chapterId) => typeof chapterId !== "string" || !chapterId.trim()) ||
    !cleanFileKey
  ) {
    return { success: false, error: "Semua field wajib diisi" };
  }

  if (cleanSubcategory && !isValidSubcategory(type, cleanSubcategory)) {
    return { success: false, error: "Sub-kategori tidak sesuai dengan kategori yang dipilih" };
  }

  if (
    !isSafeKey(cleanFileKey) ||
    !cleanFileKey.startsWith(`${courseMaterialsPrefix}/`) ||
    !cleanFileKey.toLowerCase().endsWith(".pdf")
  ) {
    return { success: false, error: "Key file PDF tidak valid untuk mata kuliah ini" };
  }

  try {
    const materialId = randomUUID();

    await db.insert(courseMaterials).values({
      id: materialId,
      courseId: cleanCourseId,
      title: cleanTitle,
      type,
      subcategory: cleanSubcategory,
      year: cleanYear,
      fileUrl: cleanFileKey,
      thumbnailUrl: null,
      chapterIds,
    });

    // Enqueue after the row exists so the thumbnail worker never observes
    // MATERIAL_NOT_READY. Thumbnail failure must not block the document row.
    await generateAndSavePdfThumbnail({
      courseSlug: cleanCourseId,
      materialId,
      fileKey: cleanFileKey,
    }).catch((err) => {
      console.warn(`[saveCourseMaterial] Failed to enqueue thumbnail for ${materialId}:`, err);
      return null;
    });

    // Dual-write projection to canonical sumberMateri
    try {
      const [canonicalCourse] = await db
        .select({ id: mataKuliah.id })
        .from(mataKuliah)
        .where(or(eq(mataKuliah.id, cleanCourseId), eq(mataKuliah.legacyCourseId, cleanCourseId)))
        .limit(1);

      const firstChapterId = chapterIds[0];
      const [canonicalBab] = firstChapterId
        ? await db
            .select({ id: bab.id })
            .from(bab)
            .where(or(eq(bab.id, firstChapterId), eq(bab.legacyChapterId, firstChapterId)))
            .limit(1)
        : [null];

      const canonicalCourseId = canonicalCourse?.id ?? cleanCourseId;
      const canonicalBabId = canonicalBab?.id ?? null;

      await db
        .insert(sumberMateri)
        .values({
          id: `sm-legacy-${materialId}`,
          mataKuliahId: canonicalCourseId,
          babId: canonicalBabId,
          sourceType: "pdf",
          title: cleanTitle,
          canonicalUriOrR2Key: cleanFileKey,
          version: 1,
          checksum: cleanFileKey,
          status: "active",
          creatorId: user.id,
        })
        .onConflictDoUpdate({
          target: [sumberMateri.id],
          set: {
            title: cleanTitle,
            canonicalUriOrR2Key: cleanFileKey,
            status: "active",
            updatedAt: new Date(),
          },
        });
    } catch (projectionError) {
      console.warn("Failed to project material to sumberMateri:", projectionError);
    }

    revalidatePath("/admin/courses");
    revalidatePath(`/admin/courses/${cleanCourseId}`);
    revalidatePath(`/courses/${cleanCourseId}/material`);
    return { success: true };
  } catch (err: any) {
    console.error("Failed to save course material:", err);
    await storage.delete(cleanFileKey).catch((cleanupError) => {
      console.error("Failed to clean up uploaded course material:", cleanupError);
    });
    return { success: false, error: err.message || "Gagal menyimpan materi" };
  }
}

export async function deleteCourseMaterial(id: string) {
  await assertAdmin();

  try {
    const [existing] = await db
      .select()
      .from(courseMaterials)
      .where(eq(courseMaterials.id, id))
      .limit(1);

    if (!existing) {
      return { success: false, error: "Materi tidak ditemukan" };
    }

    if (existing.fileUrl) {
      await storage.delete(existing.fileUrl).catch((e) => {
        console.error("Failed to delete from R2:", e);
      });
    }

    if (existing.thumbnailUrl) {
      await storage.delete(existing.thumbnailUrl).catch((e) => {
        console.error("Failed to delete thumbnail from R2:", e);
      });
    }

    await db.delete(courseMaterials).where(eq(courseMaterials.id, id));
    await db.delete(sumberMateri).where(eq(sumberMateri.id, `sm-legacy-${id}`)).catch(() => null);

    revalidatePath("/admin/courses");
    revalidatePath(`/admin/courses/${existing.courseId}`);
    revalidatePath(`/courses/${existing.courseId}/material`);
    return { success: true };
  } catch (err: any) {
    console.error("Failed to delete course material:", err);
    return { success: false, error: err.message || "Gagal menghapus materi" };
  }
}

export async function updateCourseMaterial(
  id: string,
  data: {
    title: string;
    type: CourseMaterialCategory;
    subcategory?: CourseMaterialSubcategory | null;
    year?: number | null;
    chapterIds: string[];
  }
) {
  await assertAdmin();

  const cleanTitle = typeof data.title === "string" ? data.title.trim() : "";
  const cleanType = data.type;
  const cleanSubcategory = typeof data.subcategory === "string" && data.subcategory.trim() ? data.subcategory.trim() as CourseMaterialSubcategory : null;
  const cleanYear = typeof data.year === "number" && !isNaN(data.year) && data.year >= 1900 && data.year <= 2100 ? Math.floor(data.year) : null;
  const chapterIds = Array.isArray(data.chapterIds) ? data.chapterIds : [];

  if (!cleanTitle) {
    return { success: false, error: "Judul materi wajib diisi" };
  }
  if (!chapterIds.length) {
    return { success: false, error: "Pilih minimal satu bab terkait" };
  }

  try {
    const [existing] = await db
      .select()
      .from(courseMaterials)
      .where(eq(courseMaterials.id, id))
      .limit(1);

    if (!existing) {
      return { success: false, error: "Materi tidak ditemukan" };
    }

    await db
      .update(courseMaterials)
      .set({
        title: cleanTitle,
        type: cleanType,
        subcategory: cleanSubcategory,
        year: cleanYear,
        chapterIds,
        updatedAt: new Date(),
      })
      .where(eq(courseMaterials.id, id));

    await db
      .update(sumberMateri)
      .set({
        title: cleanTitle,
        updatedAt: new Date(),
      })
      .where(eq(sumberMateri.id, `sm-legacy-${id}`))
      .catch(() => null);

    revalidatePath("/admin/courses");
    revalidatePath(`/admin/courses/${existing.courseId}`);
    revalidatePath(`/admin/courses/${existing.courseId}/documents`);
    revalidatePath(`/courses/${existing.courseId}/material`);
    return { success: true };
  } catch (err: any) {
    console.error("Failed to update course material:", err);
    return { success: false, error: err.message || "Gagal memperbarui materi" };
  }
}

export async function updateDocumentStatusAction(input: {
  materialId: string;
  source: string;
  status: "draft" | "published";
}) {
  await assertAdmin();
  const { materialId, source, status } = input;
  try {
    if (isTextDocumentSource(source)) {
      await db.transaction(tx => writeCourseTextDocument(tx, { id: materialId, source, allowArticleSlug: true }, { action: "status", status }));
    }
    revalidatePath("/admin/courses");
    return { success: true };
  } catch (err: any) {
    console.error("Failed to update document status:", err);
    return { success: false, error: err.message || "Gagal mengubah status dokumen" };
  }
}

export async function updateArticleContentAction(input: {
  id: string;
  source: string;
  title: string;
  contentMarkdown: string;
  babId?: string | null;
}) {
  await assertAdmin();
  const { id, source, title, contentMarkdown, babId } = input;
  const cleanTitle = title.trim();
  if (!cleanTitle) {
    return { success: false, error: "Judul artikel wajib diisi" };
  }

  try {
    if (isTextDocumentSource(source)) {
      await db.transaction(tx => writeCourseTextDocument(tx, { id, source, allowArticleSlug: true }, {
        action: "content", title: cleanTitle, markdown: contentMarkdown, chapterId: babId || null,
      }));
    }
    revalidatePath("/admin/courses");
    return { success: true };
  } catch (err: any) {
    console.error("Failed to update article content:", err);
    return { success: false, error: err.message || "Gagal menyimpan konten dokumen" };
  }
}

export async function updateDocumentTranslationAction(input: {
  courseSlug: string;
  id: string;
  source: string;
  translations: StudyTranslations<"title" | "contentMarkdown"> | null;
  expectedRevision: string;
}) {
  await assertAdmin();
  const parsed = documentTranslationsSchema.safeParse(input.translations);
  if (!parsed.success || parsed.data === undefined) return { success: false };
  const identity = await resolveCourseIdentity(input.courseSlug);
  if (!identity || identity.status !== "active") return { success: false };

  try {
    const updated = await db.transaction(tx => writeCourseDocumentTranslation(tx, {
      id: input.id, source: input.source, courseIds: identity.allIds,
    }, parsed.data ?? null, input.expectedRevision));
    if (!updated) return { success: false };
    revalidatePath("/admin/courses");
    for (const courseId of identity.allIds) {
      revalidatePath(`/courses/${encodeURIComponent(courseId)}/material`);
      revalidatePath(`/courses/${encodeURIComponent(courseId)}/material/${encodeURIComponent(input.id)}`);
    }
    return { success: true };
  } catch (error) {
    console.error("Failed to update document translation:", error);
    return { success: false };
  }
}

// Lightweight Navigation Hub Server Action

export type CourseNavContext = {
  id: string;
  slug: string;
  title: string;
  category: string;
};

export async function getCourseNavContext(slugOrId: string): Promise<CourseNavContext | null> {
  await assertAdmin();

  const cleanId = typeof slugOrId === "string" ? slugOrId.trim().toLowerCase() : "";
  if (!cleanId) {
    return null;
  }

  const [canonicalCourse, legacyCourse] = await Promise.all([
    db
      .select({
        id: mataKuliah.id,
        title: mataKuliah.title,
        legacyCourseId: mataKuliah.legacyCourseId,
        status: mataKuliah.status,
      })
      .from(mataKuliah)
      .where(
        and(
          eq(mataKuliah.status, "active"),
          or(eq(mataKuliah.id, cleanId), eq(mataKuliah.legacyCourseId, cleanId))
        )
      )
      .limit(1)
      .then((rows) => rows[0] ?? null),
    db
      .select({
        id: courses.id,
        title: courses.title,
        category: courses.category,
      })
      .from(courses)
      .where(eq(courses.id, cleanId))
      .limit(1)
      .then((rows) => rows[0] ?? null),
  ]);

  if (!canonicalCourse && !legacyCourse) {
    return null;
  }

  let category = legacyCourse?.category ?? "Umum";
  if (canonicalCourse && !legacyCourse) {
    const legacyTargetId = canonicalCourse.legacyCourseId ?? canonicalCourse.id;
    const [foundLegacy] = await db
      .select({ category: courses.category })
      .from(courses)
      .where(eq(courses.id, legacyTargetId))
      .limit(1);
    if (foundLegacy?.category) {
      category = foundLegacy.category;
    }
  }

  return {
    id: canonicalCourse?.id ?? legacyCourse!.id,
    slug: cleanId,
    title: canonicalCourse?.title ?? legacyCourse!.title,
    category,
  };
}

const ChapterInputSchema = z.object({
  id: z.string().min(1, "ID bab tidak boleh kosong"),
  title: z.string().min(1, "Judul bab tidak boleh kosong"),
  orderIndex: z.number(),
  description: z.string().nullable().optional(),
});

const StandardizeDocumentTitleSchema = z.object({
  filename: z.string().min(1, "Nama berkas tidak boleh kosong"),
  courseId: z.string().min(1, "ID mata kuliah tidak boleh kosong"),
  courseTitle: z.string().nullable().optional(),
  chapters: z.array(ChapterInputSchema).default([]),
  currentValues: z
    .object({
      title: z.string().optional(),
      category: z.string().optional(),
      subcategory: z.string().nullable().optional(),
      year: z.number().nullable().optional(),
    })
    .optional(),
});

const BatchStandardizeDocumentsSchema = z.object({
  files: z
    .array(
      z.object({
        id: z.string().min(1, "ID berkas tidak boleh kosong"),
        filename: z.string().min(1, "Nama berkas tidak boleh kosong"),
      })
    )
    .min(1, "Minimal satu berkas harus disediakan"),
  courseId: z.string().min(1, "ID mata kuliah tidak boleh kosong"),
  courseTitle: z.string().nullable().optional(),
  chapters: z.array(ChapterInputSchema).default([]),
});

export async function standardizeDocumentTitleAction(input: {
  filename: string;
  courseId: string;
  courseTitle?: string | null;
  chapters: Array<{ id: string; title: string; orderIndex: number; description?: string | null }>;
  currentValues?: {
    title?: string;
    category?: MaterialLevel1Category;
    subcategory?: CourseMaterialSubcategory | null;
    year?: number | null;
  };
}) {
  const { user } = await assertAdmin();
  const parsed = StandardizeDocumentTitleSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Validasi gagal: ${parsed.error.issues.map((i) => i.message).join(", ")}`);
  }
  const valid = parsed.data;
  const { standardizeDocumentMetadataWithAi } = await import(
    "@/lib/academic/ai-document-standardizer"
  );
  return standardizeDocumentMetadataWithAi({
    ...valid,
    currentValues: valid.currentValues
      ? {
          title: valid.currentValues.title,
          category: valid.currentValues.category as MaterialLevel1Category | undefined,
          subcategory: valid.currentValues.subcategory as CourseMaterialSubcategory | null | undefined,
          year: valid.currentValues.year,
        }
      : undefined,
    courseCode: valid.courseId,
    userId: user.id,
  });
}

export async function batchStandardizeDocumentsAction(input: {
  files: Array<{ id: string; filename: string }>;
  courseId: string;
  courseTitle?: string | null;
  chapters: Array<{ id: string; title: string; orderIndex: number; description?: string | null }>;
}) {
  const { user } = await assertAdmin();
  const parsed = BatchStandardizeDocumentsSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(`Validasi gagal: ${parsed.error.issues.map((i) => i.message).join(", ")}`);
  }
  const valid = parsed.data;
  const { batchStandardizeDocumentsWithAi } = await import(
    "@/lib/academic/ai-document-standardizer"
  );
  return batchStandardizeDocumentsWithAi({
    ...valid,
    courseCode: valid.courseId,
    userId: user.id,
  });
}
