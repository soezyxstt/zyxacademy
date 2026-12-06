import { afterAll, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";
import * as schema from "@/db/schema";
import { createPostgresTestDb } from "../helpers/postgres";

const { client, testDb } = await createPostgresTestDb();
let session: { user: { id: string; role: string } } | null = null;
mock.module("@/db", () => ({ db: testDb }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession: async () => session } } }));
mock.module("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined }),
}));
const { resolveCourseAccess, resolveCourseAccessBatch } = await import("@/lib/student/course-access");
const { GET: listAttempts } = await import("@/app/api/quiz/attempts/route");
afterAll(() => client.close());

test("attempts list resolves multi-course access in one batch without changing visibility", async () => {
  await testDb.insert(schema.user).values({ id: "batch-student", name: "batch", email: "batch-student@test.local", role: "student" as const });
  await testDb.insert(schema.pengguna).values([{ id: "batch-student", status: "active" }]);
  await testDb.insert(schema.peran).values({ id: "batch-role-murid", code: "murid" });
  await testDb.insert(schema.penggunaPeran).values([{ id: "batch-membership", penggunaId: "batch-student", peranId: "batch-role-murid", source: "test" }]);
  await testDb.insert(schema.courses).values([
    { id: "batch-a-course", title: "Course A", category: "Fisika" },
    { id: "batch-b-course", title: "Course B", category: "Fisika" },
    { id: "batch-c-course", title: "Course C", category: "Fisika" },
  ]);
  await testDb.insert(schema.mataKuliah).values([
    { id: "batch-a-canonical", code: "BATA", title: "Course A", legacyCourseId: "batch-a-course" },
    { id: "batch-b-canonical", code: "BATB", title: "Course B", legacyCourseId: "batch-b-course" },
    { id: "batch-c-canonical", code: "BATC", title: "Course C", legacyCourseId: "batch-c-course", status: "archived" },
  ]);
  await testDb.insert(schema.bab).values([
    { id: "batch-a-bab", mataKuliahId: "batch-a-canonical", code: "1", title: "A first", orderIndex: 1 },
    { id: "batch-b-bab-1", mataKuliahId: "batch-b-canonical", code: "1", title: "B first", orderIndex: 1 },
    { id: "batch-b-bab-2", mataKuliahId: "batch-b-canonical", code: "2", title: "B second", orderIndex: 2 },
  ]);
  await testDb.insert(schema.pendaftaranMurid).values({ id: "batch-a-enrollment", penggunaId: "batch-student", mataKuliahId: "batch-a-canonical", status: "active" });
  await testDb.insert(schema.soal).values({ id: "batch-q-b", mataKuliahId: "batch-b-canonical", babId: "batch-b-bab-1", status: "published", creatorId: "batch-student", questionType: "multiple_choice", prompt: "B prompt", difficulty: "easy", cognitiveLevel: "apply", reasoningPattern: "test", generationHash: "batch-q-b" });
  await testDb.insert(schema.aiQuestionBank).values({ id: "batch-q-b", courseId: "batch-b-course", prompt: "B prompt", options: ["A", "B"], correctIndices: [0], explanation: "secret answer", reviewStatus: "published" });
  await testDb.insert(schema.quizTemplates).values([
    { id: "batch-a-quiz-1", courseId: "batch-a-course", title: "A1", category: "chapter", visibility: "paid", status: "published", selectionRules: {} },
    { id: "batch-a-quiz-2", courseId: "batch-a-course", title: "A2", category: "chapter", visibility: "paid", status: "published", selectionRules: {} },
    { id: "batch-b-quiz", courseId: "batch-b-course", title: "B", category: "chapter", visibility: "free", status: "published", selectionRules: { chapterId: "batch-b-bab-1" } },
    { id: "batch-b-draft", courseId: "batch-b-course", title: "B draft", category: "chapter", visibility: "free", status: "draft", selectionRules: { chapterId: "batch-b-bab-1" } },
    { id: "batch-c-quiz", courseId: "batch-c-course", title: "C", category: "chapter", visibility: "free", status: "published", selectionRules: {} },
  ]);
  const question = (id: string, prompt: string) => ({ id, prompt, options: ["A", "B"], correct_indices: [0], explanation: "SECRET ANSWER" });
  await testDb.insert(schema.studentQuizAttempts).values([
    { id: "batch-a-attempt-1", studentId: "batch-student", templateId: "batch-a-quiz-1", questionsSnapshot: [question("batch-q-a1", "A1 prompt")], status: "completed" },
    { id: "batch-a-attempt-2", studentId: "batch-student", templateId: "batch-a-quiz-2", questionsSnapshot: [question("batch-q-a2", "A2 prompt")], status: "completed" },
    { id: "batch-b-attempt", studentId: "batch-student", templateId: "batch-b-quiz", questionsSnapshot: [question("batch-q-b", "B prompt")], status: "completed" },
    { id: "batch-b-draft-attempt", studentId: "batch-student", templateId: "batch-b-draft", questionsSnapshot: [question("batch-q-b", "B draft prompt")], status: "completed" },
    { id: "batch-c-attempt", studentId: "batch-student", templateId: "batch-c-quiz", questionsSnapshot: [question("batch-q-c", "C prompt")], status: "completed" },
  ]);

  const now = new Date("2026-01-01T00:00:00Z");
  const courseIds = ["batch-a-course", "batch-a-canonical", "batch-b-course", "batch-b-canonical", "batch-c-course", "batch-c-canonical"];
  const batch = await resolveCourseAccessBatch("batch-student", courseIds, { now, executor: testDb });
  for (const courseId of courseIds) {
    expect(batch.get(courseId)).toEqual(await resolveCourseAccess({ courseId, userId: "batch-student", now }, testDb));
  }
  expect(batch.get("batch-a-course")?.tier).toBe("enrolled");
  expect(batch.get("batch-b-course")).toMatchObject({ tier: "free", hasCourseAccess: true, hasFullContentAccess: false });
  expect(batch.get("batch-c-course")).toMatchObject({ hasCourseAccess: false, reason: "COURSE_INACTIVE" });

  session = { user: { id: "batch-student", role: "student" } };
  const list = await listAttempts(new NextRequest("http://localhost/api/quiz/attempts"));
  expect(list.status).toBe(200);
  const body = await list.json();
  const ids = body.map((attempt: { id: string }) => attempt.id);
  expect(ids).toContain("batch-a-attempt-1");
  expect(ids).toContain("batch-a-attempt-2");
  expect(ids).toContain("batch-b-attempt");
  expect(ids).not.toContain("batch-b-draft-attempt");
  expect(ids).not.toContain("batch-c-attempt");
  const text = JSON.stringify(body);
  expect(text).toContain("A1 prompt");
  expect(text).toContain("B prompt");
  expect(text).not.toContain("C prompt");
  expect(text).not.toContain("SECRET");

  const deniedCourse = await listAttempts(new NextRequest("http://localhost/api/quiz/attempts?templateId=batch-c-quiz"));
  expect(deniedCourse.status).toBe(403);
  expect((await deniedCourse.json()).error).toBe("Akses mata kuliah ini belum tersedia.");

  const draft = await listAttempts(new NextRequest("http://localhost/api/quiz/attempts?templateId=batch-b-draft"));
  expect(draft.status).toBe(403);

  const allowed = await listAttempts(new NextRequest("http://localhost/api/quiz/attempts?templateId=batch-a-quiz-2"));
  expect(allowed.status).toBe(200);
  expect((await allowed.json()).map((attempt: { id: string }) => attempt.id)).toEqual(["batch-a-attempt-2"]);
});
