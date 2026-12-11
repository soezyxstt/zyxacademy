import { randomUUID } from "node:crypto";
import { db } from "@/db";
import {
  dailyRecommendations,
  flashcards,
  flashcardSets,
  enrollments,
  studentFlashcardProgress,
  quizTemplates,
  studentQuizAttempts,
  websiteMaterials,
  chapters,
  studentChapterProgress,
  knowledgeObjects,
  artikel,
  flashcard as canonicalFlashcard,
  setFlashcard,
  flashcardIde,
  ide,
  conceptLocalizations,
  kemajuanFlashcardMurid,
} from "@/db/schema";
import { getMastery } from "@/lib/mastery-store";
import { getOrComputeStudyPath } from "@/lib/study-path-service";
import { eq, and, or, lte, isNull, gt, gte, notInArray, asc, inArray, sql } from "drizzle-orm";
import { resolveStudentCourse } from "@/lib/student/course-catalog";
import { getDueFlashcardCounts } from "@/lib/student/due-flashcards";
import { canAccessCourseContent, resolveCourseAccess } from "@/lib/student/course-access";

export interface PlanItem {
  id: string;
  kind: "flashcards" | "quiz" | "module";
  title: string;
  count?: number;
  href: string;
}

interface Payload {
  items: PlanItem[];
}

import { todayUtc } from "@/lib/date-utils";

const STUDY_PATH_BATCH_SIZE = 4;

async function resolveQuizCandidate(
  courseId: string,
  conceptName: string,
  quizTemplateId: string
): Promise<PlanItem | null> {
  const [template] = await db
    .select({ id: quizTemplates.id, title: quizTemplates.title })
    .from(quizTemplates)
    .where(eq(quizTemplates.id, quizTemplateId))
    .limit(1);

  if (!template) return null;
  return {
    id: template.id,
    kind: "quiz",
    title: `Quiz: ${conceptName}`,
    href: `/courses/${courseId}/quiz/${template.id}`,
  };
}

async function resolveModuleCandidate(
  courseId: string,
  moduleHref: string
): Promise<PlanItem | null> {
  const materialId = moduleHref.split("/").pop();
  if (!materialId) return null;

  const [[legacyMaterial], course] = await Promise.all([
    db
      .select({ id: websiteMaterials.id, title: websiteMaterials.title })
      .from(websiteMaterials)
      .where(eq(websiteMaterials.id, materialId))
      .limit(1),
    resolveStudentCourse(courseId),
  ]);

  let material = legacyMaterial;
  if (!material && course?.canonicalId) {
    [material] = await db
      .select({ id: artikel.id, title: artikel.title })
      .from(artikel)
      .where(
        and(
          eq(artikel.id, materialId),
          eq(artikel.mataKuliahId, course.canonicalId),
          eq(artikel.status, "published")
        )
      )
      .limit(1);
  }

  if (!material) return null;
  return {
    id: material.id,
    kind: "module",
    title: material.title,
    href: `/courses/${courseId}/material/${material.id}`,
  };
}

async function buildPlan(
  studentId: string,
  enrolledCourseIds: string[]
): Promise<PlanItem[]> {
  const now = new Date();
  const items: PlanItem[] = [];

  // a. Start due flashcards concurrently with the first batch of study paths
  const dueCountsPromise = getDueFlashcardCounts(studentId, now);

  let quizItem: PlanItem | null = null;
  let moduleItem: PlanItem | null = null;

  for (let offset = 0; offset < enrolledCourseIds.length && (!quizItem || !moduleItem); offset += STUDY_PATH_BATCH_SIZE) {
    const batch = enrolledCourseIds.slice(offset, offset + STUDY_PATH_BATCH_SIZE);
    const activeSteps = await Promise.all(
      batch.map(async (courseId) => {
        try {
          const path = await getOrComputeStudyPath(studentId, courseId);
          const activeStep = path.find(
            (step) => step.status === "available" || step.status === "in_progress"
          );
          return { courseId, activeStep };
        } catch (err) {
          console.error(`Error computing recommendations from study path for course ${courseId}:`, err);
          return { courseId, activeStep: undefined };
        }
      })
    );

    type ActiveStepEntry = {
      courseId: string;
      activeStep: NonNullable<(typeof activeSteps)[number]["activeStep"]>;
    };
    const quizCandidates: ActiveStepEntry[] = !quizItem
      ? activeSteps.filter(
          (entry): entry is ActiveStepEntry =>
            Boolean(entry.activeStep?.actions.quizTemplateId)
        )
      : [];
    const moduleCandidates: ActiveStepEntry[] = !moduleItem
      ? activeSteps.filter(
          (entry): entry is ActiveStepEntry =>
            Boolean(entry.activeStep?.actions.moduleHref)
        )
      : [];

    if (quizCandidates.length > 0 || moduleCandidates.length > 0) {
      const [resolvedQuizzes, resolvedModules]: [Array<PlanItem | null>, Array<PlanItem | null>] = await Promise.all([
        Promise.all(
          quizCandidates.map((entry) =>
            resolveQuizCandidate(
              entry.courseId,
              entry.activeStep.conceptName,
              entry.activeStep.actions.quizTemplateId!
            )
          )
        ),
        Promise.all(
          moduleCandidates.map((entry) =>
            resolveModuleCandidate(entry.courseId, entry.activeStep.actions.moduleHref!)
          )
        ),
      ]);

      if (!quizItem) {
        quizItem = resolvedQuizzes.find((candidate): candidate is PlanItem => candidate !== null) ?? null;
      }
      if (!moduleItem) {
        moduleItem = resolvedModules.find((candidate): candidate is PlanItem => candidate !== null) ?? null;
      }
    }
  }

  // Fallback to legacy quiz & module selection in parallel if not picked by study path
  const [dueCounts, fallbackQuiz, fallbackModule] = await Promise.all([
    dueCountsPromise,
    !quizItem
      ? db
          .select({
            id: quizTemplates.id,
            title: quizTemplates.title,
            courseId: quizTemplates.courseId,
          })
          .from(quizTemplates)
          .innerJoin(
            enrollments,
            and(
              eq(quizTemplates.courseId, enrollments.courseId),
              eq(enrollments.userId, studentId),
              gt(enrollments.expiresAt, now)
            )
          )
          .leftJoin(
            studentQuizAttempts,
            and(
              eq(studentQuizAttempts.templateId, quizTemplates.id),
              eq(studentQuizAttempts.studentId, studentId),
              eq(studentQuizAttempts.status, "completed"),
              gte(studentQuizAttempts.score, 70)
            )
          )
          .where(isNull(studentQuizAttempts.id))
          .limit(1)
          .then(async ([quiz]) => {
            if (!quiz) return null;
            let conceptLabel = "";
            try {
              const mastery = await getMastery(studentId, quiz.courseId);
              if (mastery.length > 0) conceptLabel = mastery[0].conceptName;
            } catch {
              // mastery not available yet
            }
            return {
              id: quiz.id,
              kind: "quiz" as const,
              title: conceptLabel ? `Quiz: ${conceptLabel}` : quiz.title,
              href: `/courses/${quiz.courseId}/quiz/${quiz.id}`,
            };
          })
      : Promise.resolve(null),
    !moduleItem
      ? db
          .select({
            id: websiteMaterials.id,
            title: websiteMaterials.title,
            courseId: websiteMaterials.courseId,
            chapterId: websiteMaterials.chapterId,
          })
          .from(websiteMaterials)
          .innerJoin(chapters, eq(websiteMaterials.chapterId, chapters.id))
          .innerJoin(
            enrollments,
            and(
              eq(websiteMaterials.courseId, enrollments.courseId),
              eq(enrollments.userId, studentId),
              gt(enrollments.expiresAt, now)
            )
          )
          .leftJoin(
            studentChapterProgress,
            and(
              eq(studentChapterProgress.chapterId, websiteMaterials.chapterId),
              eq(studentChapterProgress.studentId, studentId),
              eq(studentChapterProgress.completed, true)
            )
          )
          .where(
            and(
              eq(websiteMaterials.status, "published"),
              eq(chapters.status, "published"),
              isNull(studentChapterProgress.id)
            )
          )
          .orderBy(asc(chapters.orderIndex))
          .limit(1)
          .then(([module]) =>
            module
              ? {
                  id: module.id,
                  kind: "module" as const,
                  title: module.title,
                  href: `/courses/${module.courseId}/material/${module.id}`,
                }
              : null
          )
      : Promise.resolve(null),
  ]);

  const firstDue = [...dueCounts].find(([, count]) => count > 0);
  if (firstDue) {
    const [courseId] = firstDue;
    items.push({
      id: "flashcards",
      kind: "flashcards",
      title: "Review flashcards",
      count: Math.min(20, [...dueCounts.values()].reduce((sum, count) => sum + count, 0)),
      href: `/courses/${courseId}/flashcard`,
    });
  }

  if (!quizItem && fallbackQuiz) {
    quizItem = fallbackQuiz;
  }
  if (!moduleItem && fallbackModule) {
    moduleItem = fallbackModule;
  }

  if (quizItem) {
    items.push(quizItem);
  }
  if (moduleItem) {
    items.push(moduleItem);
  }

  return items;
}

export interface RecommendationResponse {
  items: Array<PlanItem & { done: boolean }>;
}

export async function getOrBuildTodayRecommendation(
  studentId: string,
  enrolledCourseIds: string[]
): Promise<RecommendationResponse> {
  const today = todayUtc();

  const [existing] = await db
    .select()
    .from(dailyRecommendations)
    .where(
      and(
        eq(dailyRecommendations.studentId, studentId),
        eq(dailyRecommendations.date, today)
      )
    )
    .limit(1);

  if (existing) {
    const payload = existing.payload as Payload;
    const completed = (existing.completedItems as string[]) ?? [];
    const dueCounts = await getDueFlashcardCounts(studentId);
    const firstDue = [...dueCounts].find(([, count]) => count > 0);
    const items = payload.items.filter((item) => item.kind !== "flashcards");
    if (firstDue) items.unshift({ id: "flashcards", kind: "flashcards", title: "Review flashcards", count: Math.min(20, [...dueCounts.values()].reduce((sum, count) => sum + count, 0)), href: `/courses/${firstDue[0]}/flashcard` });
    return {
      items: items.map((item) => ({ ...item, done: item.kind === "flashcards" ? false : completed.includes(item.id) })),
    };
  }

  // Build fresh plan
  const planItems = await buildPlan(studentId, enrolledCourseIds);
  const payload: Payload = { items: planItems };

  try {
    await db.insert(dailyRecommendations).values({
      id: randomUUID(),
      studentId,
      date: today,
      payload,
      completedItems: [],
      generatedAt: new Date(),
    });
  } catch {
    console.error("[recommendations] Daily cache persistence failed");
  }

  return {
    items: planItems.map((item) => ({ ...item, done: false })),
  };
}

export async function markRecommendationDone(
  itemId: string,
  studentId: string
): Promise<void> {
  const today = todayUtc();

  await db
    .update(dailyRecommendations)
    .set({ completedItems: sql`coalesce(${dailyRecommendations.completedItems}, '[]'::jsonb) || jsonb_build_array(${itemId}::text)` })
    .where(and(
      eq(dailyRecommendations.studentId, studentId),
      eq(dailyRecommendations.date, today),
      sql`not (coalesce(${dailyRecommendations.completedItems}, '[]'::jsonb) @> jsonb_build_array(${itemId}::text))`,
    ));
}

export async function buildPlanForConcepts(
  studentId: string,
  courseId: string,
  conceptNames: string[]
): Promise<PlanItem[]> {
  if (conceptNames.length === 0) return [];

  const now = new Date();
  const items: PlanItem[] = [];

  const access = await resolveCourseAccess({ courseId, userId: studentId, now });

  const [dueRows, canonicalCards, passedRows, completedChapIds] = await Promise.all([
    db
      .selectDistinct({ cardId: flashcards.id, courseId: flashcardSets.courseId, chapterId: flashcardSets.chapterId })
      .from(flashcards)
      .innerJoin(flashcardSets, eq(flashcards.setId, flashcardSets.id))
      .innerJoin(knowledgeObjects, eq(flashcards.koId, knowledgeObjects.id))
      .leftJoin(
        studentFlashcardProgress,
        and(
          eq(studentFlashcardProgress.flashcardId, flashcards.id),
          eq(studentFlashcardProgress.studentId, studentId)
        )
      )
      .where(
        and(
          eq(flashcards.status, "active"),
          eq(flashcardSets.status, "published"),
          eq(flashcardSets.isStale, false),
          eq(flashcardSets.courseId, access.legacyCourseId ?? courseId),
          inArray(knowledgeObjects.conceptName, conceptNames),
          or(
            isNull(studentFlashcardProgress.id),
            lte(studentFlashcardProgress.dueDate, now)
          )
        )
      ),
    access.canonicalCourseId
      ? db
          .select({ id: canonicalFlashcard.id })
          .from(canonicalFlashcard)
          .innerJoin(setFlashcard, eq(canonicalFlashcard.setFlashcardId, setFlashcard.id))
          .where(
            and(
              eq(setFlashcard.mataKuliahId, access.canonicalCourseId),
              eq(setFlashcard.status, "published"),
              eq(canonicalFlashcard.status, "published")
            )
          )
          .limit(1)
      : Promise.resolve([]),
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
    db
      .select({ chapterId: studentChapterProgress.chapterId })
      .from(studentChapterProgress)
      .where(
        and(
          eq(studentChapterProgress.studentId, studentId),
          eq(studentChapterProgress.completed, true)
        )
      ),
  ]);

  const passedIds = passedRows.map((r) => r.templateId);
  const completedIds = completedChapIds.map((r) => r.chapterId);

  const [canonicalDue, quizTemplatesRows, moduleQuery] = await Promise.all([
    canonicalCards.length
      ? db
          .selectDistinct({ cardId: canonicalFlashcard.id, chapterId: setFlashcard.babId })
          .from(canonicalFlashcard)
          .innerJoin(setFlashcard, eq(canonicalFlashcard.setFlashcardId, setFlashcard.id))
          .innerJoin(flashcardIde, eq(flashcardIde.flashcardId, canonicalFlashcard.id))
          .innerJoin(ide, eq(ide.id, flashcardIde.ideId))
          .innerJoin(conceptLocalizations, eq(conceptLocalizations.conceptId, ide.conceptId))
          .leftJoin(
            kemajuanFlashcardMurid,
            and(
              eq(kemajuanFlashcardMurid.flashcardId, canonicalFlashcard.id),
              eq(kemajuanFlashcardMurid.penggunaId, studentId)
            )
          )
          .where(
            and(
              eq(setFlashcard.mataKuliahId, access.canonicalCourseId!),
              eq(setFlashcard.status, "published"),
              eq(canonicalFlashcard.status, "published"),
              inArray(conceptLocalizations.displayName, conceptNames),
              or(
                isNull(kemajuanFlashcardMurid.id),
                and(eq(kemajuanFlashcardMurid.status, "active"), lte(kemajuanFlashcardMurid.dueAt, now))
              )
            )
          )
      : Promise.resolve([]),
    db
      .select({
        id: quizTemplates.id,
        title: quizTemplates.title,
        selectionRules: quizTemplates.selectionRules,
      })
      .from(quizTemplates)
      .where(
        and(
          eq(quizTemplates.courseId, courseId),
          passedIds.length > 0 ? notInArray(quizTemplates.id, passedIds) : undefined
        )
      ),
    db
      .select({
        id: websiteMaterials.id,
        title: websiteMaterials.title,
        chapterId: websiteMaterials.chapterId,
      })
      .from(websiteMaterials)
      .innerJoin(chapters, eq(websiteMaterials.chapterId, chapters.id))
      .innerJoin(knowledgeObjects, eq(knowledgeObjects.chapterId, chapters.id))
      .where(
        and(
          eq(websiteMaterials.courseId, courseId),
          eq(websiteMaterials.status, "published"),
          eq(chapters.status, "published"),
          inArray(knowledgeObjects.conceptName, conceptNames),
          completedIds.length > 0 ? notInArray(websiteMaterials.chapterId, completedIds) : undefined
        )
      )
      .orderBy(asc(chapters.orderIndex))
      .limit(1),
  ]);

  const eligibleRows = (canonicalCards.length ? canonicalDue : dueRows).filter((row) =>
    canAccessCourseContent(access, "flashcard", [row.chapterId])
  );

  if (eligibleRows.length > 0) {
    items.push({
      id: "flashcards",
      kind: "flashcards",
      title: `Review flashcards (${conceptNames.slice(0, 2).join(", ")}${conceptNames.length > 2 ? "..." : ""})`,
      count: Math.min(20, eligibleRows.length),
      href: `/courses/${courseId}/flashcard`,
    });
  }

  const matchedQuiz = quizTemplatesRows.find((q) => {
    const rules = q.selectionRules as Record<string, unknown> | null;
    const tags = rules?.tags as string[] | undefined;
    return tags && tags.some((t) => conceptNames.includes(t));
  });

  if (matchedQuiz) {
    items.push({
      id: matchedQuiz.id,
      kind: "quiz",
      title: `Practice: ${matchedQuiz.title}`,
      href: `/courses/${courseId}/quiz/${matchedQuiz.id}`,
    });
  }

  const matchedModule = moduleQuery[0];

  if (matchedModule) {
    items.push({
      id: matchedModule.id,
      kind: "module",
      title: `Review: ${matchedModule.title}`,
      href: `/courses/${courseId}/material/${matchedModule.id}`,
    });
  }

  return items.slice(0, 3);
}
