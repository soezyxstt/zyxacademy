import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { getTableConfig } from "drizzle-orm/pg-core";
import { aiQuestionBank, courses, questionOptionStats } from "../../db/schema";
import type { db as AppDb } from "../../db";

mock.module("server-only", () => ({}));
mock.module("@/db", () => ({
  db: {
    select: () => {
      throw new Error("real db must not be used in this test");
    },
  },
}));
mock.module("@/lib/gamification/question-exposure", () => ({
  recordAuthorizedGlobalDisclosures: async () => {},
}));

const {
  DISTRACTORS_PAGE_SIZE,
  clampDistractorsPage,
  distractorOptionCountsQuery,
  distractorTotalsQuery,
  normalizeDistractorsPage,
} = await import("../../app/(admin)/admin/(eval)/distractors/distractors-read-model");

const client = new PGlite();
const database = drizzle(client) as unknown as Pick<typeof AppDb, "select">;

interface StatRow {
  questionId: string;
  optionIndex: number;
  selectedCount: number;
  totalAttempts: number;
}

const statRows: StatRow[] = [
  { questionId: "q-a", optionIndex: -1, selectedCount: 0, totalAttempts: 20 },
  { questionId: "q-a", optionIndex: 0, selectedCount: 2, totalAttempts: 0 },
  { questionId: "q-a", optionIndex: 1, selectedCount: 3, totalAttempts: 0 },
  { questionId: "q-a", optionIndex: 2, selectedCount: 14, totalAttempts: 0 },
  { questionId: "q-a", optionIndex: 3, selectedCount: 1, totalAttempts: 0 },
  { questionId: "q-b", optionIndex: -1, selectedCount: 0, totalAttempts: 20 },
  { questionId: "q-b", optionIndex: 0, selectedCount: 5, totalAttempts: 0 },
  { questionId: "q-b", optionIndex: 1, selectedCount: 15, totalAttempts: 0 },
  { questionId: "q-c", optionIndex: -1, selectedCount: 0, totalAttempts: 7 },
  { questionId: "q-c", optionIndex: 0, selectedCount: 7, totalAttempts: 0 },
  { questionId: "q-d", optionIndex: -1, selectedCount: 0, totalAttempts: 0 },
  { questionId: "q-d", optionIndex: 0, selectedCount: 3, totalAttempts: 0 },
  { questionId: "q-e", optionIndex: 0, selectedCount: 9, totalAttempts: 0 },
  { questionId: "q-orphan", optionIndex: -1, selectedCount: 0, totalAttempts: 999 },
  { questionId: "q-orphan", optionIndex: 0, selectedCount: 999, totalAttempts: 0 },
  { questionId: "q-f", optionIndex: -1, selectedCount: 0, totalAttempts: 1 },
  { questionId: "q-f", optionIndex: 1, selectedCount: 1, totalAttempts: 0 },
];

const bankIds = new Set(["q-a", "q-b", "q-c", "q-d", "q-e", "q-f"]);

// Previous in-memory grouping, replicated to prove the SQL aggregate is identical.
function legacyTotals(rows: readonly StatRow[]) {
  const byQuestion = new Map<string, { total: number; counts: Map<number, number> }>();
  for (const row of rows) {
    const entry = byQuestion.get(row.questionId) ?? { total: 0, counts: new Map<number, number>() };
    if (row.optionIndex === -1) {
      entry.total = row.totalAttempts;
    } else {
      entry.counts.set(row.optionIndex, row.selectedCount);
    }
    byQuestion.set(row.questionId, entry);
  }
  return [...byQuestion.entries()]
    .filter(([id, agg]) => agg.total > 0 && bankIds.has(id))
    .sort((a, b) => b[1].total - a[1].total)
    .map(([id, agg]) => ({ id, total: agg.total, counts: agg.counts }));
}

beforeAll(async () => {
  for (const table of [courses, aiQuestionBank, questionOptionStats]) {
    const config = getTableConfig(table);
    await client.exec(`create table "${config.name}" (${config.columns.map((c) => `"${c.name}" ${c.getSQLType()}`).join(", ")})`);
  }
  await client.exec(`
    insert into courses (id, title) values ('c1', 'Fisika Dasar'), ('c2', 'Kimia Dasar');
    insert into ai_question_bank (id, course_id, prompt, options, correct_indices, distractor_map) values
      ('q-a', 'c1', 'Prompt A', '["A","B","C","D"]'::jsonb, '[2]'::jsonb, '[{"optionIndex":0,"kind":"misconception","misconceptionKoId":null,"label":"Trap A"}]'::jsonb),
      ('q-b', 'c1', 'Prompt B', '["X","Y"]'::jsonb, '[1]'::jsonb, '[]'::jsonb),
      ('q-c', 'c2', 'Prompt C', '["P","Q"]'::jsonb, '[0]'::jsonb, '[]'::jsonb),
      ('q-d', 'c2', 'Prompt D', '["P","Q"]'::jsonb, '[0]'::jsonb, '[]'::jsonb),
      ('q-e', 'c2', 'Prompt E', '["P","Q"]'::jsonb, '[0]'::jsonb, '[]'::jsonb),
      ('q-f', 'c2', 'Prompt F', '["P","Q"]'::jsonb, '[1]'::jsonb, '[]'::jsonb);
  `);
  const values = statRows
    .map((row, index) => `('s${index}', '${row.questionId}', 'c1', ${row.optionIndex}, ${row.selectedCount}, ${row.totalAttempts})`)
    .join(", ");
  await client.exec(`insert into question_option_stats (id, question_id, course_id, option_index, selected_count, total_attempts) values ${values}`);
});

afterAll(async () => {
  await client.close();
});

test("SQL grouped totals, count and pages match the previous in-memory grouping", async () => {
  const totals = distractorTotalsQuery(database);
  const [countRow] = await totals.count();
  const expected = legacyTotals(statRows);
  expect(Number(countRow.total)).toBe(expected.length);

  const allRows = await totals.page(100, 0);
  expect(allRows.map((row) => row.id)).toEqual(["q-a", "q-b", "q-c", "q-f"]);
  expect(allRows.map((row) => Number(row.total))).toEqual(expected.map((row) => row.total));

  const firstPage = await totals.page(2, 0);
  const secondPage = await totals.page(2, 2);
  expect([...firstPage, ...secondPage].map((row) => row.id)).toEqual(allRows.map((row) => row.id));
  expect(await totals.page(2, 4)).toEqual([]);
});

test("option counts are fetched only for requested ids and percentages match legacy", async () => {
  const rowsA = await distractorOptionCountsQuery(database, ["q-a"]);
  const countsA = new Map(rowsA.map((row) => [Number(row.optionIndex), Number(row.selectedCount)]));
  const [rowA] = await distractorTotalsQuery(database).page(100, 0);
  const totalA = Number(rowA.total);
  expect([0, 1, 2, 3].map((index) => Math.round(((countsA.get(index) ?? 0) / totalA) * 100))).toEqual([10, 15, 70, 5]);

  const rowsB = await distractorOptionCountsQuery(database, ["q-a", "q-b"]);
  expect(new Set(rowsB.map((row) => row.questionId))).toEqual(new Set(["q-a", "q-b"]));
  expect(rowsB.some((row) => row.questionId === "q-orphan")).toBe(false);
});

test("page normalization and clamping follow the admin pagination pattern", () => {
  expect(DISTRACTORS_PAGE_SIZE).toBe(30);
  expect(normalizeDistractorsPage(undefined)).toBe(1);
  expect(normalizeDistractorsPage("2")).toBe(2);
  expect(normalizeDistractorsPage("0")).toBe(1);
  expect(normalizeDistractorsPage("abc")).toBe(1);
  expect(normalizeDistractorsPage(2.5)).toBe(1);
  expect(normalizeDistractorsPage(-1)).toBe(1);
  expect(clampDistractorsPage(99, 4)).toEqual({ page: 1, totalPages: 1 });
  expect(clampDistractorsPage(2, 31)).toEqual({ page: 2, totalPages: 2 });
  expect(clampDistractorsPage(5, 0)).toEqual({ page: 1, totalPages: 1 });
});

test("read model is page scoped and discloses only the returned page", () => {
  const model = readFileSync("app/(admin)/admin/(eval)/distractors/distractors-read-model.ts", "utf8");
  expect(model).not.toContain("db.select().from(questionOptionStats)");
  expect(model).not.toContain("db.select().from(aiQuestionBank)");
  expect(model).not.toContain("db.select().from(courses)");
  expect(model).toContain(".groupBy(questionOptionStats.questionId)");
  expect(model).toContain(".having(");
  expect(model).toContain("filter (where");
  expect(model).toContain("totals.page(DISTRACTORS_PAGE_SIZE, (page - 1) * DISTRACTORS_PAGE_SIZE)");
  expect(model).toContain("inArray(aiQuestionBank.id, pageIds)");
  expect(model).toContain("prompt: aiQuestionBank.prompt");
  expect(model).toContain("inArray(courses.id, courseIds)");
  expect(model).toContain("const ordered = pageRows.filter");
  const disclosure = model.slice(model.indexOf("await db.transaction(tx => recordAuthorizedGlobalDisclosures(tx"));
  expect(disclosure).toContain("questions: ordered.map");
  expect(model.indexOf("await db.transaction(tx => recordAuthorizedGlobalDisclosures(tx")).toBeLessThan(model.lastIndexOf("return {"));

  const page = readFileSync("app/(admin)/admin/(eval)/distractors/page.tsx", "utf8");
  expect(page).toContain("await readDistractors(user.id");
  const route = readFileSync("app/api/native/operations/evaluation/route.ts", "utf8");
  expect(route).toContain("await readDistractors(userId");
  expect(route).toContain('match.search.get("page")');
});
