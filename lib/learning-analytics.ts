import { db } from "@/db";
import {
  flashcardReviews,
  flashcards,
  flashcardSets,
  studentFlashcardProgress,
  studentMaterialProgress,
  websiteMaterials,
  learningEvents,
  studentConceptMastery,
  studentChapterMastery,
  studentChapterProgress,
  chapters,
  quizTemplates,
  studentQuizAttempts,
  artikel,
  diktatMateri,
  mataKuliah,
  ide,
  knowledgeObjects,
} from "@/db/schema";
import { eq, and, lte, or, isNull, inArray, gte, sql, desc, asc, notInArray, ne } from "drizzle-orm";
import {
  CourseLearningSummary,
  CourseDailyPlan,
  CourseDailyPlanItem,
  CourseOverviewData,
  CourseOverviewActionCard,
  CourseAttentionItem,
} from "@/types/course-learning";
import { getCourseChapterOutline, resolveStudentCourse } from "@/lib/course-utils";
import { getMastery } from "@/lib/mastery-store";
import { getOrUpdateStreak } from "@/lib/streak-service";
import { learningActivityDescription, learningActivityReferenceCandidates } from "@/lib/learning-activity";

/**
 * Gets the start of today in UTC.
 */
function getStartOfToday(): Date {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

/**
 * Helper to get card review count today.
 */
export async function getCardsReviewedToday(studentId: string, courseId?: string): Promise<number> {
  const startOfToday = getStartOfToday();
  const query = db
    .select({ count: sql<number>`count(*)` })
    .from(flashcardReviews)
    .innerJoin(flashcards, eq(flashcardReviews.flashcardId, flashcards.id))
    .innerJoin(flashcardSets, eq(flashcards.setId, flashcardSets.id));

  const conditions = [
    eq(flashcardReviews.studentId, studentId),
    gte(flashcardReviews.reviewedAt, startOfToday),
  ];

  if (courseId) {
    conditions.push(eq(flashcardSets.courseId, courseId));
  }

  const [result] = await query.where(and(...conditions));
  return result?.count || 0;
}

/**
 * Helper to get cards due today count.
 */
export async function getCardsDueToday(studentId: string, courseId?: string): Promise<number> {
  const now = new Date();
  const conditions = [
    eq(flashcardSets.status, "published"),
    eq(flashcards.status, "active"),
    or(
      isNull(studentFlashcardProgress.id),
      lte(studentFlashcardProgress.dueDate, now)
    ),
  ];
  if (courseId) {
    conditions.push(eq(flashcardSets.courseId, courseId));
  }

  const [result] = await db
    .select({ count: sql<number>`count(*)` })
    .from(flashcards)
    .innerJoin(flashcardSets, eq(flashcards.setId, flashcardSets.id))
    .leftJoin(
      studentFlashcardProgress,
      and(
        eq(studentFlashcardProgress.flashcardId, flashcards.id),
        eq(studentFlashcardProgress.studentId, studentId)
      )
    )
    .where(and(...conditions));

  return Number(result?.count) || 0;
}

/**
 * Helper to get average review grade.
 */
export async function getAverageReviewGrade(studentId: string, courseId?: string): Promise<number> {
  const query = db
    .select({ avgGrade: sql<number>`avg(${flashcardReviews.grade})` })
    .from(flashcardReviews)
    .innerJoin(flashcards, eq(flashcardReviews.flashcardId, flashcards.id))
    .innerJoin(flashcardSets, eq(flashcards.setId, flashcardSets.id));

  const conditions = [eq(flashcardReviews.studentId, studentId)];
  if (courseId) {
    conditions.push(eq(flashcardSets.courseId, courseId));
  }

  const [result] = await query.where(and(...conditions));
  return result?.avgGrade ? parseFloat(result.avgGrade.toFixed(2)) : 0;
}

/**
 * Helper to get material completion percentage for a course.
 */
export async function getMaterialCompletionPercentage(studentId: string, courseId: string): Promise<number> {
  // Find all website materials in the course
  const courseMaterialsList = await db
    .select({ id: websiteMaterials.id })
    .from(websiteMaterials)
    .where(and(eq(websiteMaterials.courseId, courseId), eq(websiteMaterials.status, "published")));

  if (courseMaterialsList.length === 0) return 0;
  const materialIds = courseMaterialsList.map(m => m.id);

  // Find progress for these materials
  const progressRows = await db
    .select({ completionPercent: studentMaterialProgress.completionPercent })
    .from(studentMaterialProgress)
    .where(
      and(
        eq(studentMaterialProgress.studentId, studentId),
        inArray(studentMaterialProgress.materialId, materialIds)
      )
    );

  const totalCompletionPercent = progressRows.reduce((acc, row) => acc + row.completionPercent, 0);
  return Math.round(totalCompletionPercent / courseMaterialsList.length);
}

/**
 * Helper to get total study time spent (in seconds).
 */
export async function getTotalStudyTime(studentId: string, courseId?: string): Promise<number> {
  const query = db
    .select({ totalTime: sql<number>`sum(${studentMaterialProgress.timeSpentSeconds})` })
    .from(studentMaterialProgress);

  if (courseId) {
    const [result] = await query
      .innerJoin(websiteMaterials, eq(studentMaterialProgress.materialId, websiteMaterials.id))
      .where(
        and(
          eq(studentMaterialProgress.studentId, studentId),
          eq(websiteMaterials.courseId, courseId)
        )
      );
    return result?.totalTime || 0;
  } else {
    const [result] = await query.where(eq(studentMaterialProgress.studentId, studentId));
    return result?.totalTime || 0;
  }
}

/**
 * Gets the most recently opened material progress for Continue Reading.
 */
export async function getContinueReading(studentId: string, courseId: string) {
  const [lastProgress] = await db
    .select({
      id: studentMaterialProgress.id,
      materialId: studentMaterialProgress.materialId,
      completionPercent: studentMaterialProgress.completionPercent,
      lastSectionId: studentMaterialProgress.lastSectionId,
      lastPosition: studentMaterialProgress.lastPosition,
      timeSpentSeconds: studentMaterialProgress.timeSpentSeconds,
      lastOpenedAt: studentMaterialProgress.lastOpenedAt,
      title: websiteMaterials.title,
      slug: websiteMaterials.slug,
    })
    .from(studentMaterialProgress)
    .innerJoin(websiteMaterials, eq(studentMaterialProgress.materialId, websiteMaterials.id))
    .where(
      and(
        eq(studentMaterialProgress.studentId, studentId),
        eq(websiteMaterials.courseId, courseId)
      )
    )
    .orderBy(desc(studentMaterialProgress.lastOpenedAt))
    .limit(1);

  return lastProgress || null;
}

/**
 * Gets the learning summary for a course page using live database queries.
 */
export async function getCourseLearningSummary(
  courseId: string,
  studentId: string
): Promise<CourseLearningSummary> {
  const now = new Date();

  const [
    lastProgress,
    dueCount,
    recentEvents,
    materialStatsRows,
    reviewedCardsRows,
    streakInfo,
    canonicalCourseRows,
  ] = await Promise.all([
    getContinueReading(studentId, courseId),
    getCardsDueToday(studentId, courseId),
    db
      .select({
        id: learningEvents.id,
        eventType: learningEvents.eventType,
        conceptName: learningEvents.conceptName,
        createdAt: learningEvents.createdAt,
      })
      .from(learningEvents)
      .where(
        and(
          eq(learningEvents.studentId, studentId),
          eq(learningEvents.courseId, courseId)
        )
      )
      .orderBy(desc(learningEvents.createdAt))
      .limit(5),
    db
      .select({
        totalTime: sql<number>`coalesce(sum(${studentMaterialProgress.timeSpentSeconds}), 0)`,
        completedCount: sql<number>`count(*) filter (where ${studentMaterialProgress.completionPercent} >= 90)`,
      })
      .from(studentMaterialProgress)
      .innerJoin(websiteMaterials, eq(studentMaterialProgress.materialId, websiteMaterials.id))
      .where(
        and(
          eq(studentMaterialProgress.studentId, studentId),
          eq(websiteMaterials.courseId, courseId),
        )
      ),
    db
      .select({ count: sql<number>`count(*)` })
      .from(flashcardReviews)
      .innerJoin(flashcards, eq(flashcardReviews.flashcardId, flashcards.id))
      .innerJoin(flashcardSets, eq(flashcards.setId, flashcardSets.id))
      .where(
        and(
          eq(flashcardReviews.studentId, studentId),
          eq(flashcardSets.courseId, courseId)
        )
      ),
    getOrUpdateStreak(studentId).catch((e) => {
      console.error("Failed to load streak for summary:", e);
      return null;
    }),
    db
      .select({ id: mataKuliah.id, legacyId: mataKuliah.legacyCourseId })
      .from(mataKuliah)
      .where(or(eq(mataKuliah.id, courseId), eq(mataKuliah.legacyCourseId, courseId)))
      .limit(1),
  ]);

  const continueReading = lastProgress
    ? {
        materialId: lastProgress.materialId,
        materialTitle: lastProgress.title,
        chapterTitle: lastProgress.lastSectionId || "Awal materi",
        completionPercent: lastProgress.completionPercent,
        lastSectionId: lastProgress.lastSectionId || undefined,
        lastPosition: lastProgress.lastPosition || undefined,
      }
    : null;

  const dueFlashcards = {
    dueCount,
    nextReviewRecommendation: dueCount > 0
      ? `Kamu memiliki ${dueCount} flashcard untuk diulas hari ini.`
      : "Hebat! Semua kartu telah diulas.",
  };

  const activityTitles = new Map<string, string>();
  const references = [...new Set(recentEvents.flatMap((event) =>
    event.conceptName ? learningActivityReferenceCandidates(event.conceptName) : []
  ))];
  if (references.length > 0) {
    const [canonicalCourse] = canonicalCourseRows;
    const courseIds = [...new Set([courseId, canonicalCourse?.id, canonicalCourse?.legacyId].filter((id): id is string => Boolean(id)))];
    const titleGroups = await Promise.all([
      db.select({ id: artikel.id, title: artikel.title }).from(artikel)
        .where(and(inArray(artikel.mataKuliahId, courseIds), eq(artikel.status, "published"), inArray(artikel.id, references))),
      db.select({ id: diktatMateri.id, title: diktatMateri.title }).from(diktatMateri)
        .where(and(inArray(diktatMateri.mataKuliahId, courseIds), eq(diktatMateri.status, "published"), inArray(diktatMateri.id, references))),
      db.select({ id: websiteMaterials.id, title: websiteMaterials.title }).from(websiteMaterials)
        .where(and(inArray(websiteMaterials.courseId, courseIds), eq(websiteMaterials.status, "published"), inArray(websiteMaterials.id, references))),
      db.select({ id: ide.id, title: ide.canonicalStatement }).from(ide)
        .where(and(inArray(ide.mataKuliahId, courseIds), eq(ide.status, "published"), inArray(ide.id, references))),
      db.select({ id: knowledgeObjects.id, title: knowledgeObjects.title }).from(knowledgeObjects)
        .where(and(inArray(knowledgeObjects.courseId, courseIds), eq(knowledgeObjects.status, "active"), inArray(knowledgeObjects.id, references))),
    ]);
    for (const material of titleGroups.flat()) activityTitles.set(material.id, material.title);
  }

  const recentActivities = recentEvents.map((ev) => {
    let type: "flashcard_review" | "material_completion" | "quiz_completion" | "tryout_completion" = "flashcard_review";
    let title = "Aktivitas belajar";
    const description = learningActivityDescription(ev.conceptName, activityTitles);

    if (ev.eventType === "material_completed") {
      type = "material_completion";
      title = "Menyelesaikan dokumen";
    } else if (ev.eventType === "quiz_answer") {
      type = "quiz_completion";
      title = "Menjawab kuis";
    } else if (ev.eventType === "flashcard_review") {
      type = "flashcard_review";
      title = "Mengulas flashcard";
    }

    return {
      id: ev.id,
      type,
      title,
      timestamp: ev.createdAt ? ev.createdAt.toISOString() : now.toISOString(),
      description,
    };
  });

  const totalSeconds = Number(materialStatsRows[0]?.totalTime) || 0;
  const studyTimeMin = Math.round(totalSeconds / 60);
  const completedMaterialsCount = Number(materialStatsRows[0]?.completedCount) || 0;
  const cardsReviewedCount = Number(reviewedCardsRows[0]?.count) || 0;
  const currentStreakDays = streakInfo?.current ?? 0;

  const studyStatistics = {
    studyTimeMin,
    completedMaterialsCount,
    cardsReviewedCount,
    currentStreakDays,
  };

  return {
    continueReading,
    dueFlashcards,
    recentActivities,
    studyStatistics,
  };
}

export async function getStudentConceptMastery(studentId: string, courseId: string) {
  return db
    .select()
    .from(studentConceptMastery)
    .where(
      and(
        eq(studentConceptMastery.studentId, studentId),
        eq(studentConceptMastery.courseId, courseId)
      )
    )
    .orderBy(desc(studentConceptMastery.masteryScore));
}

export async function getStudentChapterMastery(studentId: string, courseId: string) {
  return db
    .select()
    .from(studentChapterMastery)
    .where(
      and(
        eq(studentChapterMastery.studentId, studentId),
        eq(studentChapterMastery.courseId, courseId)
      )
    )
    .orderBy(desc(studentChapterMastery.masteryScore));
}

export async function getWeakestConcepts(studentId: string, courseId: string, limit: number = 5) {
  return db
    .select()
    .from(studentConceptMastery)
    .where(
      and(
        eq(studentConceptMastery.studentId, studentId),
        eq(studentConceptMastery.courseId, courseId)
      )
    )
    .orderBy(asc(studentConceptMastery.masteryScore))
    .limit(limit);
}

/**
 * Builds a course-scoped "today" plan for the course overview page.
 * Deterministic (no AI): due flashcards, a quiz targeted at the weakest concept,
 * and the next material to read. Mirrors the landing "Rencana Hari Ini" pane.
 */
export async function getCourseDailyPlan(
  studentId: string,
  courseId: string
): Promise<CourseDailyPlan> {
  const items: CourseDailyPlanItem[] = [];

  const [dueCount, weakest, passedRows, lastProgress, streakInfo] = await Promise.all([
    getCardsDueToday(studentId, courseId),
    getWeakestConcepts(studentId, courseId, 1),
    db
      .select({ templateId: studentQuizAttempts.templateId })
      .from(studentQuizAttempts)
      .where(
        and(
          eq(studentQuizAttempts.studentId, studentId),
          eq(studentQuizAttempts.status, "completed"),
          gte(studentQuizAttempts.score, 70)
        )
      ),
    getContinueReading(studentId, courseId),
    getOrUpdateStreak(studentId).catch((e) => {
      console.error("Failed to load streak for course daily plan:", e);
      return null;
    }),
  ]);

  if (dueCount > 0) {
    items.push({
      kind: "flashcards",
      label: "Flashcard jatuh tempo",
      meta: `${dueCount} kartu`,
      href: `/courses/${courseId}/flashcard`,
    });
  }

  const weakestConcept = weakest[0]?.conceptName ?? null;
  const passedIds = passedRows.map((r) => r.templateId);
  const needsNextMaterialLookup = !(lastProgress && lastProgress.completionPercent < 90);

  const [quizzes, completedChapIds] = await Promise.all([
    db
      .select({
        id: quizTemplates.id,
        title: quizTemplates.title,
        category: quizTemplates.category,
        selectionRules: quizTemplates.selectionRules,
      })
      .from(quizTemplates)
      .where(
        and(
          eq(quizTemplates.courseId, courseId),
          passedIds.length > 0 ? notInArray(quizTemplates.id, passedIds) : undefined
        )
      ),
    needsNextMaterialLookup
      ? db
          .select({ chapterId: studentChapterProgress.chapterId })
          .from(studentChapterProgress)
          .where(
            and(
              eq(studentChapterProgress.studentId, studentId),
              eq(studentChapterProgress.completed, true)
            )
          )
      : Promise.resolve([] as { chapterId: string }[]),
  ]);

  if (quizzes.length > 0) {
    // Prefer a quiz whose selection rules tag the weakest concept, then weekly, then any.
    const taggedForWeak = weakestConcept
      ? quizzes.find((q) => {
          const rules = q.selectionRules as Record<string, unknown> | null;
          const tags = (rules?.tags as string[] | undefined) ?? [];
          return tags.includes(weakestConcept);
        })
      : undefined;
    const quiz = taggedForWeak ?? quizzes.find((q) => q.category === "weekly") ?? quizzes[0];

    items.push({
      kind: "quiz",
      label: weakestConcept ? `Kuis: ${weakestConcept}` : quiz.title,
      meta: weakestConcept ? "konsep terlemah" : "latihan",
      href: `/courses/${courseId}/quiz/${quiz.id}`,
    });
  }

  // 3. Next material: continue an open one, else the first unread published material
  if (lastProgress && lastProgress.completionPercent < 90) {
    const section = lastProgress.lastSectionId
      ? `?section=${encodeURIComponent(lastProgress.lastSectionId)}`
      : "";
    items.push({
      kind: "module",
      label: `Lanjutkan: ${lastProgress.title}`,
      meta: `${lastProgress.completionPercent}% selesai`,
      href: `/courses/${courseId}/material/${lastProgress.materialId}${section}`,
    });
  } else {
    const completedIds = completedChapIds.map((r) => r.chapterId);

    const [nextMaterial] = await db
      .select({
        id: websiteMaterials.id,
        title: websiteMaterials.title,
      })
      .from(websiteMaterials)
      .innerJoin(chapters, eq(websiteMaterials.chapterId, chapters.id))
      .where(
        and(
          eq(websiteMaterials.courseId, courseId),
          eq(websiteMaterials.status, "published"),
          eq(chapters.status, "published"),
          completedIds.length > 0
            ? notInArray(websiteMaterials.chapterId, completedIds)
            : undefined
        )
      )
      .orderBy(asc(chapters.orderIndex))
      .limit(1);

    if (nextMaterial) {
      items.push({
        kind: "module",
        label: `Baca: ${nextMaterial.title}`,
        meta: "materi",
        href: `/courses/${courseId}/material/${nextMaterial.id}`,
      });
    }
  }

  const streakDays = streakInfo?.current ?? 0;

  return { items, streakDays, weakestConcept };
}

export async function getStrongestConcepts(studentId: string, courseId: string, limit: number = 5) {
  return db
    .select()
    .from(studentConceptMastery)
    .where(
      and(
        eq(studentConceptMastery.studentId, studentId),
        eq(studentConceptMastery.courseId, courseId)
      )
    )
    .orderBy(desc(studentConceptMastery.masteryScore))
    .limit(limit);
}

export async function getChapterProgressSummary(studentId: string, courseId: string) {
  const courseChapters = await db
    .select()
    .from(chapters)
    .where(and(eq(chapters.courseId, courseId), eq(chapters.status, "published")))
    .orderBy(asc(chapters.orderIndex));

  const chapterIds = courseChapters.map((c) => c.id);
  if (chapterIds.length === 0) return [];

  const masteries = await db
    .select()
    .from(studentChapterMastery)
    .where(
      and(
        eq(studentChapterMastery.studentId, studentId),
        inArray(studentChapterMastery.chapterId, chapterIds)
      )
    );

  const masteryMap = new Map(masteries.map((m) => [m.chapterId, m]));

  return courseChapters.map((ch) => {
    const m = masteryMap.get(ch.id);
    return {
      chapterId: ch.id,
      title: ch.title,
      orderIndex: ch.orderIndex,
      masteryScore: m ? m.masteryScore : 0,
      confidence: m ? m.confidence : 0.0,
      evidenceCount: m ? m.evidenceCount : 0,
      trend: m ? m.trend : "stable",
      lastEvidenceAt: m ? m.lastEvidenceAt : null,
    };
  });
}

/**
 * Single server entry point for student Course Overview.
 * Runs independent data queries in parallel to construct primary actions,
 * conditional attention items, and reading recommendations.
 */
export async function getCourseOverviewData(
  studentId: string,
  courseId: string,
  preloadedChapterOutline?:
    | Awaited<ReturnType<typeof getCourseChapterOutline>>
    | ReturnType<typeof getCourseChapterOutline>
): Promise<CourseOverviewData> {
  const [
    lastProgress,
    chapterOutline,
    quizzes,
    dueFlashcardsCount,
    mastery,
  ] = await Promise.all([
    getContinueReading(studentId, courseId),
    preloadedChapterOutline
      ? Promise.resolve(preloadedChapterOutline)
      : getCourseChapterOutline(courseId, studentId),
    resolveStudentCourse(courseId).then((course) => {
      const compatibilityCourseId = course?.legacyId ?? courseId;
      return db
        .select({
          id: quizTemplates.id,
          selectionRules: quizTemplates.selectionRules,
        })
        .from(quizTemplates)
        .where(
          and(
            eq(quizTemplates.courseId, compatibilityCourseId),
            eq(quizTemplates.status, "published"),
            ne(quizTemplates.category, "simulation")
          )
        )
        .orderBy(desc(quizTemplates.createdAt));
    }),
    getCardsDueToday(studentId, courseId),
    getMastery(studentId, courseId),
  ]);

  // 1. Resolve reading action card
  const totalMaterials = chapterOutline.filter((c) => c.hasMaterial).length;
  let readingCard: CourseOverviewActionCard;

  if (lastProgress && lastProgress.completionPercent < 90) {
    let query = "";
    if (lastProgress.lastPosition) {
      if (lastProgress.lastPosition.type === "pdf" && lastProgress.lastPosition.page) {
        query = `?page=${lastProgress.lastPosition.page}`;
      } else if (lastProgress.lastPosition.type === "article" && lastProgress.lastPosition.section) {
        query = `?section=${lastProgress.lastPosition.section}`;
      }
    } else if (lastProgress.lastSectionId) {
      query = `?section=${encodeURIComponent(lastProgress.lastSectionId)}`;
    }

    readingCard = {
      tag: "DOKUMEN",
      title: `Lanjutkan ${lastProgress.title}`,
      meta: `${lastProgress.completionPercent}% selesai`,
      actionLabel: "Lanjutkan →",
      href: `/courses/${courseId}/material/${lastProgress.materialId}${query}`,
    };
  } else {
    // Find first unfinished chapter with material, or first chapter with material
    const firstUnfinished = chapterOutline.find((ch) => ch.hasMaterial && ch.materialId && !ch.completed);
    const firstAvailable = firstUnfinished || chapterOutline.find((ch) => ch.hasMaterial && ch.materialId);

    if (firstAvailable && firstAvailable.materialId) {
      readingCard = {
        tag: "DOKUMEN",
        title: "Mulai belajar",
        meta: totalMaterials > 0 ? `${totalMaterials} dokumen tersedia` : "Dokumen kelas",
        actionLabel: "Mulai membaca →",
        href: `/courses/${courseId}/material/${firstAvailable.materialId}`,
      };
    } else {
      readingCard = {
        tag: "DOKUMEN",
        title: "Dokumen kelas",
        meta: totalMaterials > 0 ? `${totalMaterials} dokumen tersedia` : "Belum ada materi",
        actionLabel: "Buka dokumen →",
        href: `/courses/${courseId}/material`,
      };
    }
  }

  // 2. Resolve quiz action card
  const weakestMeasured = mastery.find((c) => c.isMeasured && c.masteryScore < 70);
  let quizCard: CourseOverviewActionCard;

  if (weakestMeasured) {
    const cleanConceptName = weakestMeasured.conceptName.trim().replace(/\.+$/, "");
    const taggedQuiz = quizzes.find((q) => {
      const rules = q.selectionRules as Record<string, unknown> | null;
      const tags = (rules?.tags as string[] | undefined) ?? [];
      return tags.includes(weakestMeasured.conceptName);
    });

    if (taggedQuiz) {
      quizCard = {
        tag: "KUIS",
        title: `Latihan ${cleanConceptName}`,
        meta: `${quizzes.length} kuis tersedia`,
        actionLabel: "Mulai latihan →",
        href: `/courses/${courseId}/quiz/${taggedQuiz.id}`,
      };
    } else {
      quizCard = {
        tag: "KUIS",
        title: `Latihan ${cleanConceptName}`,
        meta: `${quizzes.length} kuis tersedia`,
        actionLabel: "Mulai latihan →",
        href: `/courses/${courseId}/quiz`,
      };
    }
  } else if (quizzes.length > 0) {
    quizCard = {
      tag: "KUIS",
      title: "Latihan tersedia",
      meta: `${quizzes.length} kuis tersedia`,
      actionLabel: "Pilih kuis →",
      href: `/courses/${courseId}/quiz`,
    };
  } else {
    quizCard = {
      tag: "KUIS",
      title: "Latihan kuis",
      meta: "Belum ada kuis aktif",
      actionLabel: "Buka kuis →",
      href: `/courses/${courseId}/quiz`,
    };
  }

  // 3. Resolve schedule action card
  const scheduleCard: CourseOverviewActionCard = {
    tag: "JADWAL",
    title: "Pilih sesi tutorial",
    meta: "Lihat jadwal dan slot yang tersedia",
    actionLabel: "Pilih jadwal →",
    href: `/dashboard/schedule?course=${courseId}`,
  };

  // 4. Resolve attention strip items
  const attentionItems: CourseAttentionItem[] = [];

  if (dueFlashcardsCount > 0) {
    attentionItems.push({
      kind: "flashcard",
      count: dueFlashcardsCount,
      label: `${dueFlashcardsCount} flashcard perlu diulas`,
      actionLabel: "Ulas sekarang →",
      href: `/courses/${courseId}/flashcard`,
    });
  }

  if (weakestMeasured) {
    const cleanConceptName = weakestMeasured.conceptName.trim().replace(/\.+$/, "");
    attentionItems.push({
      kind: "weak-concept",
      conceptName: cleanConceptName,
      masteryScore: weakestMeasured.masteryScore,
      label: cleanConceptName,
      actionLabel: "Latihan sekarang →",
      href: quizCard.href,
    });
  }

  const attention = attentionItems.length > 0 ? { items: attentionItems } : null;

  return {
    reading: readingCard,
    quiz: quizCard,
    schedule: scheduleCard,
    attention,
  };
}

