import { localizeAssessmentQuestion } from "@/lib/asesmen/english";
import { getAppLocale } from "@/lib/i18n/server";
/**
 * POST /api/quiz/attempts ; Start a new quiz attempt from a template
 * GET /api/quiz/attempts ; List this student's completed attempts
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { randomUUID } from 'crypto';
import { db } from '@/db';
import { quizTemplates, aiQuestionBank, studentQuizAttempts, knowledgeObjects, studentConceptMastery, bab, soal } from '@/db/schema';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { and, or, eq, inArray, sql, desc, notInArray } from 'drizzle-orm';
import { canAccessStudentQuizTemplate } from '@/lib/quiz/student-access';
import { canAccessQuizSnapshot, canAccessQuizSnapshots, freeQuizQuestionScope } from '@/lib/quiz/question-scope';
import { studentAssessmentRequestId } from '@/lib/student/assessment-idempotency';
import { isPkaStageAttemptAllowed } from '@/lib/pka-simulation';
import { PKA_COURSE_ID } from '@/lib/pka-config';
import { getAdaptiveDifficultyProportions } from '@/lib/adaptive-quiz';
import { canViewAttemptDiscussion } from '@/lib/quiz/review-release';
import { sanitizeQuizPromptUi, serializeStudentQuizAttempt } from '@/lib/assessment-serialization';
import { dualWriteQuizAttempt } from '@/lib/migrasi/repository-kompatibilitas';
import { buildStableOptionIds } from '@/lib/asesmen/attempt';
import { lockQuestionExposureUser, recordAttemptDisclosures } from '@/lib/gamification/question-exposure';
import { lockQuestionBankRows } from '@/lib/question-row-locks';
import { hasQuizAttemptCapacity } from '@/lib/quiz/attempt-capacity';
import { canonicalObjectiveProvenance } from '@/lib/gamification/question-snapshot-provenance';
import { questionProvenanceSnapshot } from '@/lib/asesmen/question-provenance';
import {
  computeLeaderboardEligibility,
  hasOpenedDiscussionBeforeCompletion,
} from '@/lib/asesmen/discussion-access';
import { matchesCourseIdentity, resolveCourseIdentity } from '@/lib/admin/course-identity';
import {
  canAccessCourseContent,
  resolveCourseAccess,
  resolveCourseAccessBatch,
  type CourseAccessResult,
  type CourseAccessTier,
} from '@/lib/student/course-access';

const StartSchema = z.object({
 courseId: z.string().trim().min(1),
 templateId: z.string().min(1),
 requestId: z.uuid().optional(),
});

const FREE_QUIZ_CATEGORIES: ReadonlySet<string> = new Set(['daily', 'weekly', 'chapter']);

type FreeQuizPolicy = {
  fullContent?: boolean;
  tier: CourseAccessTier;
  allowed: boolean;
  chapterIds: string[];
  error?: string;
};

function publicOptionTexts(value: unknown): string[] {
  const options = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? (() => {
          try {
            const parsed = JSON.parse(value);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        })()
      : [];

  return options
    .map((option) => {
      if (typeof option === "string") return option;
      if (!option || typeof option !== "object" || Array.isArray(option)) return null;
      const record = option as Record<string, unknown>;
      for (const key of ["text", "label", "value", "content"]) {
        if (typeof record[key] === "string") return record[key];
      }
      return null;
    })
    .filter((option): option is string => option !== null);
}

const ANSWER_MARKER_KEYS = new Set([
  "isCorrect",
  "correct",
  "answer",
  "correctIndex",
  "correct_indices",
  "correctIndices",
  "acceptableAnswer",
  "acceptable_answers",
  "acceptableAnswers",
  "correctOption",
  "correctOptions",
  "correct_stable_option_ids",
  "correctStableOptionIds",
  "gradingRubric",
  "gradingPolicy",
  "evidenceMappings",
  "evidence_mapping",
  "holdoutContent",
  "holdout_content",
  "explanation",
]);

/** Strip answer-bearing keys from values crossing the student API boundary. */
function stripAnswerMarkers(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripAnswerMarkers);
  if (!value || typeof value !== "object") return value;

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !ANSWER_MARKER_KEYS.has(key))
      .map(([key, nested]) => [key, stripAnswerMarkers(nested)]),
  );
}

function parseSelectionRules(raw: unknown): Record<string, any> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, any>;
      }
    } catch {
      return {};
    }
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, any>;
  }
  return {};
}

/**
 * Free quizzes must name one or both of the first two chapters. Multiple
 * references are allowed when every reference remains inside that boundary;
 * a mixed free and locked scope is rejected by the central access resolver.
 */
function extractChapterScope(rules: Record<string, unknown>): string[] | null {
  const keys = ['chapterId', 'chapterIds', 'chapters', 'chapter_ids'];
  const values = keys
    .filter((key) => Object.prototype.hasOwnProperty.call(rules, key))
    .map((key) => rules[key]);
  if (values.length !== 1) return null;

  const value = values[0];
  const refs = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  if (refs.length < 1 || refs.length > 2 || refs.some((ref) => typeof ref !== 'string')) return null;

  const chapterIds = refs.map((ref) => ref.trim());
  if (chapterIds.some((chapterId) => !chapterId)) return null;
  return [...new Set(chapterIds)];
}

/**
 * Questions still point at legacy `chapters` rows while a canonical template
 * may scope itself with `bab` IDs. Expand only the logical chapters already
 * approved by the central policy so the question query works for both IDs.
 */
function expandFreeChapterScope(
  access: CourseAccessResult,
  chapterIds: readonly string[],
): string[] {
  const requested = new Set(chapterIds);
  return [
    ...new Set(
      access.freeChapters
        .filter((chapter) =>
          [chapter.id, chapter.canonicalId, chapter.legacyId].some(
            (id) => typeof id === 'string' && requested.has(id),
          ),
        )
        .flatMap((chapter) => [chapter.id, chapter.canonicalId, chapter.legacyId])
        .filter((id): id is string => Boolean(id)),
    ),
  ];
}

async function resolveFreeQuizPolicy(
  template: typeof quizTemplates.$inferSelect,
  access: CourseAccessResult,
): Promise<FreeQuizPolicy> {
  if (access.hasCourseAccess && (access.hasFullContentAccess || access.tier === 'enrolled' || access.tier === 'staff')) {
    if (access.tier === 'free') {
      if (!canAccessStudentQuizTemplate(access, template)) return { tier: access.tier, allowed: false, chapterIds: [], error: 'Kuis ini belum tersedia.' };
      const rules = parseSelectionRules(template.selectionRules);
      const key = ['chapterId', 'chapterIds', 'chapters', 'chapter_ids'].find((item) => Object.prototype.hasOwnProperty.call(rules, item));
      const requested: string[] = key ? (typeof rules[key] === 'string' ? [rules[key]] : rules[key]) : [];
      const rows = key && access.canonicalCourseId ? await db.select({ id: bab.id, legacyId: bab.legacyChapterId }).from(bab).where(and(
        eq(bab.mataKuliahId, access.canonicalCourseId), eq(bab.status, 'active'),
        or(inArray(bab.id, requested), inArray(bab.legacyChapterId, requested)),
      )) : [];
      const chapterIds = key ? [...new Set([...requested, ...rows.flatMap((row) => [row.id, row.legacyId].filter((id): id is string => Boolean(id)))])] : access.scopedChapterIds;
      return { tier: access.tier, allowed: true, chapterIds, fullContent: true };
    }
    return { tier: access.tier, allowed: true, chapterIds: [], fullContent: true };
  }

  if (access.tier !== 'free' || !access.hasCourseAccess) {
    return {
      tier: access.tier,
      allowed: false,
      chapterIds: [],
      error: 'Akses mata kuliah ini belum tersedia.',
    };
  }

  if (template.status !== 'published') {
    return {
      tier: 'free',
      allowed: false,
      chapterIds: [],
      error: 'Kuis belum dipublikasi.',
    };
  }

  if (!FREE_QUIZ_CATEGORIES.has(template.category)) {
    return {
      tier: 'free',
      allowed: false,
      chapterIds: [],
      error: 'Paket Free hanya mendukung kuis harian, mingguan, atau per bab.',
    };
  }

  if (template.visibility !== 'free') {
    return {
      tier: 'free',
      allowed: false,
      chapterIds: [],
      error: 'Kuis ini hanya tersedia untuk paket berbayar.',
    };
  }

  const rules = parseSelectionRules(template.selectionRules);
  const assessmentTypes = [rules.assessmentType, rules.assessment_type]
    .filter((value) => value !== undefined);
  if (assessmentTypes.some((value) => value !== 'quiz')) {
    return {
      tier: 'free',
      allowed: false,
      chapterIds: [],
      error: 'Paket Free tidak mendukung tryout atau simulasi.',
    };
  }

  const chapterIds = extractChapterScope(rules);
  if (!chapterIds || !canAccessCourseContent(access, 'quiz', chapterIds)) {
    return {
      tier: 'free',
      allowed: false,
      chapterIds: [],
      error: 'Kuis Free harus terkait satu atau dua bab pertama.',
    };
  }

  const resolvedChapterIds = expandFreeChapterScope(access, chapterIds);
  if (resolvedChapterIds.length === 0) {
    return {
      tier: 'free',
      allowed: false,
      chapterIds: [],
      error: 'Kuis Free tidak memiliki relasi bab yang valid.',
    };
  }

  return { tier: 'free', allowed: true, chapterIds: resolvedChapterIds };
}

export async function POST(req: NextRequest) {
 const session = await auth.api.getSession({ headers: await headers() });
 if (!session?.user) {
 return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
 }

 const body = await req.json().catch(() => null);
 const parsed = StartSchema.safeParse(body);
 if (!parsed.success) {
 return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
 }

  const { courseId, templateId } = parsed.data;
  const { requestId } = parsed.data;
  const studentId = session.user.id;
  const attemptId = requestId ? studentAssessmentRequestId('quiz', studentId, templateId, requestId) : randomUUID();
  const assessmentV2Enabled = true;

 const [template] = await db
 .select()
 .from(quizTemplates)
 .where(eq(quizTemplates.id, templateId))
 .limit(1);

 if (!template) {
 return NextResponse.json({ error: 'Template not found' }, { status: 404 });
 }

  // The client-supplied course is only a binding claim. Resolve it against the
  // canonical/legacy identity and reject a template from another course before
  // reading or writing any student attempt state.
  const courseIdentity = await resolveCourseIdentity(courseId);
  if (!courseIdentity || !matchesCourseIdentity(template.courseId, courseIdentity)) {
    return NextResponse.json(
      { error: 'Forbidden: Template does not belong to this course' },
      { status: 403 },
    );
  }

  const role = (session.user as { role?: string | null }).role;
  // The bound, active course is the authorization boundary. In particular,
  // a session role must never grant staff access without the central resolver
  // confirming an admin role or an active tutor assignment for this course.
  const access = await resolveCourseAccess({
    courseId: courseIdentity.primaryId,
    userId: studentId,
    roleHint: role,
  });
  const isStaff = access.tier === 'staff';
  if (!access.hasCourseAccess) {
    return NextResponse.json({ error: 'Akses mata kuliah ini belum tersedia.' }, { status: 403 });
  }
  let freeQuizPolicy: FreeQuizPolicy | null = null;
  if (!canAccessStudentQuizTemplate(access, template)) {
    return NextResponse.json({ error: 'Kuis ini belum tersedia.' }, { status: 403 });
  }
  if (!isStaff) {
    freeQuizPolicy = await resolveFreeQuizPolicy(template, access);
    if (!freeQuizPolicy.allowed) {
      return NextResponse.json({ error: freeQuizPolicy.error }, { status: 403 });
    }
  }
  if (template.status === 'draft' && !isStaff) {
    return NextResponse.json({ error: 'Template kuis belum dipublikasi.' }, { status: 403 });
  }
  if (!isStaff && (template.category === 'simulation' || matchesCourseIdentity(PKA_COURSE_ID, courseIdentity)) && !await isPkaStageAttemptAllowed(studentId, templateId)) {
    return NextResponse.json({ error: 'Tahap simulasi belum tersedia.' }, { status: 403 });
  }

  // The native caller reloads the owned attempt after a replay. Check access
  // before returning an existing reservation, even after the quiz has closed.
  const sameAttempt = and(eq(studentQuizAttempts.id, attemptId), eq(studentQuizAttempts.studentId, studentId), eq(studentQuizAttempts.templateId, templateId));
  const replay = () => NextResponse.json({ attemptId, templateId, timeLimitSeconds: template.timeLimitSeconds, replayed: true });
  if (requestId) {
    const [previous] = await db.select({ snapshot: studentQuizAttempts.questionsSnapshot }).from(studentQuizAttempts).where(sameAttempt).limit(1);
    if (previous) {
      if (!await canAccessQuizSnapshot(access, previous.snapshot)) return NextResponse.json({ error: 'Akses kuis tidak tersedia.' }, { status: 403 });
      return replay();
    }
  }

 const now = new Date();
 if (template.manualStatus === 'closed') {
   return NextResponse.json({ error: 'Kuis telah ditutup secara manual oleh admin.' }, { status: 403 });
 }
 if (template.manualStatus === 'scheduled') {
   if (template.openAt && now < new Date(template.openAt)) {
     return NextResponse.json({ error: 'Kuis belum dibuka.' }, { status: 403 });
   }
   if (template.closeAt && now > new Date(template.closeAt)) {
     return NextResponse.json({ error: 'Kuis telah ditutup.' }, { status: 403 });
   }
 }

  const rules = parseSelectionRules(template.selectionRules);
  const rawFixedQuestionIds = rules?.fixedQuestionIds
    ?? rules?.fixed_question_ids
    ?? rules?.questionIds
    ?? rules?.question_ids;
  const declaredFixedQuestionIds = Array.isArray(rawFixedQuestionIds)
    ? rawFixedQuestionIds.map((id) => typeof id === 'string' ? id.trim() : '')
    : null;
  const hasMalformedFixedQuestionIds = rawFixedQuestionIds !== undefined
    && (!declaredFixedQuestionIds
      || declaredFixedQuestionIds.some((id) => !id)
      || new Set(declaredFixedQuestionIds).size !== declaredFixedQuestionIds.length);
  if (hasMalformedFixedQuestionIds) {
    return NextResponse.json(
      { error: 'Daftar soal tetap kuis tidak valid.' },
      { status: 422 },
    );
  }
  const fixedQuestionIds = declaredFixedQuestionIds ? [...new Set(declaredFixedQuestionIds)] : [];
  const quizEligibilityCondition = or(
    eq(aiQuestionBank.origin, 'zyx_original'),
    eq(aiQuestionBank.origin, 'itb_example'),
    eq(aiQuestionBank.quizEligible, true),
  );
  const freePolicy = freeQuizPolicy;
  const isFreeQuiz = freePolicy?.tier === 'free';
  const freeQuestionCondition = isFreeQuiz
    ? await freeQuizQuestionScope(access, template.selectionRules)
    : undefined;

  let selected: any[] = [];

  if (fixedQuestionIds && fixedQuestionIds.length > 0) {
    selected = await db
      .select()
      .from(aiQuestionBank)
      .where(
        and(
          eq(aiQuestionBank.courseId, template.courseId),
          eq(aiQuestionBank.reviewStatus, 'published'),
          quizEligibilityCondition,
          inArray(aiQuestionBank.id, fixedQuestionIds),
          freeQuestionCondition,
        )
      );
    // Sort selected questions in the order of fixedQuestionIds
    selected.sort((a, b) => fixedQuestionIds.indexOf(a.id) - fixedQuestionIds.indexOf(b.id));
  } else {
    const totalCount = rules.count || 10;
    const explicitProportions = rules.difficulty_proportions as
      | { easy: number; medium: number; hard: number }
      | undefined;
    const proportions =
      explicitProportions ??
      (await getAdaptiveDifficultyProportions(studentId, template.courseId, totalCount));

    const tags = (rules.tags as string[] | undefined) || [];
    const tagConditions = tags.map(
      (tag) => sql`exists (select 1 from jsonb_array_elements_text(${aiQuestionBank.tags}::jsonb) as tag_value where tag_value = ${tag})`
    );
    const tagCondition = tags.length > 0 ? or(...tagConditions) : undefined;

    // Build question set from bank using difficulty proportions
    const questionsByDifficulty = await Promise.all(
      Object.entries(proportions).map(([diff, count]) =>
        db
          .select()
          .from(aiQuestionBank)
          .where(
            and(
              eq(aiQuestionBank.courseId, template.courseId),
              eq(aiQuestionBank.reviewStatus, 'published'),
              quizEligibilityCondition,
              eq(aiQuestionBank.difficulty, diff as 'easy' | 'medium' | 'hard'),
              tagCondition,
              freeQuestionCondition,
            ),
          )
          .orderBy(sql`RANDOM()`)
          .limit(count),
      ),
    );

    selected = questionsByDifficulty.flat();

    // Fallback: If under-fetched due to difficulty proportions count mismatch, fill from remaining questions matching tags
    if (selected.length < totalCount) {
      const selectedIds = selected.map((q) => q.id);
      const extraNeeded = totalCount - selected.length;

      const extraQuestions = await db
        .select()
        .from(aiQuestionBank)
        .where(
          and(
            eq(aiQuestionBank.courseId, template.courseId),
            eq(aiQuestionBank.reviewStatus, 'published'),
            quizEligibilityCondition,
            selectedIds.length > 0 ? notInArray(aiQuestionBank.id, selectedIds) : undefined,
            tagCondition,
            freeQuestionCondition,
          ),
        )
        .orderBy(sql`RANDOM()`)
        .limit(extraNeeded);

      selected = [...selected, ...extraQuestions];
    }

    // Shuffle selected questions
    selected = selected.sort(() => Math.random() - 0.5);
  }

  if (fixedQuestionIds.length > 0 && selected.length !== fixedQuestionIds.length) {
    return NextResponse.json(
      { error: 'Sebagian soal tetap kuis sudah tidak tersedia.' },
      { status: 422 },
    );
  }

 if (selected.length === 0) {
 return NextResponse.json(
 { error: 'No published questions available for this template' },
 { status: 422 },
 );
 }

  const canonicalRows = courseIdentity.canonicalId
    ? await db.select().from(soal).where(and(inArray(soal.id, selected.map((q) => q.id)), eq(soal.mataKuliahId, courseIdentity.canonicalId)))
    : [];
  const canonicalById = new Map(canonicalRows.map((row) => [row.id, row]));

  // Build deep snapshot (includes answers ; stored server-side only)
  const snapshot = selected.map((q) => {
    const canonical = canonicalById.get(q.id);
    const provenance = canonical && canonicalObjectiveProvenance(
      { ...q, options: Array.isArray(q.options) && publicOptionTexts(q.options).length === q.options.length ? publicOptionTexts(q.options) : null }, canonical, courseIdentity.canonicalId,
    );
    return {
      id: q.id,
      ...questionProvenanceSnapshot(q),
      prompt: q.prompt,
      promptUi: sanitizeQuizPromptUi(q.promptUi),
      question_type: q.questionType,
      options: publicOptionTexts(q.options),
      correct_indices: q.correctIndices,
      acceptable_answers: q.acceptableAnswers,
      explanation: q.explanation,
      ...(q.english ? { english: q.english } : {}),
      difficulty: q.difficulty,
      ...(assessmentV2Enabled
        ? { stable_option_ids: buildStableOptionIds(q.id, Array.isArray(q.options) ? q.options.length : 0) }
        : {}),
      ...(provenance ? { gamificationProvenance: provenance } : {}),
    };
  });

  // E2: snapshot current mastery for every concept this quiz covers (before/after delta).
  let masteryBefore: Record<string, number> | null = null;
  const koIds = Array.from(new Set(selected.map((q) => q.knowledgeObjectId).filter((x): x is string => !!x)));
  if (koIds.length > 0) {
    const koRows = await db
      .select({ conceptName: knowledgeObjects.conceptName })
      .from(knowledgeObjects)
      .where(inArray(knowledgeObjects.id, koIds));
    const conceptNames = Array.from(new Set(koRows.map((k) => k.conceptName.trim())));
    if (conceptNames.length > 0) {
      const masteryRows = await db
        .select({ conceptName: studentConceptMastery.conceptName, masteryScore: studentConceptMastery.masteryScore })
        .from(studentConceptMastery)
        .where(
          and(
            eq(studentConceptMastery.studentId, studentId),
            eq(studentConceptMastery.courseId, template.courseId),
            inArray(studentConceptMastery.conceptName, conceptNames),
          ),
        );
      const scoreByConcept = new Map(masteryRows.map((r) => [r.conceptName.trim(), r.masteryScore]));
      masteryBefore = {};
      for (const name of conceptNames) {
        masteryBefore[name] = scoreByConcept.get(name) ?? 0;
      }
    }
  }

  const created = await db.transaction(async (tx) => {
    // Enforce max attempts under the same user lock as quiz submission.
    await lockQuestionExposureUser(tx, studentId);
    if (requestId) {
      const [previous] = await tx.select({ snapshot: studentQuizAttempts.questionsSnapshot }).from(studentQuizAttempts).where(sameAttempt).limit(1);
      if (previous) return await canAccessQuizSnapshot(access, previous.snapshot, tx) ? 'replayed' : 'forbidden';
    }
    if (!await hasQuizAttemptCapacity(tx, studentId, templateId, true)) return false;
    const openedDiscussionBeforeCompletion = await hasOpenedDiscussionBeforeCompletion({
      userId: studentId,
      assessmentKind: 'quiz',
      assessmentId: templateId,
      executor: tx,
    });
    const leaderboardEligible = computeLeaderboardEligibility({
      openedDiscussionBeforeCompletion,
    });
    const startedAt = new Date();
    await tx.insert(studentQuizAttempts).values({
      id: attemptId,
      studentId,
      templateId,
      status: 'in_progress',
      questionsSnapshot: snapshot as unknown as Record<string, unknown>,
      answersSnapshot: null,
      masteryBefore,
      leaderboardEligible,
      startedAt,
    });
    await dualWriteQuizAttempt(tx, {
      id: attemptId,
      templateId,
      studentId,
      status: 'in_progress',
      questionsSnapshot: snapshot,
      answersSnapshot: null,
      startedAt,
      submittedAt: null,
    }, studentId);
    const selectedIds = selected.map((q) => q.id);
    await lockQuestionBankRows(tx, selectedIds);
    await tx.update(aiQuestionBank)
      .set({ useCount: sql`${aiQuestionBank.useCount} + 1` })
      .where(inArray(aiQuestionBank.id, selectedIds));
    return true;
  });
  if (created === 'replayed') return replay();
  if (created === 'forbidden') return NextResponse.json({ error: 'Akses kuis tidak tersedia.' }, { status: 403 });
  if (!created) {
    return NextResponse.json({ error: 'Max attempts reached' }, { status: 409 });
  }

  // Return questions WITHOUT correct_indices, correctIndex, correctIndices,
  // acceptableAnswers, or option-level answer markers to the client.
  const locale = await getAppLocale();
  const clientQuestions = snapshot.map((q) => localizeAssessmentQuestion(q, locale)).map((q, index) => ({
    id: q.id,
    ...questionProvenanceSnapshot(q),
    prompt: q.prompt,
    promptUi: q.promptUi,
    question_type: q.question_type,
    options: publicOptionTexts(q.options),
    difficulty: q.difficulty,
    tags: Array.isArray(selected[index].tags)
      ? selected[index].tags.filter((tag: unknown) => typeof tag === "string")
      : [],
    ...(q.stable_option_ids ? { stable_option_ids: q.stable_option_ids } : {}),
  }));

 return NextResponse.json(
 {
 attemptId,
 templateId,
 timeLimitSeconds: template.timeLimitSeconds,
 questions: clientQuestions,
 },
 { status: 201 },
 );
}

export async function GET(req: NextRequest) {
 const session = await auth.api.getSession({ headers: await headers() });
 if (!session?.user) {
 return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
 }

 const { searchParams } = new URL(req.url);
 const templateId = searchParams.get('templateId');

 const conditions = [eq(studentQuizAttempts.studentId, session.user.id)];
 if (templateId) conditions.push(eq(studentQuizAttempts.templateId, templateId));

 // Bare select() calls are retained in this handler: completed-attempt
 // serialization spreads the whole attempt row into the response, so
 // projecting attempt columns would change the response shape.
 const attempts = await db
 .select()
 .from(studentQuizAttempts)
 .where(and(...conditions))
 .orderBy(desc(studentQuizAttempts.startedAt))
 .limit(50);

  const templateIds = [...new Set(attempts.map((attempt) => attempt.templateId))];
  if (templateId) templateIds.push(templateId);
  const templates = templateIds.length > 0
    ? await db
      .select()
      .from(quizTemplates)
      .where(inArray(quizTemplates.id, [...new Set(templateIds)]))
    : [];
  const uniqueCourseIds = [...new Set(templates.map((template) => template.courseId.trim()))].filter(Boolean);
  const accessByCourseId = await resolveCourseAccessBatch(session.user.id, uniqueCourseIds);
  const accessByTemplate = new Map<string, CourseAccessResult>();
  for (const template of templates) {
    const access = accessByCourseId.get(template.courseId.trim());
    if (access) accessByTemplate.set(template.id, access);
  }
  const policyEntries = await Promise.all(
    templates.map(async (template) => [
      template.id,
      await (async (): Promise<FreeQuizPolicy> => {
        // Resolve staff access against the template's already bound active
        // course. A tutor assignment is required; raw session role strings do
        // not grant access to another course's attempts. Access for every
        // template course was resolved once above; templates sharing a
        // course share that result.
        const access = accessByCourseId.get(template.courseId.trim());
        if (!access || !access.hasCourseAccess) {
          return {
            tier: access?.tier ?? 'anonymous',
            allowed: false,
            chapterIds: [],
            error: 'Akses mata kuliah ini belum tersedia.',
          };
        }
        const isStaff = access.tier === 'staff';
        if (!canAccessStudentQuizTemplate(access, template)) {
          return { tier: access.tier, allowed: false, chapterIds: [], error: 'Kuis ini belum tersedia.' };
        }
        if (template.status === 'draft' && !isStaff) {
          return {
            tier: access.tier,
            allowed: false,
            chapterIds: [],
            error: 'Template kuis belum dipublikasi.',
          };
        }
        if (isStaff) {
          return { tier: 'staff', allowed: true, chapterIds: [] };
        }
        return await resolveFreeQuizPolicy(template, access);
      })(),
    ] as const),
  );
  const policyByTemplate = new Map(policyEntries);
  const requestedPolicy = templateId ? policyByTemplate.get(templateId) : undefined;
  if (requestedPolicy && !requestedPolicy.allowed) {
    return NextResponse.json({ error: requestedPolicy.error }, { status: 403 });
  }

  const allowedAttempts = new Set<string>();
  await Promise.all(templates.map(async (template) => {
    const access = accessByTemplate.get(template.id);
    if (!access || !policyByTemplate.get(template.id)?.allowed) return;
    const group = attempts.filter((attempt) => attempt.templateId === template.id);
    const allowed = await canAccessQuizSnapshots(access, group.map((attempt) => attempt.questionsSnapshot));
    group.forEach((attempt, index) => { if (allowed[index]) allowedAttempts.add(attempt.id); });
  }));
  const visibleAttempts = attempts.filter((attempt) => allowedAttempts.has(attempt.id));

 const templateById = new Map(templates.map((template) => [template.id, template]));
 const locale = await getAppLocale();
 const serializedAttempts = visibleAttempts.map((attempt) => serializeStudentQuizAttempt(attempt, {
   locale,
   releaseState: canViewAttemptDiscussion(templateById.get(attempt.templateId), attempt.status) ? 'released' : 'hidden',
 }));
 try {
   await db.transaction(async tx => {
     for (const attempt of visibleAttempts) {
       if (!canViewAttemptDiscussion(templateById.get(attempt.templateId), attempt.status)) continue;
       const questionIds = Array.isArray(attempt.questionsSnapshot) ? attempt.questionsSnapshot.flatMap(q => q && typeof q === 'object' && typeof q.id === 'string' ? [q.id] : []) : [];
       await recordAttemptDisclosures(tx, { userId: session.user.id, attemptId: attempt.id, questionIds, occurredAt: new Date(), requestId: crypto.randomUUID() });
     }
   });
 } catch {
   return NextResponse.json({ error: 'Pembahasan belum tersedia. Coba lagi.' }, { status: 500 });
 }
 return NextResponse.json(serializedAttempts.map(stripAnswerMarkers));
}
