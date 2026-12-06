import "server-only";
import { db } from "@/db";
import { recordAuthorizedGlobalDisclosures } from "@/lib/gamification/question-exposure";
import { aiQuestionBank, courses, questionOptionStats } from "@/db/schema";
import { and, asc, desc, eq, gte, inArray, sql } from "drizzle-orm";

interface DistractorEntry {
  optionIndex: number;
  kind: string;
  misconceptionKoId: string | null;
  label: string;
}

export interface DistractorQuestion {
  id: string;
  prompt: string;
  course: string;
  total: number;
  options: { text: string; percentage: number; isCorrect: boolean; misconception: string | null }[];
}

export interface DistractorsPage {
  questions: DistractorQuestion[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const DISTRACTORS_PAGE_SIZE = 30;

const QUESTION_TOTAL_INDEX = -1;

export function normalizeDistractorsPage(value: unknown): number {
  const page = typeof value === "string" ? Number(value) : value;
  return typeof page === "number" && Number.isSafeInteger(page) && page >= 1 ? page : 1;
}

export function clampDistractorsPage(requestedPage: number, total: number, pageSize: number = DISTRACTORS_PAGE_SIZE) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, requestedPage), totalPages);
  return { page, totalPages };
}

// The sentinel row (optionIndex -1) holds the question level denominator, as
// in lib/option-stats.ts. The unique constraint on (questionId, optionIndex)
// means the filtered sum is that single row value, matching the previous
// in-memory grouping where the sentinel row set the total.
const questionTotalAttempts = () =>
  sql<number>`coalesce(sum(${questionOptionStats.totalAttempts}) filter (where ${questionOptionStats.optionIndex} = ${QUESTION_TOTAL_INDEX}), 0)`;

export function distractorTotalsQuery(database: Pick<typeof db, "select">) {
  const grouped = () =>
    database
      .select({ id: questionOptionStats.questionId })
      .from(questionOptionStats)
      .innerJoin(aiQuestionBank, eq(aiQuestionBank.id, questionOptionStats.questionId))
      .groupBy(questionOptionStats.questionId)
      .having(sql`coalesce(sum(${questionOptionStats.totalAttempts}) filter (where ${questionOptionStats.optionIndex} = ${QUESTION_TOTAL_INDEX}), 0) > 0`);
  return {
    count: () => database.select({ total: sql<number>`count(*)` }).from(grouped().as("distractor_questions")),
    page: (limit: number, offset: number) =>
      database
        .select({ id: questionOptionStats.questionId, total: questionTotalAttempts() })
        .from(questionOptionStats)
        .innerJoin(aiQuestionBank, eq(aiQuestionBank.id, questionOptionStats.questionId))
        .groupBy(questionOptionStats.questionId)
        .having(sql`coalesce(sum(${questionOptionStats.totalAttempts}) filter (where ${questionOptionStats.optionIndex} = ${QUESTION_TOTAL_INDEX}), 0) > 0`)
        // Equal totals previously had undefined order. ID ascending makes page boundaries deterministic.
        .orderBy(desc(questionTotalAttempts()), asc(questionOptionStats.questionId))
        .limit(limit)
        .offset(offset),
  };
}

export function distractorOptionCountsQuery(database: Pick<typeof db, "select">, questionIds: readonly string[]) {
  return database
    .select({
      questionId: questionOptionStats.questionId,
      optionIndex: questionOptionStats.optionIndex,
      selectedCount: questionOptionStats.selectedCount,
    })
    .from(questionOptionStats)
    .where(and(inArray(questionOptionStats.questionId, [...questionIds]), gte(questionOptionStats.optionIndex, 0)));
}

export async function readDistractors(userId: string, input: { page?: unknown } = {}): Promise<DistractorsPage> {
  const requestedPage = normalizeDistractorsPage(input.page);
  const totals = distractorTotalsQuery(db);
  const [countRow] = await totals.count();
  const total = Number(countRow?.total ?? 0);
  const { page, totalPages } = clampDistractorsPage(requestedPage, total);

  const pageRows = total > 0 ? await totals.page(DISTRACTORS_PAGE_SIZE, (page - 1) * DISTRACTORS_PAGE_SIZE) : [];
  const pageIds = pageRows.map((row) => row.id);

  const [questions, optionCounts] = pageIds.length
    ? await Promise.all([
        db
          .select({
            id: aiQuestionBank.id,
            courseId: aiQuestionBank.courseId,
            prompt: aiQuestionBank.prompt,
            options: aiQuestionBank.options,
            correctIndices: aiQuestionBank.correctIndices,
            distractorMap: aiQuestionBank.distractorMap,
          })
          .from(aiQuestionBank)
          .where(inArray(aiQuestionBank.id, pageIds)),
        distractorOptionCountsQuery(db, pageIds),
      ])
    : [[], []] as const;
  const questionMap = new Map(questions.map((q) => [q.id, q]));

  const courseIds = [...new Set(questions.map((q) => q.courseId))];
  const courseRows = courseIds.length
    ? await db.select({ id: courses.id, title: courses.title }).from(courses).where(inArray(courses.id, courseIds))
    : [];
  const courseMap = Object.fromEntries(courseRows.map((c) => [c.id, c.title]));

  const countsByQuestion = new Map<string, Map<number, number>>();
  for (const row of optionCounts) {
    const counts = countsByQuestion.get(row.questionId) ?? new Map<number, number>();
    counts.set(Number(row.optionIndex), Number(row.selectedCount));
    countsByQuestion.set(row.questionId, counts);
  }

  // Questions with no bank row were dropped by the previous reader. The inner
  // join in the totals query already excludes them; keep the filter here so the
  // returned page and the disclosed set stay identical.
  const ordered = pageRows.filter((row) => questionMap.has(row.id));
  const totalByQuestion = new Map(pageRows.map((row) => [row.id, Number(row.total)]));

  await db.transaction(tx => recordAuthorizedGlobalDisclosures(tx, { userId, questions: ordered.map((row) => { const question = questionMap.get(row.id)!; return { questionId: question.id, courseId: question.courseId }; }), requestId: crypto.randomUUID() }));

  return {
    questions: ordered.map((row) => {
      const question = questionMap.get(row.id)!;
      const aggTotal = totalByQuestion.get(row.id) ?? 0;
      const counts = countsByQuestion.get(row.id);
      const options = (question.options as string[]) ?? [];
      const correct = new Set((question.correctIndices as number[]) ?? []);
      const distractors = (question.distractorMap as DistractorEntry[] | null) ?? [];
      const labels = new Map(distractors.map((entry) => [entry.optionIndex, entry]));
      return {
        id: row.id,
        prompt: question.prompt,
        course: courseMap[question.courseId] ?? question.courseId,
        total: aggTotal,
        options: options.map((text, index) => {
          const tag = labels.get(index);
          const isCorrect = correct.has(index);
          return {
            text,
            percentage: Math.round(((counts?.get(index) ?? 0) / aggTotal) * 100),
            isCorrect,
            misconception: !isCorrect && tag?.kind === "misconception" ? tag.label : null,
          };
        }),
      };
    }),
    total,
    page,
    pageSize: DISTRACTORS_PAGE_SIZE,
    totalPages,
  };
}
