import "../helpers/server-only-preload";
import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { createPostgresTestDb } from "../helpers/postgres";
import * as schema from "@/db/schema";
import { quizAttachmentPrefix } from "@/lib/storage/keys";
import { PERAN_SEEDS, membershipIdFor } from "@/lib/auth/peran";
import { projectQuestion, readQuizAnswers } from "@/lib/student/assessment-projection";
import { choice, playerDeadline, restoreAssessmentDraft, toTryoutAnswers } from "../../apps/mobile-native/features/student/assessment/client";
import { assessmentApiPath, type AssessmentPage, type AssessmentPlayer } from "../../packages/native-parity/student/assessment/contract";
import { assessmentFixturePaths, createAssessmentFixtureRequest } from "../../packages/native-parity/student/assessment/fixtures";
import { solutionCollectionFixture } from "@/app/visual-fixtures/solution-collection/fixture";

const learner = "assessment-learner";
const other = "assessment-other";
const denied = "assessment-denied";
const courseId = "assessment-course";
const wrongCourse = "other-course";
const quizId = "assessment-quiz";
const quizQuestion = "quiz-q1";
const tryoutId = "assessment-tryout";
const tryoutQuestion = "tryout-q1";
const quizKey = "ad26ac66-f510-4b9a-8a0c-36dceb88f379";
const tryoutKey = "ad26ac66-f510-4b9a-8a0c-36dceb88f380";
let userId: string | null = learner;
let database: Awaited<ReturnType<typeof createPostgresTestDb>>;
const dbProxy = new Proxy({} as typeof database.testDb, {
  get(_target, key) {
    const db = database.testDb;
    const value = Reflect.get(db, key);
    return typeof value === "function" ? value.bind(db) : value;
  },
});
mock.module("@/db", () => ({ db: dbProxy }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession: async () => userId ? { user: { id: userId, role: "student" } } : null } } }));
mock.module("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
mock.module("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: <Args extends unknown[], Result>(callback: (...args: Args) => Result) => callback }));
mock.module("@/jobs/client", () => ({ queueClient: { send: async () => ({ ids: [] }) } }));
const uploads = new Map<string, string>();
mock.module("@/lib/storage", () => ({ STORAGE_PROVIDER_MODE: "r2", storage: {
  async upload(file: File, _name: string, type: string, { key }: { key: string }) {
    uploads.set(key, type);
    return { key, size: file.size, url: `/attachment-fixture/${key}` };
  },
} }));

let deliveredQuizAttachment: string | undefined;
mock.module("@/app/api/storage/file/[...key]/route", () => ({
  GET: async (_request: Request, { params }: { params: Promise<{ key: string[] }> }) => {
    deliveredQuizAttachment = (await params).key.join("/");
    return new Response("%PDF-1.7", { headers: { "Content-Type": "application/pdf", "Content-Length": "8" } });
  },
}));

import { GET, POST } from "@/app/api/native/student/assessment/[courseId]/[...segments]/route";
import { POST as startLegacyQuiz } from "@/app/api/quiz/attempts/route";
import { signTryoutAttachment, verifyTryoutAttachment } from "@/lib/student/tryout-attachment-receipt";

beforeAll(async () => {
  database = await createPostgresTestDb();
  const db = database.testDb;
  await db.insert(schema.peran).values([...PERAN_SEEDS]).onConflictDoNothing();
  await db.insert(schema.user).values([learner, other, denied].map((id) => ({ id, name: id, email: `${id}@example.invalid` })));
  await db.insert(schema.pengguna).values([learner, other, denied].map((id) => ({ id, status: "active" as const })));
  await db.insert(schema.penggunaPeran).values([learner, other, denied].map((id) => ({ id: membershipIdFor(id, "murid"), penggunaId: id,
    peranId: PERAN_SEEDS.find((seed) => seed.code === "murid")!.id, source: "seed" })));
  await db.insert(schema.courses).values([courseId, wrongCourse].map((id) => ({ id, title: id, category: "Matematika" as const })));
  await db.insert(schema.mataKuliah).values([courseId, wrongCourse].map((id) => ({ id: `mk-${id}`, code: id, title: id, legacyCourseId: id })));
  await db.insert(schema.enrollments).values([learner, other].map((id) => ({ id: `${id}-enr`, userId: id, courseId, enrolledAt: new Date(0), expiresAt: new Date(Date.now() + 86_400_000) })));
  await db.insert(schema.quizTemplates).values({ id: quizId, courseId, category: "chapter", status: "published", visibility: "paid",
    title: "Kuis native", titleEn: "Native quiz", maxAttempts: 1, timeLimitSeconds: 60, selectionRules: { fixedQuestionIds: [quizQuestion], count: 1, explanationRelease: "after_close" } });
  await db.insert(schema.aiQuestionBank).values({ id: quizQuestion, courseId, prompt: "2 + 3", options: ["5", "4"], correctIndices: [0], explanation: "Two plus three is five", reviewStatus: "published" });
  await db.insert(schema.exams).values({ id: tryoutId, courseId, title: "Tryout native", titleEn: "Native practice exam", type: "tryout", status: "published", settings: { maxAttempts: 1 } });
  await db.insert(schema.questions).values({ id: tryoutQuestion, examId: tryoutId, order: 1, type: "multiple_choice", content: { prompt: "3 + 3", options: ["6", "7"], correctIndex: 0, explanation: "Three plus three is six", english: { prompt: "What is 3 + 3?", explanation: "Adding three and three gives six." } } });
}, 60_000);
afterAll(async () => { await database?.client.close(); });

function call(segments: string[], options: { method?: "GET" | "POST"; body?: unknown; raw?: string; expected?: string; course?: string; query?: string; locale?: "en" | "id" } = {}) {
  const method = options.method ?? "GET";
  const key = options.course ?? courseId;
  const request = new Request(`http://localhost:3000/api/native/student/assessment/${key}/${segments.join("/")}${options.query ?? ""}`, {
    method, headers: { "x-student-id": options.expected ?? userId ?? "", "Content-Type": "application/json", "Accept-Language": options.locale ?? "id" },
    body: options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
  });
  return (method === "GET" ? GET : POST)(request, { params: Promise.resolve({ courseId: key, segments }) });
}

describe("native Student assessment against PostgreSQL and legacy quiz/tryout handlers", () => {
  test("localizes learner titles and active tryout text without disclosing the answer key", async () => {
    const quizResponse = await call(["quiz"], { locale: "en" });
    expect(quizResponse.status).toBe(200);
    const quizzes = await quizResponse.json() as AssessmentPage;
    expect(quizzes.kind).toBe("quiz-list");
    if (quizzes.kind === "quiz-list") expect(quizzes.rows[0]).toMatchObject({ id: quizId, title: "Native quiz" });

    const tryout = await (await call(["tryout", tryoutId], { locale: "en" })).json() as AssessmentPage;
    expect(tryout.kind).toBe("tryout-detail");
    if (tryout.kind === "tryout-detail") {
      expect(tryout.assessment).toMatchObject({ id: tryoutId, title: "Native practice exam" });
      const active = tryout.player?.questions[0];
      expect(active).toMatchObject({ id: tryoutQuestion, prompt: "What is 3 + 3?", options: ["6", "7"] });
      expect(active).not.toHaveProperty("explanation");
      expect(active).not.toHaveProperty("correctIndex");
    }
  });

  test("session binding and the exam course are both required", async () => {
    userId = null;
    expect((await call(["quiz"])).status).toBe(401);
    userId = learner;
    expect((await call(["quiz"], { expected: other })).status).toBe(409);
    expect((await call(["quiz", quizId], { method: "POST", body: { requestId: quizKey }, course: wrongCourse })).status).toBe(404);
    userId = denied;
    const payload = await (await call(["tryout", tryoutId])).json() as AssessmentPage;
    expect(payload.kind).toBe("tryout-detail");
    if (payload.kind === "tryout-detail") expect(payload.player).toBeNull();
    expect((await call(["quiz", quizId], { method: "POST", body: { requestId: quizKey } })).status).toBe(403);
    userId = learner;
  });

  test("a retried quiz start reserves one attempt and a retried submit releases only the owner's allowed review", async () => {
    const start = () => call(["quiz", quizId], { method: "POST", body: { requestId: quizKey } });
    const [first, second] = await Promise.all([start(), start()]);
    expect([first.status, second.status].sort()).toEqual([200, 201]);
    const firstBody = await first.json();
    const secondBody = await second.json();
    expect(firstBody.attemptId).toBe(secondBody.attemptId);
    const attemptId = firstBody.attemptId as string;
    expect(await database.testDb.select().from(schema.studentQuizAttempts).where(eq(schema.studentQuizAttempts.templateId, quizId))).toHaveLength(1);
    const player = await call(["quiz", quizId], { query: `?attemptId=${attemptId}` });
    const activeBody = await player.json();
    expect(activeBody.player.questions[0]).toEqual({ id: quizQuestion, type: "multiple_choice", prompt: "2 + 3", options: ["5", "4"], acceptsImage: false, acceptsFile: false });
    expect(JSON.stringify(activeBody)).not.toContain("Two plus three is five");
    userId = other;
    expect((await call(["quiz", quizId], { query: `?attemptId=${attemptId}` })).status).toBe(404);
    expect((await call(["my-results", attemptId, "summary"])).status).toBe(404);
    userId = learner;
    const submit = () => call(["quiz", quizId, "attempt", attemptId], { method: "POST", body: { answers: { [quizQuestion]: 0 } } });
    expect(await (await submit()).json()).toEqual({ attemptId, status: "completed" });
    expect(await (await submit()).json()).toEqual({ attemptId, status: "completed" });
    const hidden = await (await call(["my-results", attemptId])).json();
    expect(hidden.review).toMatchObject({ discussionAvailable: false, items: [], result: { id: attemptId, score: 100 } });
    const summary = await (await call(["quiz", quizId, "summary", attemptId])).json();
    expect(summary.analytics.status).toBe("not_available");
    await database.testDb.update(schema.quizTemplates).set({ manualStatus: "closed" }).where(eq(schema.quizTemplates.id, quizId));
    const released = await (await call(["my-results", attemptId])).json();
    expect(released.review.items[0]).toMatchObject({ correct: true, expected: "A. 5", explanation: "Two plus three is five" });
    expect((await start()).status).toBe(200);
    expect((await call(["my-results", attemptId], { course: wrongCourse })).status).toBe(404);
  });

  test("the released essay file link only serves the owner's exact snapshot question and course", async () => {
    const templateId = "assessment-essay-template";
    const attempt = "assessment-essay-attempt";
    const questionId = "assessment-essay-question";
    const fileKey = quizAttachmentPrefix(templateId) + "answer.pdf";
    await database.testDb.insert(schema.quizTemplates).values({
      id: templateId, courseId, title: "Essay", category: "chapter", status: "published", visibility: "paid",
      selectionRules: { explanationRelease: "after_close" },
    });
    await database.testDb.insert(schema.studentQuizAttempts).values({
      id: attempt, templateId, studentId: learner, status: "completed", score: 75,
      questionsSnapshot: [{ id: questionId, prompt: "Explain", question_type: "essay" }],
      answersSnapshot: { [questionId]: { text: "Evidence", fileName: "answer.pdf", fileKey } },
    });
    const path = ["my-results", attempt, "attachment", questionId];
    userId = learner;
    expect((await call(path)).status).toBe(404);
    expect(deliveredQuizAttachment).toBeUndefined();
    await database.testDb.update(schema.quizTemplates).set({ manualStatus: "closed" }).where(eq(schema.quizTemplates.id, templateId));
    expect((await call(path, { course: wrongCourse })).status).toBe(404);
    expect((await call([...path.slice(0, 3), "other-question"])).status).toBe(404);
    userId = other;
    expect((await call(path)).status).toBe(404);
    expect(deliveredQuizAttachment).toBeUndefined();
    userId = learner;
    const metadata = await (await call(["my-results", attempt])).json();
    expect(metadata.review.items[0]).toMatchObject({ attachment: { fileName: "answer.pdf" }, selected: "Evidence" });
    expect(JSON.stringify(metadata)).not.toContain(fileKey);
    const response = await call(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(deliveredQuizAttachment).toBe(fileKey);
    expect(await response.text()).toBe("%PDF-1.7");
  });

  test("tryout validates answers and deduplicates concurrent and lost-response retries", async () => {
    const send = (key: string, answers: Record<string, unknown>) => call(["tryout", tryoutId], { method: "POST", body: { requestId: key, answers } });
    const detail = await (await call(["tryout", tryoutId])).json();
    expect(JSON.stringify(detail)).not.toContain("correctIndex");
    expect(JSON.stringify(detail)).not.toContain("Three plus three is six");
    expect((await call(["tryout", tryoutId], { method: "POST", raw: `"${"a".repeat(513 * 1024)}"` })).status).toBe(413);
    expect((await send(tryoutKey, { foreignQuestion: { type: "multiple_choice", index: 0 } })).status).toBe(422);
    const answers = { [tryoutQuestion]: { type: "multiple_choice", index: 0 } };
    const responses = await Promise.all([send(tryoutKey, answers), send(tryoutKey, answers)]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    const ids = await Promise.all(responses.map(async (response) => (await response.json()).submissionId as string));
    expect(ids[1]).toBe(ids[0]);
    expect((await send(quizKey, answers)).status).toBe(409);
    expect(await database.testDb.select().from(schema.submissions).where(and(eq(schema.submissions.userId, learner), eq(schema.submissions.examId, tryoutId)))).toHaveLength(1);
    const review = await (await call(["my-results", ids[0]])).json();
    expect(review.review.result.score).toBe(100);
    expect(review.review.items[0].expected).toBe("A. 6");
    userId = other;
    expect((await call(["my-results", ids[0]])).status).toBe(404);
    userId = learner;
    const history = () => call(["my-results"]);
    expect(await (await history()).json()).toMatchObject({ kind: "results", fullAccess: true,
      results: expect.arrayContaining([expect.objectContaining({ id: ids[0], score: 100 })]) });
    await database.testDb.update(schema.submissions).set({ score: 90 }).where(eq(schema.submissions.id, ids[0]));
    expect(await (await history()).json()).toMatchObject({ kind: "results", fullAccess: true,
      results: expect.arrayContaining([expect.objectContaining({ id: ids[0], score: 90 })]) });
    await database.testDb.delete(schema.enrollments).where(eq(schema.enrollments.userId, learner));
    expect(await (await history()).json()).toMatchObject({ kind: "results", fullAccess: false, results: [] });
    expect((await send(tryoutKey, answers)).status).toBe(403);
    expect((await call(["my-results", ids[0]])).status).toBe(404);
  });

  test("a legacy chapter-category PKA template remains locked from the generic quiz gateway", async () => {
    const pka = "tutorial-pka";
    const templateId = "pka-matematika-stage2";
    const attemptId = "legacy-pka-in-progress";
    const db = database.testDb;
    await db.insert(schema.courses).values({ id: pka, title: "Tutorial PKA", category: "Matematika" }).onConflictDoNothing();
    await db.insert(schema.enrollments).values({ id: "assessment-pka-enrollment", userId: other, courseId: pka, enrolledAt: new Date(0), expiresAt: new Date(Date.now() + 86_400_000) });
    await db.insert(schema.quizTemplates).values({ id: templateId, courseId: pka, title: "Stage 2", category: "chapter", status: "published", selectionRules: {} });
    await db.insert(schema.pkaSimulationStages).values({ id: "assessment-pka-stage-math-2", subject: "matematika", stage: 2, quizTemplateId: templateId, passScoreThreshold: 75 });
    await db.insert(schema.studentQuizAttempts).values({ id: attemptId, studentId: other, templateId,
      questionsSnapshot: [{ id: "pka-q", prompt: "Solve x", options: ["1", "2"], correct_indices: [0] }], status: "in_progress" });
    userId = other;
    expect((await (await call(["quiz", templateId], { course: pka })).json()).assessment).toMatchObject({ availability: "locked", stageLocked: true });
    expect((await call(["quiz", templateId], { course: pka, method: "POST", body: { requestId: quizKey } })).status).toBe(403);
    const legacy = await startLegacyQuiz(new NextRequest("http://localhost:3000/api/quiz/attempts", { method: "POST", body: JSON.stringify({ courseId: pka, templateId }) }));
    expect(legacy.status).toBe(403);
    expect((await legacy.json()).error).toBe("Tahap simulasi belum tersedia.");
    expect((await call(["quiz", templateId], { course: pka, query: `?attemptId=${attemptId}` })).status).toBe(404);
    await db.update(schema.pkaStageProgress).set({ status: "unlocked" }).where(and(eq(schema.pkaStageProgress.studentId, other), eq(schema.pkaStageProgress.stage, 2)));
    expect((await (await call(["quiz", templateId], { course: pka, query: `?attemptId=${attemptId}` })).json()).player.questions[0].id).toBe("pka-q");
    userId = learner;
  });

  test("completed PKA stages show their result while the template withholds solutions", async () => {
    const { default: stagePage } = await import("@/app/(student)/courses/tutorial-pka/simulasi/[subject]/[stage]/page");
    const pka = "tutorial-pka";
    const templateId = "pka-release-stage";
    const attemptId = "pka-release-completed";
    const db = database.testDb;
    await db.insert(schema.courses).values({ id: pka, title: "Tutorial PKA", category: "Matematika" }).onConflictDoNothing();
    await db.insert(schema.enrollments).values({ id: "pka-release-enrollment", userId: denied, courseId: pka, expiresAt: new Date("2999-01-01") });
    await db.insert(schema.quizTemplates).values({
      id: templateId, courseId: pka, title: "Stage 1", category: "simulation", status: "published", showDiscussion: true,
      selectionRules: { explanationRelease: "never" }, closeAt: new Date("2000-01-01"),
    });
    await db.insert(schema.pkaSimulationStages).values({
      id: "pka-release-physics-1", subject: "fisika", stage: 1, quizTemplateId: templateId, passScoreThreshold: 75,
    });
    await db.insert(schema.studentQuizAttempts).values({
      id: attemptId, studentId: denied, templateId, status: "completed", score: 80,
      questionsSnapshot: [{ id: "pka-release-q", prompt: "Protected question", options: ["Protected correct choice", "Distractor"],
        correct_indices: [0], stable_option_ids: ["right", "wrong"], explanation: "Protected explanation" }],
      answersSnapshot: { "pka-release-q": ["right"] },
    });
    userId = denied;
    try {
      const display = async () => JSON.stringify(await stagePage({
        params: Promise.resolve({ subject: "fisika", stage: "1" }),
        searchParams: Promise.resolve({ attemptId }),
      }));
      const expectHidden = (page: string) => {
        expect(page).toContain('"score":80');
        expect(page).toContain("discussionUnavailable");
        expect(page).not.toContain("Protected question");
        expect(page).not.toContain("Protected correct choice");
        expect(page).not.toContain("Protected explanation");
      };
      expectHidden(await display());
      const [stage] = await db.select().from(schema.pkaStageProgress).where(and(
        eq(schema.pkaStageProgress.studentId, denied), eq(schema.pkaStageProgress.subject, "fisika"), eq(schema.pkaStageProgress.stage, 1),
      ));
      expect(stage).toMatchObject({ status: "completed", passed: true, bestScore: 80, attemptId });

      await db.update(schema.quizTemplates).set({ selectionRules: { explanationRelease: "after_close" }, closeAt: new Date("2999-01-01") })
        .where(eq(schema.quizTemplates.id, templateId));
      expectHidden(await display());

      await db.update(schema.quizTemplates).set({ closeAt: new Date("2000-01-01") }).where(eq(schema.quizTemplates.id, templateId));
      const released = await display();
      expect(released).toContain("Protected correct choice");
      expect(released).toContain("Protected explanation");
      expect(released).not.toContain("discussionUnavailable");
    } finally {
      userId = learner;
    }
  });

  test("web quiz resume restores stable and legacy choices, text and essay attachments without exposing answer keys", async () => {
    const { default: quizPage } = await import("@/app/(student)/courses/[id]/quiz/[quizId]/(index)/page");
    const templateId = "web-resume-quiz";
    const attemptId = "web-resume-attempt";
    const db = database.testDb;
    await db.insert(schema.quizTemplates).values({
      id: templateId, courseId, title: "Resume quiz", category: "chapter", status: "published", visibility: "paid", selectionRules: {},
    });
    const attachment = { text: "Show my work", fileKey: "answer.pdf", fileName: "Work.pdf", fileSize: "3 KB" };
    await db.insert(schema.studentQuizAttempts).values({
      id: attemptId, studentId: other, templateId, status: "in_progress",
      questionsSnapshot: [
        { id: "stable", prompt: "Choose two", options: [{ text: "One", isCorrect: true }, "Two", "Three"],
          correct_indices: [0, 2], stable_option_ids: ["one", "two", "three"], explanation: "Private explanation" },
        { id: "legacy", prompt: "Choose from the saved positions", options: ["A", "B", "C"], question_type: "multiple_choices", correctIndices: [0, 2] },
        { id: "single", prompt: "Choose one", options: ["A", "B"], question_type: "multiple_choice", correct_indices: [1] },
        { id: "short", prompt: "Write the result", options: [], question_type: "short_answer", acceptableAnswers: ["Private result"] },
        { id: "essay", prompt: "Show your work", options: [], question_type: "essay" },
      ],
      answersSnapshot: { stable: ["three", "one"], legacy: [1, 0], single: [1], short: "2x", essay: attachment },
    });
    userId = other;
    try {
      const page = await quizPage({ params: Promise.resolve({ id: courseId, quizId: templateId }), searchParams: Promise.resolve({ attemptId }) });
      const player = page.props.children.props;
      expect(player.initialAnswers).toEqual({ stable: [2, 0], legacy: [1, 0], single: 1, short: "2x", essay: attachment });
      expect(player.exam.questions[0]).toMatchObject({ id: "stable", type: "multiple_choices", options: ["One", "Two", "Three"] });
      const payload = JSON.stringify(player);
      expect(payload).not.toMatch(/correct_indices|correctIndices|isCorrect|acceptableAnswers|Private explanation|Private result/);
    } finally {
      userId = learner;
    }
  });

  test("a tryout image upload and its draft-bound receipt round trip through the original attachment handler", async () => {
    const exam = "assessment-tryout-photo";
    const question = "tryout-photo-q";
    await database.testDb.insert(schema.exams).values({ id: exam, courseId, title: "Tryout image", type: "tryout", status: "published", settings: { maxAttempts: 1 } });
    await database.testDb.insert(schema.questions).values({ id: question, examId: exam, order: 1, type: "essay", content: { prompt: "Attach a diagram", acceptsImage: true } });
    const segments = ["tryout", exam, "attachment"];
    const upload = (name: string, type: string) => {
      const body = new FormData();
      body.set("file", new File([type === "image/png" ? new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]) : "synthetic bytes"], name, { type }));
      return POST(new Request(`http://localhost:3000/api/native/student/assessment/${courseId}/${segments.join("/")}?questionId=${question}&requestId=${tryoutKey}`, {
        method: "POST", headers: { "x-student-id": userId! }, body,
      }), { params: Promise.resolve({ courseId, segments }) });
    };
    userId = denied;
    expect((await upload("answer.png", "image/png")).status).toBe(403);
    userId = other;
    expect((await upload("answer.pdf", "application/pdf")).status).toBe(415);
    const accepted = await upload("answer.png", "image/png");
    expect(accepted.status).toBe(200);
    const { key, fileName, fileSize, receipt } = await accepted.json();
    expect(uploads.get(key)).toBe("image/png");
    const answers = { [question]: { type: "essay", text: "Synthetic explanation", fileKey: key, fileName, fileSize, receipt } };
    expect((await call(["tryout", exam], { method: "POST", body: { requestId: quizKey, answers } })).status).toBe(422);
    expect((await call(["tryout", exam], { method: "POST", body: { requestId: tryoutKey, answers } })).status).toBe(201);
    const [saved] = await database.testDb.select().from(schema.submissions).where(eq(schema.submissions.examId, exam));
    expect(saved.status).toBe("pending_review");
    expect(saved.answersSnapshot).toEqual({ [question]: { type: "essay", text: "Synthetic explanation", fileKey: key, fileName, fileSize } });
    userId = learner;
  });

  test("solution collection completion binds course, enrollment, item set and published version", async () => {
    const canonicalId = `mk-${courseId}`;
    const chapterId = "assessment-solutions-chapter";
    const importId = "assessment-solutions-import";
    const id = "assessment-solution-collection";
    const collection = { ...solutionCollectionFixture, id, course: { id: canonicalId, title: courseId }, chapter: { id: chapterId, title: "Solutions" } };
    const db = database.testDb;
    await db.insert(schema.bab).values({ id: chapterId, mataKuliahId: canonicalId, code: "SC", title: collection.chapter.title, orderIndex: 0 });
    await db.insert(schema.imporBundle).values({ id: importId, bundleId: importId, checksum: "a".repeat(64), bundleType: "product", courseId,
      sourceUriOrKey: "local-fixture.zip", status: "published", requestedBy: other });
    await db.insert(schema.solutionCollections).values({ id, productId: id, version: 1, courseId: canonicalId, chapterId, importId, title: collection.title,
      content: collection, trace: {}, generationHash: "b".repeat(64), status: "published", publishedAt: new Date() });
    await db.insert(schema.gamificationChecklists).values({ id: "assessment-solutions-checklist", courseId: canonicalId, version: 1, status: "approved" });
    const resource = ["solutions", id];
    const complete = (version: number, itemIds: string[]) => call(resource, { method: "POST", body: { version, itemIds } });
    userId = other;
    const allowed = await (await call(resource)).json();
    expect(allowed).toMatchObject({ kind: "solutions", id, version: 1, canComplete: true });
    expect((await call(resource, { course: wrongCourse })).status).toBe(404);
    const itemIds = collection.items.map((item) => item.id);
    expect((await complete(2, itemIds)).status).toBe(409);
    expect((await complete(1, itemIds.slice(0, 1))).status).toBe(400);
    expect((await complete(1, itemIds)).status).toBe(200);
    expect((await complete(1, itemIds)).status).toBe(200);
    expect(await db.select().from(schema.gamificationExplanationCompletionsV2).where(eq(schema.gamificationExplanationCompletionsV2.collectionId, id))).toHaveLength(1);
    userId = denied;
    expect((await complete(1, itemIds)).status).toBe(403);
    userId = other;
    await db.update(schema.solutionCollections).set({ status: "withdrawn" }).where(eq(schema.solutionCollections.id, id));
    expect((await call(resource)).status).toBe(404);
    userId = learner;
  });
});

test("draft recovery preserves answers, timer, flags and pending tryout identity", () => {
  const player: AssessmentPlayer = { questions: [{ id: "q1", type: "multiple_choices", prompt: "Choose", options: ["a", "b", "c"] }],
    answers: {}, startAt: null, closeAt: "2026-10-05T03:21:00Z", durationSeconds: 60, canGoBack: true, requireAllAnswered: false, perQuestionSeconds: null };
  const initial = Date.parse("2026-10-05T03:20:30Z");
  const first = restoreAssessmentDraft(null, player, () => tryoutKey, initial);
  first.answers = { q1: choice([2], 0, true), stale: "ignored" };
  first.flags = { q1: true, stale: true };
  first.pending = true;
  first.frozenAnswers = toTryoutAnswers(player.questions, first.answers);
  const restored = restoreAssessmentDraft(JSON.stringify(first), player, () => quizKey, initial + 500);
  expect(restored).toMatchObject({ requestId: tryoutKey, pending: true, answers: { q1: [0, 2] }, flags: { q1: true } });
  expect(Object.keys(restored.answers)).toEqual(["q1"]);
  expect(restored.frozenAnswers).toEqual({ q1: { type: "multiple_choices", indices: [0, 2] } });
  expect(playerDeadline(player, restored.startedAt)).toBe(Date.parse(player.closeAt!));
});

test("fixture lost-response retry recovers the same committed submission", async () => {
  const fixture = createAssessmentFixtureRequest("retry");
  const path = assessmentApiPath(assessmentFixturePaths.tryout);
  const write = { method: "POST", body: JSON.stringify({ requestId: tryoutKey, answers: {} }) };
  await expect(fixture(path, write)).rejects.toThrow("Fixture response lost");
  const committed = await (await fixture(path, write)).json();
  expect(await (await fixture(path, write)).json()).toEqual(committed);
  const updated = await (await fixture(assessmentApiPath(assessmentFixturePaths.results))).json();
  expect(updated.results.filter((result: { id: string }) => result.id === committed.submissionId)).toHaveLength(1);
});

test("legacy type inference preserves old short and multiple-choice inputs without exposing grading keys", () => {
  const short = { id: "short", prompt: "Type an expression", acceptableAnswers: ["2x"], explanation: "Power rule" };
  const multi = { id: "multi", prompt: "Choose two", options: ["a", "b", "c"], correct_indices: [0, 2], stable_option_ids: ["a0", "b1", "c2"] };
  expect(projectQuestion(short)).toMatchObject({ type: "short_answer", options: [] });
  expect(projectQuestion(multi)).toMatchObject({ type: "multiple_choices", options: ["a", "b", "c"] });
  const redacted = JSON.stringify([projectQuestion(short), projectQuestion(multi)]);
  expect(redacted).not.toContain("acceptableAnswers");
  expect(redacted).not.toContain("correct_indices");
  expect(redacted).not.toContain("Power rule");
  expect(readQuizAnswers({ short: "2x", multi: ["a0", "c2"] }, [short, multi])).toEqual({ short: "2x", multi: [0, 2] });
});

test("a tryout upload receipt binds the file to the account, question and draft", () => {
  const claim = { userId: learner, examId: tryoutId, questionId: tryoutQuestion, requestId: tryoutKey, fileKey: "exams/signed/attachment.pdf", fileName: "attachment.pdf" };
  const receipt = signTryoutAttachment(claim);
  expect(verifyTryoutAttachment(claim, receipt)).toBe(true);
  expect(verifyTryoutAttachment({ ...claim, userId: other }, receipt)).toBe(false);
  expect(verifyTryoutAttachment({ ...claim, questionId: quizQuestion }, receipt)).toBe(false);
  expect(verifyTryoutAttachment({ ...claim, requestId: quizKey }, receipt)).toBe(false);
  expect(verifyTryoutAttachment({ ...claim, fileKey: "exams/unrelated/secret.pdf" }, receipt)).toBe(false);
});
