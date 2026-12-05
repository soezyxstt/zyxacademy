import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { getTableConfig } from "drizzle-orm/pg-core";
import * as schema from "../../db/schema";

const tables = [
  schema.mataKuliah,
  schema.pendaftaranMurid,
  schema.enrollments,
  schema.courses,
  schema.ide,
  schema.artikel,
  schema.diktatMateri,
  schema.soal,
  schema.pemahamanIde,
  schema.pkaRegistrations,
  schema.pkaStageProgress,
  schema.studentQuizAttempts,
];
const client = new PGlite();
const queries: Array<{ query: string; params: unknown[] }> = [];
const db = drizzle(client, {
  logger: {
    logQuery(query: string, params: unknown[]) {
      if (/^select/i.test(query)) queries.push({ query, params });
    },
  },
});
mock.module("@/db", () => ({ db }));

const { getMuridDashboardReadModel } = await import("../../lib/murid/read-model");

async function insert(table: any, values: Record<string, unknown>) {
  const entries = Object.entries(values).map(([key, value]) => [table[key].name, value] as const);
  await client.query(
    `insert into "${getTableConfig(table).name}" (${entries.map(([name]) => `"${name}"`).join(",")}) values (${entries.map((_, i) => `$${i + 1}`).join(",")})`,
    entries.map(([, value]) => value),
  );
}

const enrolledCanonical = new Date("2025-01-01T00:00:00.000Z");
const enrolledLegacy = new Date("2025-02-01T00:00:00.000Z");
const enrolledUnmapped = new Date("2025-02-02T00:00:00.000Z");
const enrolledEmpty = new Date("2025-03-01T00:00:00.000Z");

async function seed() {
  await insert(schema.mataKuliah, { id: "mk-canonical-1", title: "Canonical One" });
  await insert(schema.mataKuliah, { id: "mk-legacy-mapped", title: "Legacy Mapped Canonical", legacyCourseId: "legacy-1" });
  await insert(schema.mataKuliah, { id: "mk-other", title: "Other Canonical", legacyCourseId: "legacy-other" });
  await insert(schema.mataKuliah, { id: "mk-empty", title: "Empty Canonical" });

  await insert(schema.pendaftaranMurid, { id: "pm-1", penggunaId: "student-1", mataKuliahId: "mk-canonical-1", status: "active", startAt: enrolledCanonical });
  await insert(schema.pendaftaranMurid, { id: "pm-pending", penggunaId: "student-1", mataKuliahId: "mk-other", status: "pending", startAt: enrolledCanonical });
  await insert(schema.pendaftaranMurid, { id: "pm-other-student", penggunaId: "student-other", mataKuliahId: "mk-canonical-1", status: "completed", startAt: enrolledCanonical });
  await insert(schema.pendaftaranMurid, { id: "pm-empty", penggunaId: "student-2", mataKuliahId: "mk-empty", status: "completed", startAt: enrolledEmpty });

  await insert(schema.courses, { id: "legacy-1", title: "Legacy One Title" });
  await insert(schema.courses, { id: "legacy-unmapped", title: "Unmapped Legacy" });
  await insert(schema.courses, { id: "legacy-other", title: "Other Legacy" });
  await insert(schema.enrollments, { id: "en-1", userId: "student-1", courseId: "legacy-1", enrolledAt: enrolledLegacy, expiresAt: enrolledLegacy });
  await insert(schema.enrollments, { id: "en-2", userId: "student-1", courseId: "legacy-unmapped", enrolledAt: enrolledUnmapped, expiresAt: enrolledUnmapped });
  await insert(schema.enrollments, { id: "en-duplicate", userId: "student-1", courseId: "legacy-1", enrolledAt: enrolledLegacy, expiresAt: enrolledLegacy });
  await insert(schema.enrollments, { id: "en-other", userId: "student-other", courseId: "legacy-other", enrolledAt: enrolledLegacy, expiresAt: enrolledLegacy });

  await insert(schema.ide, { id: "idea-b", mataKuliahId: "mk-canonical-1", code: "IDE-002", canonicalStatement: "Idea B", version: 2, status: "published" });
  await insert(schema.ide, { id: "idea-a", mataKuliahId: "mk-canonical-1", code: "IDE-001", canonicalStatement: "Idea A", version: 1, status: "published" });
  await insert(schema.ide, { id: "idea-draft", mataKuliahId: "mk-canonical-1", code: "IDE-003", canonicalStatement: "Draft Idea", version: 1, status: "draft" });
  await insert(schema.ide, { id: "idea-legacy-2", mataKuliahId: "mk-legacy-mapped", code: "LEG-002", canonicalStatement: "Legacy Idea Two", version: 3, status: "published" });
  await insert(schema.ide, { id: "idea-legacy-1", mataKuliahId: "mk-legacy-mapped", code: "LEG-001", canonicalStatement: "Legacy Idea One", version: 1, status: "published" });

  await insert(schema.pemahamanIde, { id: "mastery-b", penggunaId: "student-1", ideId: "idea-b", skor: 55, keyakinan: 66, evidenceCount: 3, inputWatermark: "wm-b", algorithmVersion: "per-idea.v1" });
  await insert(schema.pemahamanIde, { id: "mastery-b-other", penggunaId: "student-other", ideId: "idea-b", skor: 99, keyakinan: 99, evidenceCount: 9, inputWatermark: "wm-other", algorithmVersion: "per-idea.v1" });
  await insert(schema.pemahamanIde, { id: "mastery-legacy-1-other", penggunaId: "student-other", ideId: "idea-legacy-1", skor: 88, keyakinan: 77, evidenceCount: 7, inputWatermark: "wm-legacy-other", algorithmVersion: "per-idea.v1" });
  await insert(schema.pemahamanIde, { id: "mastery-legacy-2", penggunaId: "student-1", ideId: "idea-legacy-2", skor: 10, keyakinan: 20, evidenceCount: 1, inputWatermark: "wm-legacy-2", algorithmVersion: "per-idea.v1" });

  await insert(schema.artikel, { id: "art-1", mataKuliahId: "mk-canonical-1", slug: "b-slug", title: "Article B", version: 3, status: "published" });
  await insert(schema.artikel, { id: "art-2", mataKuliahId: "mk-canonical-1", slug: "a-slug", title: "Article A", version: 1, status: "published" });
  await insert(schema.artikel, { id: "art-draft", mataKuliahId: "mk-canonical-1", slug: "draft-slug", title: "Draft Article", version: 1, status: "draft" });
  await insert(schema.artikel, { id: "art-legacy", mataKuliahId: "mk-legacy-mapped", slug: "legacy-article", title: "Legacy Article", version: 2, status: "published" });

  await insert(schema.diktatMateri, { id: "diktat-1", mataKuliahId: "mk-canonical-1", status: "published" });
  await insert(schema.diktatMateri, { id: "diktat-2", mataKuliahId: "mk-canonical-1", status: "published" });
  await insert(schema.diktatMateri, { id: "diktat-draft", mataKuliahId: "mk-canonical-1", status: "draft" });
  await insert(schema.diktatMateri, { id: "diktat-legacy", mataKuliahId: "mk-legacy-mapped", status: "published" });

  await insert(schema.soal, { id: "q-1", mataKuliahId: "mk-canonical-1", status: "published", origin: "zyx_original", quizEligible: false });
  await insert(schema.soal, { id: "q-2", mataKuliahId: "mk-canonical-1", status: "published", origin: "historical_reference", quizEligible: true });
  await insert(schema.soal, { id: "q-3", mataKuliahId: "mk-canonical-1", status: "published", origin: "historical_reference", quizEligible: false });
  await insert(schema.soal, { id: "q-4", mataKuliahId: "mk-canonical-1", status: "draft", origin: "zyx_original", quizEligible: false });
  await insert(schema.soal, { id: "q-5", mataKuliahId: "mk-canonical-1", status: "published", origin: "itb_example", quizEligible: false });
  await insert(schema.soal, { id: "q-legacy-draft", mataKuliahId: "mk-legacy-mapped", status: "draft", origin: "zyx_original", quizEligible: true });

  await insert(schema.pkaRegistrations, { id: "pka-reg-1", userId: "student-1" });
  await insert(schema.pkaStageProgress, { id: "pka-math-2", studentId: "student-1", subject: "matematika", stage: 2, status: "completed", bestScore: 90, passed: true, attemptId: "attempt-2" });
  await insert(schema.pkaStageProgress, { id: "pka-physics-1", studentId: "student-1", subject: "fisika", stage: 1, status: "unlocked", bestScore: null, passed: null, attemptId: null });
  await insert(schema.pkaStageProgress, { id: "pka-math-1", studentId: "student-1", subject: "matematika", stage: 1, status: "completed", bestScore: 80, passed: true, attemptId: "attempt-1" });
  await insert(schema.studentQuizAttempts, { id: "attempt-1", studentId: "student-1", templateId: "template-1" });
  await insert(schema.studentQuizAttempts, { id: "attempt-2", studentId: "student-1", templateId: "template-1" });
  await insert(schema.studentQuizAttempts, { id: "attempt-other", studentId: "student-other", templateId: "template-1" });
}

const unknownMastery = {
  source: "unknown",
  label: "unknown",
  score: null,
  confidence: null,
  evidenceCount: 0,
  inputWatermark: null,
  algorithmVersion: null,
} as const;

function masteryQueries() {
  return queries.filter((entry) => entry.query.includes('"pemahaman_ide"'));
}

function catalogQueries() {
  return queries.filter((entry) => /^select "id", "legacy_course_id" from "mata_kuliah"/i.test(entry.query.trim()));
}

function countQueries(table: string) {
  return queries.filter((entry) => entry.query.includes("count(*)") && entry.query.includes(`"${table}"`));
}

beforeAll(async () => {
  for (const table of tables) {
    const config = getTableConfig(table);
    await client.exec(`create table "${config.name}" (${config.columns.map((column) => `"${column.name}" ${column.getSQLType()}`).join(", ")})`);
  }
});

beforeEach(async () => {
  for (const table of tables) await client.exec(`delete from "${getTableConfig(table).name}"`);
  await seed();
  queries.length = 0;
});

afterAll(async () => {
  await client.close();
});

describe("murid read model batch parity", () => {
  test("parity: produces the characterized read model for mixed enrollments", async () => {
    const model = await getMuridDashboardReadModel("student-1");
    const normalized = {
      ...model,
      pka: { ...model.pka, attemptIds: [...model.pka.attemptIds].sort() },
    };
    expect(normalized).toEqual({
      studentId: "student-1",
      courses: [
        {
          id: "legacy-1",
          canonicalId: "mk-legacy-mapped",
          title: "Legacy One Title",
          enrolledAt: enrolledLegacy.toISOString(),
          ideas: [
            {
              id: "idea-legacy-1",
              code: "LEG-001",
              version: 1,
              title: "Legacy Idea One",
              status: "published",
              mastery: unknownMastery,
            },
            {
              id: "idea-legacy-2",
              code: "LEG-002",
              version: 3,
              title: "Legacy Idea Two",
              status: "published",
              mastery: {
                source: "idea",
                label: "Idea mastery",
                score: 10,
                confidence: 20,
                evidenceCount: 1,
                inputWatermark: "wm-legacy-2",
                algorithmVersion: "per-idea.v1",
              },
            },
          ],
          products: {
            articles: [{ id: "art-legacy", slug: "legacy-article", title: "Legacy Article", version: 2 }],
            diktatCount: 1,
            publishedQuestionCount: 0,
          },
        },
        {
          id: "legacy-unmapped",
          canonicalId: null,
          title: "Unmapped Legacy",
          enrolledAt: enrolledUnmapped.toISOString(),
          ideas: [],
          products: { articles: [], diktatCount: 0, publishedQuestionCount: 0 },
        },
        {
          id: "mk-canonical-1",
          canonicalId: "mk-canonical-1",
          title: "Canonical One",
          enrolledAt: enrolledCanonical.toISOString(),
          ideas: [
            {
              id: "idea-a",
              code: "IDE-001",
              version: 1,
              title: "Idea A",
              status: "published",
              mastery: unknownMastery,
            },
            {
              id: "idea-b",
              code: "IDE-002",
              version: 2,
              title: "Idea B",
              status: "published",
              mastery: {
                source: "idea",
                label: "Idea mastery",
                score: 55,
                confidence: 66,
                evidenceCount: 3,
                inputWatermark: "wm-b",
                algorithmVersion: "per-idea.v1",
              },
            },
          ],
          products: {
            articles: [
              { id: "art-2", slug: "a-slug", title: "Article A", version: 1 },
              { id: "art-1", slug: "b-slug", title: "Article B", version: 3 },
            ],
            diktatCount: 2,
            publishedQuestionCount: 3,
          },
        },
      ],
      pka: {
        registered: true,
        stageProgress: [
          { subject: "fisika", stage: 1, status: "unlocked", bestScore: null, passed: null, attemptId: null },
          { subject: "matematika", stage: 1, status: "completed", bestScore: 80, passed: true, attemptId: "attempt-1" },
          { subject: "matematika", stage: 2, status: "completed", bestScore: 90, passed: true, attemptId: "attempt-2" },
        ],
        attemptIds: ["attempt-1", "attempt-2"],
      },
      compatibility: {
        oldRoutesPreserved: true,
        historicalSnapshotsImmutable: true,
        legacyBaselineLabel: "concept-level baseline",
      },
    });
  });

  test("batches mastery, scopes catalog, and counts with aggregates", async () => {
    await getMuridDashboardReadModel("student-1");

    const mastery = masteryQueries();
    expect(mastery).toHaveLength(2);
    expect(mastery.flatMap((entry) => entry.params)).toContain("student-1");
    expect(mastery.flatMap((entry) => entry.params)).toContain("idea-b");
    expect(mastery.flatMap((entry) => entry.params)).toContain("idea-legacy-2");
    for (const entry of mastery) expect(entry.query).toMatch(/\bin \(/i);

    const catalog = catalogQueries();
    expect(catalog).toHaveLength(1);
    expect(catalog[0]?.query).toMatch(/"legacy_course_id" in \(/i);
    expect(catalog[0]?.params).toContain("legacy-1");
    expect(catalog[0]?.params).toContain("legacy-unmapped");
    expect(catalog[0]?.params).not.toContain("legacy-other");

    expect(countQueries("diktat_materi")).toHaveLength(2);
    expect(countQueries("soal")).toHaveLength(2);
  });

  test("skips catalog and mastery queries for canonical only student with no ideas", async () => {
    const model = await getMuridDashboardReadModel("student-2");
    expect(model).toEqual({
      studentId: "student-2",
      courses: [
        {
          id: "mk-empty",
          canonicalId: "mk-empty",
          title: "Empty Canonical",
          enrolledAt: enrolledEmpty.toISOString(),
          ideas: [],
          products: { articles: [], diktatCount: 0, publishedQuestionCount: 0 },
        },
      ],
      pka: { registered: false, stageProgress: [], attemptIds: [] },
      compatibility: {
        oldRoutesPreserved: true,
        historicalSnapshotsImmutable: true,
        legacyBaselineLabel: "concept-level baseline",
      },
    });
    expect(masteryQueries()).toHaveLength(0);
    expect(catalogQueries()).toHaveLength(0);
    expect(countQueries("diktat_materi")).toHaveLength(1);
    expect(countQueries("soal")).toHaveLength(1);
  });

  test("returns empty courses for unknown student without catalog or mastery queries", async () => {
    const model = await getMuridDashboardReadModel("student-nobody");
    expect(model.courses).toEqual([]);
    expect(model.pka).toEqual({ registered: false, stageProgress: [], attemptIds: [] });
    expect(masteryQueries()).toHaveLength(0);
    expect(catalogQueries()).toHaveLength(0);
  });
});
