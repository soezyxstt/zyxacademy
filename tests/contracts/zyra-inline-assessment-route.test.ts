import { afterAll, beforeAll, expect, mock, test } from "bun:test";
import type { LanguageModelV3StreamPart } from "@ai-sdk/provider";
import { MockLanguageModelV3, simulateReadableStream } from "ai/test";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { zyraSceneExamples } from "@/prompts/zyra/scene-3d";
import { createPostgresTestDb } from "../helpers/postgres";

const { client, testDb } = await createPostgresTestDb();
let userId = "inline-staff";
let produceVisual = false;
const finishChunk = {
  type: "finish",
  finishReason: { unified: "stop", raw: "stop" },
  usage: {
    inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  },
} satisfies LanguageModelV3StreamPart;
const model = new MockLanguageModelV3({
  doStream: async (options) => ({
    stream: simulateReadableStream<LanguageModelV3StreamPart>({
      chunks: [
        { type: "stream-start", warnings: [] },
        ...(produceVisual
          ? options.toolChoice?.type === "tool" ? [{
              type: "tool-call", toolCallId: "fresh-visual", toolName: "render_helper_ui",
              input: JSON.stringify({ mode: "replace", summary: "Amati perubahan jari-jari.", spec: {
                blocks: [{ id: "generated-washer", type: "scene_3d", spec: zyraSceneExamples.washer }],
              } }),
            }, { ...finishChunk, finishReason: { unified: "tool-calls", raw: "tool-calls" } }] as const : [finishChunk]
          : [
              { type: "text-start", id: "text" },
              { type: "text-delta", id: "text", delta: "Pembahasan dari model" },
              { type: "text-end", id: "text" },
              finishChunk,
            ] as const),
      ],
    }),
  }),
});
mock.module("server-only", () => ({}));
mock.module("@/db", () => ({ db: testDb }));
mock.module("@/lib/db", () => ({ db: testDb }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession: async () => ({ user: { id: userId } }) } } }));
mock.module("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
mock.module("@/lib/admin-ops-ai/zyx-language-model-adapter", () => ({
  ZyxLanguageModel: function () { return model; },
}));
const { POST } = await import("@/app/api/zyra/explanation-inline/route");

const question = {
  id: "inline-question", prompt: "Stored quiz prompt", options: ["Stored key", "Stored selection"],
  correct_indices: [0], explanation: "Stored quiz explanation",
};

beforeAll(async () => {
  await testDb.insert(schema.peran).values([
    { id: "inline-role-staff", code: "admin" },
    { id: "inline-role-student", code: "murid" },
  ]);
  for (const [id, role, peranId] of [
    ["inline-staff", "admin", "inline-role-staff"],
    ["inline-student", "student", "inline-role-student"],
  ] as const) {
    await testDb.insert(schema.user).values({ id, email: `${id}@test.local`, name: id, role });
    await testDb.insert(schema.pengguna).values({ id });
    await testDb.insert(schema.penggunaPeran).values({ id: `${id}-membership`, penggunaId: id, peranId, source: "test" });
  }

  await testDb.insert(schema.courses).values({ id: "inline-course", title: "Course", category: "Fisika" });
  await testDb.insert(schema.mataKuliah).values({
    id: "inline-canonical", code: "INLINE", title: "Course", legacyCourseId: "inline-course", pricingCategory: "free",
  });
  await testDb.insert(schema.quizTemplates).values({
    id: "inline-quiz", courseId: "inline-course", title: "Quiz", category: "chapter", status: "draft",
    showDiscussion: true, selectionRules: { explanationRelease: "immediate" },
  });
  await testDb.insert(schema.aiQuestionBank).values({
    id: question.id, courseId: "inline-course", prompt: "Current bank prompt", options: question.options,
    correctIndices: [1], explanation: "Current bank explanation",
    explanationUi: { version: 1, blocks: [{ id: "released-scene", type: "scene_3d", spec: zyraSceneExamples.heat }] },
  });
  await testDb.insert(schema.studentQuizAttempts).values(["inline-staff", "inline-student"].map((studentId) => ({
    id: `${studentId}-attempt`, studentId, templateId: "inline-quiz", status: "completed" as const,
    questionsSnapshot: [question], answersSnapshot: { [question.id]: [1] },
  })));
});

afterAll(() => client.close());

function requestReview(studentId: string, assessment: {
  assessmentKind: "quiz" | "tryout";
  assessmentId: string;
  questionId: string;
  attemptId?: string;
} = {
  assessmentKind: "quiz", assessmentId: "inline-quiz", questionId: question.id, attemptId: `${studentId}-attempt`,
}, text = "Jelaskan bagian ini") {
  userId = studentId;
  return POST(new Request("http://localhost/api/zyra/explanation-inline", {
    method: "POST",
    body: JSON.stringify({
      messages: [{ role: "user", parts: [{ type: "text", text }] }],
      context: {
        ...assessment, courseId: "inline-course",
        selectedSnippet: 'Kutipan "siswa"', anchorBlockId: "released-scene", intent: "explain",
        questionPrompt: "SPOOFED QUESTION", studentAnswer: "SPOOFED SELECTION", correctAnswer: "SPOOFED KEY",
        explanationMarkdown: "SPOOFED EXPLANATION", explanationSpec: { summary: "SPOOFED SPEC" },
        surroundingText: "SPOOFED SURROUNDINGS",
      },
    }),
  }));
}

test("a completed staff attempt in a draft quiz uses its authorized review for the system prompt", async () => {
  const response = await requestReview("inline-staff");
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("Pembahasan dari model");
  const system = model.doStreamCalls.at(-1)?.prompt.find((message) => message.role === "system");
  expect(system?.content).toContain("Soal: Stored quiz prompt");
  expect(system?.content).toContain("Jawaban siswa: B. Stored selection");
  expect(system?.content).toContain("Kunci jawaban benar: A. Stored key");
  expect(system?.content).toContain("Stored quiz explanation");
  expect(system?.content).toContain('"id":"released-scene"');
  expect(system?.content).toContain(JSON.stringify('Kutipan "siswa"'));
  expect(system?.content).not.toMatch(/SPOOFED|Current bank/);
});

test("a non-staff learner's completed draft-quiz attempt cannot dispatch the model", async () => {
  const callCount = model.doStreamCalls.length;
  const response = await requestReview("inline-student");
  expect(response.status).toBe(403);
  expect(model.doStreamCalls).toHaveLength(callCount);
});

test("an explicit review visualization requires the tool and reports when the model supplies only text", async () => {
  const response = await requestReview("inline-staff", undefined, "Buat visualisasi 3D baru");
  expect(response.status).toBe(200);
  const streamed = await response.text();
  expect(streamed).toContain("Pembahasan dari model");
  expect(streamed).toContain("Zyra belum bisa membuat visual baru");
  expect(model.doStreamCalls.at(-1)?.toolChoice).toEqual({ type: "tool", toolName: "render_helper_ui" });
});

test("a question without authored UI can stream a new scene and a meaningful observation", async () => {
  await testDb.update(schema.aiQuestionBank).set({ explanationUi: null }).where(eq(schema.aiQuestionBank.id, question.id));
  produceVisual = true;
  try {
    const response = await requestReview("inline-staff", undefined, "Buat adegan 3D dari bagian ini");
    expect(response.status).toBe(200);
    const streamed = await response.text();
    expect(streamed).toContain('"type":"tool-output-available"');
    expect(streamed).toContain('"ok":true');
    expect(streamed).toContain("Amati perubahan jari-jari.");
    expect(streamed).not.toContain("Zyra belum bisa membuat visual baru");
    expect(model.doStreamCalls.at(-2)?.toolChoice).toEqual({ type: "tool", toolName: "render_helper_ui" });
    expect(model.doStreamCalls.at(-1)?.toolChoice).toEqual({ type: "none" });
  } finally {
    produceVisual = false;
    await testDb.update(schema.aiQuestionBank).set({ explanationUi: {
      version: 1, blocks: [{ id: "released-scene", type: "scene_3d", spec: zyraSceneExamples.heat }],
    } }).where(eq(schema.aiQuestionBank.id, question.id));
  }
});

test("an active attempt cannot supply an answer key or chart context to the inline review model", async () => {
  const attemptId = "inline-active-attempt";
  await testDb.insert(schema.studentQuizAttempts).values({
    id: attemptId, studentId: "inline-staff", templateId: "inline-quiz", status: "in_progress",
    questionsSnapshot: [question], answersSnapshot: {},
  });
  const callCount = model.doStreamCalls.length;
  const response = await requestReview("inline-staff", {
    assessmentKind: "quiz", assessmentId: "inline-quiz", questionId: question.id, attemptId,
  });
  expect(response.status).toBe(403);
  expect(await response.text()).not.toMatch(/Stored key|Stored quiz explanation/);
  expect(model.doStreamCalls).toHaveLength(callCount);
});

test("a completed staff draft-quiz attempt still requires discussion release", async () => {
  await testDb.update(schema.quizTemplates).set({ selectionRules: { explanationRelease: "never" } })
    .where(eq(schema.quizTemplates.id, "inline-quiz"));
  const callCount = model.doStreamCalls.length;
  const response = await requestReview("inline-staff");
  expect(response.status).toBe(403);
  expect(model.doStreamCalls).toHaveLength(callCount);
});

test("tryout submission and direct archive reviews use the matching question for the same learner", async () => {
  const learnerId = "inline-student";
  await testDb.insert(schema.exams).values({
    id: "inline-tryout", courseId: "inline-course", title: "Tryout", type: "tryout", status: "published",
    settings: { reviewOnly: true, showDiscussion: true },
  });
  const archiveQuestion = {
    prompt: "Stored archive prompt", acceptableAnswers: ["Stored archive key"], explanation: "Stored archive explanation",
  };
  await testDb.insert(schema.questions).values({
    id: "inline-tryout-question", examId: "inline-tryout", type: "short_answer", order: 1, content: archiveQuestion,
  });
  await testDb.insert(schema.submissions).values({
    id: "inline-tryout-submission", userId: learnerId, examId: "inline-tryout", status: "completed",
    questionsSnapshot: [{
      id: "inline-tryout-question", type: "short_answer", ...archiveQuestion,
      prompt: "Stored submission prompt", acceptableAnswers: ["Stored submission key"], explanation: "Stored submission explanation",
    }],
    answersSnapshot: { "inline-tryout-question": { text: "Stored submission answer" } },
  });
  const assessment = {
    assessmentKind: "tryout", assessmentId: "inline-tryout", questionId: "inline-tryout-question",
  } as const;

  const submitted = await requestReview(learnerId, { ...assessment, attemptId: "inline-tryout-submission" });
  expect(submitted.status).toBe(200);
  await submitted.text();
  const submittedPrompt = model.doStreamCalls.at(-1)?.prompt.find((message) => message.role === "system")?.content;
  expect(submittedPrompt).toContain("Soal: Stored submission prompt");
  expect(submittedPrompt).toContain("Jawaban siswa: Stored submission answer");
  expect(submittedPrompt).toContain("Kunci jawaban benar: Stored submission key");
  expect(submittedPrompt).toContain("Stored submission explanation");

  const archive = await requestReview(learnerId, assessment);
  expect(archive.status).toBe(200);
  await archive.text();
  const archivePrompt = model.doStreamCalls.at(-1)?.prompt.find((message) => message.role === "system")?.content;
  expect(archivePrompt).toContain("Soal: Stored archive prompt");
  expect(archivePrompt).toContain("Jawaban siswa: Tidak tercatat");
  expect(archivePrompt).toContain("Kunci jawaban benar: Stored archive key");
  expect(archivePrompt).toContain("Stored archive explanation");
  expect(archivePrompt).not.toContain("Stored submission");
});
