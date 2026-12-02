import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { db } from "@/db";
import * as provider from "@/lib/gemini";
import { generateStudentQuizDiagnosis } from "@/lib/student-quiz-analytics/ai-pipeline";
import { computeQuizAnalyticsFacts } from "@/lib/student-quiz-analytics/calculator";
import { projectQuizDiagnosis, QUIZ_DIAGNOSIS_VERSION } from "@/lib/student-quiz-analytics/diagnosis-schema";
import { buildFallbackDiagnosis, projectQuizMetrics } from "@/lib/student-quiz-analytics/presentation";
import type { ComputedQuizMetrics } from "@/lib/student-quiz-analytics/types";
import { FEEDBACK_VERSION, projectMistakeFeedback } from "@/lib/quiz/feedback-presentation";

const originalMock = process.env.MOCK_GEMINI;
afterEach(() => {
  mock.restore();
  if (originalMock === undefined) delete process.env.MOCK_GEMINI;
  else process.env.MOCK_GEMINI = originalMock;
});

const metrics: ComputedQuizMetrics = {
  quizTitle: "Kuis Fisika", courseId: "course", templateId: "quiz", attemptId: "attempt",
  score: 0, correctCount: 0, incorrectCount: 1, unansweredCount: 0, totalQuestions: 1, durationSeconds: 30,
  conceptMastery: [{ concept: "Massa jenis", totalQuestions: 1, correctCount: 0, incorrectCount: 1, accuracyPercent: 0, status: "developing" }],
  cognitiveSkills: [{ skill: "Memahami Hubungan", totalQuestions: 1, correctCount: 0, accuracyPercent: 0, status: "developing" }],
  difficultyBreakdown: [],
  timeAnalysis: { totalDurationSeconds: 30, avgTimePerQuestionSeconds: 30, fastAnswerCount: 0, fastIncorrectCount: 0, slowAnswerCount: 0 },
  historicalComparison: { totalAttemptsAnalyzed: 0, scoreTrend: [], overallImprovementDelta: 0, consistentlyWeakConcepts: [], improvedConcepts: [] },
};

test("new quiz diagnoses can share the same attempt and project by locale without changing historical data", () => {
  const id = buildFallbackDiagnosis(metrics, "id");
  const en = buildFallbackDiagnosis(metrics, "en");
  const stored = { version: QUIZ_DIAGNOSIS_VERSION, diagnoses: { id, en } };
  expect(projectQuizDiagnosis(stored, "id")).toEqual(id);
  expect(projectQuizDiagnosis(stored, "en")).toEqual(en);
  expect(projectQuizDiagnosis(id, "id")).toEqual(id);
  expect(projectQuizDiagnosis(id, "en")).toBeNull();
  expect(projectQuizDiagnosis({ ...stored, version: -1 }, "id")).toBeNull();
  expect(projectQuizMetrics(metrics, "en").cognitiveSkills[0].skill).toBe("Understand relationships");
  expect(metrics.cognitiveSkills[0].skill).toBe("Memahami Hubungan");
  expect(en.focus_areas[0].title).toBe("Massa jenis");
  expect(en.overall_summary).toBe("You answered 0 of 1 questions correctly.");
  expect(id.overall_summary).toBe("Kamu menjawab 0 dari 1 soal dengan benar.");
});

test("live diagnosis path requests one language and falls back wholly in the same language for a malformed result", async () => {
  delete process.env.MOCK_GEMINI;
  const attempt = {
    status: "completed",
    studentId: "student",
    questionsSnapshot: [
      { id: "single", prompt: "Pertanyaan", options: ["a", "b"], correct_indices: [0], stable_option_ids: ["private-a", "private-b"] },
      { id: "multi", prompt: "Pertanyaan", options: ["a", "b", "c"], correct_indices: [0, 2], stable_option_ids: ["private-a", "private-b", "private-c"] },
      { id: "legacy", prompt: "Pertanyaan", options: ["a", "b"], correct_indices: [0] },
      { id: "legacy-camel", prompt: "Pertanyaan", options: ["a", "b", "c"], correctIndices: [0, 2], stableOptionIds: ["private-a", "private-b", "private-c"] },
      { id: "essay", prompt: "Alasan?", question_type: "essay" },
    ],
    answersSnapshot: { single: "private-a", multi: ["private-c", "private-a"], legacy: 1, "legacy-camel": ["private-c", "private-a"], essay: { text: "private essay" } },
  };
  const select = () => ({ from: () => ({ where: () => ({ limit: async () => [attempt] }) }) });
  spyOn(db, "select").mockImplementation(select as unknown as typeof db.select);
  const fake = spyOn(provider, "generateContentWithFallback").mockResolvedValue({
    response: { finishReason: "STOP", text: JSON.stringify({ headline: "Incomplete" }) }, modelUsed: "fixture", viaGateway: true,
  });
  const warning = spyOn(console, "error").mockImplementation(() => {});
  expect(await generateStudentQuizDiagnosis("attempt", metrics, "en")).toEqual(buildFallbackDiagnosis(metrics, "en"));
  expect(fake).toHaveBeenCalledTimes(1);
  expect(warning).toHaveBeenCalledTimes(1);
  const contents = fake.mock.calls[0][0].contents as Array<{ parts: Array<{ text: string }> }>;
  const text = contents[0].parts[0].text;
  expect(text).toContain("Write all learner-facing values in English");
  expect(text).not.toContain("private essay");
  expect(text).not.toContain("private-a");
  const payload = JSON.parse(text.split("\n\nDATA INPUT:\n")[1]);
  expect(payload.question_evidence).toMatchObject([
    { question_id: "single", submitted_indices: [0], is_correct: true },
    { question_id: "multi", submitted_indices: [2, 0], is_correct: true },
    { question_id: "legacy", submitted_indices: [1], is_correct: false },
    { question_id: "legacy-camel", submitted_indices: [2, 0], correct_indices: [0, 2], is_correct: true },
    { question_id: "essay", submitted_indices: [] },
  ]);
});

test("mistake feedback projects a bilingual row and keeps legacy records available in Indonesian", () => {
  const id = { whyWrong: "Periksa definisi.", correctApproach: [], reviewHref: "/courses/course" };
  const en = { whyWrong: "Check the definition.", correctApproach: [] };
  const record = { ...id, version: FEEDBACK_VERSION, translations: { en } };
  expect(projectMistakeFeedback(record, "en")).toMatchObject({ ...en, reviewHref: id.reviewHref });
  expect(projectMistakeFeedback(record, "en")).not.toHaveProperty("translations");
  expect(projectMistakeFeedback(record, "id")).toMatchObject(id);
  expect(projectMistakeFeedback(id, "en")).toBeNull();
  expect(projectMistakeFeedback(id, "id")).toEqual(id);
});

test("quiz metrics grade scalar and multi-select snapshots in current and historical attempts", async () => {
  const questionsSnapshot = [
    { id: "single", correct_indices: [0], stable_option_ids: ["a", "b"] },
    { id: "multi", correct_indices: [0, 2], stable_option_ids: ["a", "b", "c"] },
    { id: "legacy", correct_indices: [0] },
    { id: "blank", correct_indices: [0] },
  ];
  const attempt = {
    studentId: "student", templateId: "quiz", questionsSnapshot,
    answersSnapshot: { single: "a", multi: ["c", "a"], legacy: 0 },
  };
  const earlierAttempt = { ...attempt, answersSnapshot: { single: [0], multi: [0, 2], legacy: [0] } };
  const select = () => ({ from: () => ({
    where: () => ({ limit: async () => [attempt], orderBy: () => ({ limit: async () => [earlierAttempt] }) }),
    leftJoin: () => ({ where: async () => [] }),
  }) });
  spyOn(db, "select").mockImplementation(select as unknown as typeof db.select);
  expect(await computeQuizAnalyticsFacts("attempt")).toMatchObject({
    correctCount: 3, incorrectCount: 0, unansweredCount: 1,
    conceptMastery: [{ correctCount: 3, previousAccuracyPercent: 75 }],
  });
});

test("mistake feedback bypasses old cache entries, persists both languages and skips existing history", async () => {
  const { generateMistakeFeedback } = await import("@/lib/mistake-feedback");
  const cache = await import("@/lib/kv-cache");
  const { aiQuestionBank, attemptFeedback, quizTemplates, studentQuizAttempts } = await import("@/db/schema");
  delete process.env.MOCK_GEMINI;
  const snapshot = {
    id: "question", prompt: "Manakah definisi massa jenis?",
    options: ["Massa per volume", "Volume per massa"], correct_indices: [0],
    stable_option_ids: ["opt-density", "opt-inverse"],
    english: { prompt: "What is density?", options: ["Mass per volume", "Volume per mass"] },
  };
  const attempt = { status: "completed", studentId: "student", templateId: "quiz",
    questionsSnapshot: [
      snapshot,
      { ...snapshot, id: "single" },
      { ...snapshot, id: "multi", correct_indices: [0, 1] },
      { ...snapshot, id: "legacy", stable_option_ids: undefined },
    ],
    answersSnapshot: { question: "opt-inverse", single: "opt-density", multi: ["opt-inverse", "opt-density"], legacy: [0] },
  };
  const tables = new Map<unknown, unknown[]>([
    [studentQuizAttempts, [attempt]], [quizTemplates, [{ courseId: "course" }]], [attemptFeedback, []],
    [aiQuestionBank, [{ id: "question", options: snapshot.options, distractorMap: [] }]],
  ]);
  const select = () => ({ from: (initial: unknown) => {
    const rows = () => tables.get(initial) ?? [];
    const where = () => Object.assign(Promise.resolve(rows()), { limit: () => Promise.resolve(rows()) });
    return { where, leftJoin: () => ({ where }) };
  } });
  spyOn(db, "select").mockImplementation(select as unknown as typeof db.select);
  const writes: unknown[] = [];
  const insert = () => ({ values: (values: unknown[]) => ({ onConflictDoNothing: async () => { writes.push(...values); } }) });
  spyOn(db, "insert").mockImplementation(insert as unknown as typeof db.insert);
  const kvRead = spyOn(cache, "kvGet").mockResolvedValue({ whyWrong: "Lama" });
  const kvWrite = spyOn(cache, "kvPut").mockResolvedValue();
  const idText = { whyWrong: "Periksa hubungan kedua besaran.", correctApproach: ["Bandingkan dimensi yang terlibat."] };
  const enText = { whyWrong: "Check the relationship between the quantities.", correctApproach: ["Compare the dimensions involved."] };
  const fake = spyOn(provider, "generateContentWithFallback").mockResolvedValue({
    modelUsed: "fixture", viaGateway: true, response: { finishReason: "STOP", text: JSON.stringify([{
      questionId: "question", ...idText, translations: { en: enText },
    }]) },
  });

  await generateMistakeFeedback("attempt");
  expect(fake.mock.calls[0][0].contents).toContain('"submittedIndices":[1]');
  const key = kvRead.mock.calls[0][0];
  expect(key).toMatch(/^feedback:v2:[a-f0-9]{64}$/);
  const [write] = writes as [{ payload: unknown }];
  expect(projectMistakeFeedback(write.payload, "en")).toMatchObject(enText);
  expect(projectMistakeFeedback(write.payload, "id")).toMatchObject(idText);
  expect(kvWrite).toHaveBeenCalledWith(key, write.payload, 30 * 24 * 3600);

  tables.set(attemptFeedback, [{ index: 0 }]);
  await generateMistakeFeedback("attempt");
  expect(fake).toHaveBeenCalledTimes(1);
  expect(writes).toHaveLength(1);
});

test("chapter summary versions its shared cache by locale and material revision", async () => {
  const { summarizeChapterCached } = await import("@/lib/tutor-rag");
  const cache = await import("@/lib/kv-cache");
  const { PromptExecutor } = await import("@/lib/prompt-executor");
  const ko = { type: "definition", title: "Massa jenis", content: "Massa per volume.", updatedAt: new Date(1000) };
  const select = () => ({ from: () => ({ where: async () => [ko] }) });
  spyOn(db, "select").mockImplementation(select as unknown as typeof db.select);
  const cacheValues = new Map<string, unknown>();
  const read = spyOn(cache, "kvGet").mockImplementation(async key => cacheValues.get(key) as never ?? null);
  const write = spyOn(cache, "kvPut").mockImplementation(async (key, data) => { cacheValues.set(key, data); });
  const generate = spyOn(PromptExecutor, "run").mockImplementation(async ({ variables, schema }) => ({
    success: true,
    outcome: "success",
    data: schema.parse({
      keyConcepts: [typeof variables === "object" && variables !== null && "responseLanguage" in variables && variables.responseLanguage === "en" ? "Density" : "Massa jenis"],
      commonMistakes: [], importantFormulas: [], practiceRecommendations: [],
    }),
    errors: [],
    violationCodes: [],
    retryCount: 0,
  }));
  expect((await summarizeChapterCached("student", "chapter", "Fluida", "id")).summary.keyConcepts).toEqual(["Massa jenis"]);
  expect((await summarizeChapterCached("student", "chapter", "Fluida", "en")).summary.keyConcepts).toEqual(["Density"]);
  expect(read.mock.calls.map(([key]) => key)).toEqual([
    "summary:tutor_rag/chapter_summary/v2.0.0:id:chapter:1000",
    "summary:tutor_rag/chapter_summary/v2.0.0:en:chapter:1000",
  ]);
  expect(write).toHaveBeenCalledTimes(2);
  expect(generate).toHaveBeenCalledTimes(2);
});

test("direct tutor mistake help uses locale, prompt version, and learner-scoped cache identity", async () => {
  const { TutorActionService } = await import("@/lib/tutor-actions");
  const { ContextAssembly } = await import("@/lib/context-assembly");
  const { PromptExecutor } = await import("@/lib/prompt-executor");
  const context = {
    questionPrompt: "Definisi massa jenis", options: ["A", "B"], correctOption: "A", studentAnswer: "B",
    conceptTitle: "Massa jenis", conceptContent: "Massa per volume.",
  };
  spyOn(ContextAssembly, "analyzeMistake").mockResolvedValue(context);
  const generate = spyOn(PromptExecutor, "run").mockImplementation(async ({ prompt, variables, schema }) => {
    if (!prompt) throw new Error("Expected the tutor mistake prompt");
    if (typeof variables !== "object" || variables === null || !("responseLanguage" in variables)) {
      throw new Error("Expected a locale in the tutor mistake prompt variables");
    }
    expect(prompt.version).toBe("tutor/analyze_mistake/v2.0.0");
    const label = variables.responseLanguage === "en" ? "English" : "Indonesian";
    expect(prompt.userPrompt(variables)).toContain(`RESPONSE LANGUAGE: ${label}`);
    return {
      success: true,
      outcome: "success",
      data: schema.parse({
        detectedMisconception: "Confused mass and volume.",
        mathematicalError: "Reversed the numerator and denominator.",
        socraticGuidance: label,
      }),
      errors: [],
      violationCodes: [],
      retryCount: 0,
    };
  });
  expect((await TutorActionService.analyzeMistake("problem", 1, "student-a", "en")).data.socraticGuidance).toBe("English");
  expect((await TutorActionService.analyzeMistake("problem", 1, "student-a", "id")).data.socraticGuidance).toBe("Indonesian");
  await TutorActionService.analyzeMistake("problem", 1, "student-a", "en");
  await TutorActionService.analyzeMistake("problem", 1, "student-b", "en");
  expect(generate).toHaveBeenCalledTimes(3);
});
