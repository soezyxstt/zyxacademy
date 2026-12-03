import { describe, expect, it, mock, spyOn } from "bun:test";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { createPostgresTestDb } from "../helpers/postgres";
import { buildPedagogyContext } from "@/lib/zyra/pedagogy/context";
import { composeSafeTeachingResponse } from "@/lib/zyra/pedagogy/composer";
import { selectTeachingPlan } from "@/lib/zyra/pedagogy/state-machine";
import { validateTeachingResponse } from "@/lib/zyra/pedagogy/validators";
import type { PedagogySource } from "@/lib/zyra/pedagogy/contracts";

const questionSource: PedagogySource = {
  id: "v2:question:q-1:1",
  version: 1,
  kind: "practice_question",
  title: "Latihan konsep",
  content: "Question: Jelaskan prinsip dasar.\n\nJawaban: opsi B karena alasan tertentu.",
  href: "/courses/course-1/practice",
};

function activeContext() {
  return buildPedagogyContext({
    courseId: "course-1",
    chapterId: "chapter-1",
    question: "bantu soal ini",
    action: "new_topic",
    activityKind: "quiz",
    attemptState: "in_progress",
    answerReleaseState: "hidden",
    matchState: "exact",
    allowDirectAnswerReveal: false,
    assessmentReasonCode: "ACTIVE_ASSESSMENT_SOCRATIC_ONLY",
    evidenceSufficiency: "sufficient",
    learnerResponseShape: "short_answer",
  });
}

describe("Plan 007 assessment safety", () => {
  it("removes answer-bearing sections before prompt composition", async () => {
    const { buildPedagogyPromptInput } = await import("@/lib/zyra/pedagogy/prompt-input");
    const ctx = activeContext();
    const plan = selectTeachingPlan(ctx);
    const input = buildPedagogyPromptInput(ctx, plan, ctx.explicitTopic, [questionSource]);

    expect(input.evidence[0]?.content).not.toMatch(/jawaban|opsi b/i);
  });

  it("rejects a direct answer leak during an active attempt", () => {
    const ctx = activeContext();
    const plan = selectTeachingPlan(ctx);
    const response = composeSafeTeachingResponse(ctx, plan, [questionSource], "ACTIVE_ASSESSMENT_SOCRATIC_ONLY");
    const invalid = {
      ...response,
      learnerFacingText: "Jawaban akhir adalah opsi B.",
    };
    const result = validateTeachingResponse(invalid, ctx, plan, new Map([[questionSource.id, questionSource.version]]), {
      correctOptions: ["B"],
    });

    expect(result.valid).toBe(false);
    expect(result.violations.map((item) => item.code)).toContain("ACTIVE_ASSESSMENT_LEAK");
  });

  it("keeps assessment decision and reason code in the typed response", () => {
    const ctx = activeContext();
    const plan = selectTeachingPlan(ctx);
    const response = composeSafeTeachingResponse(ctx, plan, [questionSource], "ACTIVE_ASSESSMENT_SOCRATIC_ONLY");

    expect(response.assessmentSafety).toEqual({
      decision: "scaffold_only",
      reasonCode: "ACTIVE_ASSESSMENT_SOCRATIC_ONLY",
    });
    expect(response.nextAllowedAction).not.toBe("answer_checkpoint");
  });

  it("rejects protected answers inside collapsed UI and chart data", () => {
    const ctx = activeContext();
    const plan = selectTeachingPlan(ctx);
    const response = composeSafeTeachingResponse(ctx, plan, [questionSource], "ACTIVE_ASSESSMENT_SOCRATIC_ONLY");
    for (const blocks of [
      [{ type: "collapsible", title: "Petunjuk", blocks: [{ type: "markdown", content: "Jawaban akhir adalah opsi B." }] }],
      [{ type: "interactive_visual", kind: "chart", spec: { chartType: "bar", data: [["Hasil", 42]], summary: "Nilai besaran" } }],
      [{ type: "interactive_visual", kind: "chart", caption: "Pembahasan rahasia memakai koefisien empat puluh dua.", spec: { chartType: "bar", data: [["Hasil", 0]], summary: "Nilai besaran" } }],
    ]) {
      const result = validateTeachingResponse({ ...response, uiSpec: { version: 1, blocks } }, ctx, plan,
        new Map([[questionSource.id, questionSource.version]]), { correctOptions: ["B", "42"], explanationText: "Pembahasan rahasia memakai koefisien empat puluh dua." });
      expect(result.valid).toBe(false);
      expect(result.violations.map((item) => item.code)).toContain("ACTIVE_ASSESSMENT_LEAK");
      expect(result.response?.uiSpec).toBeNull();
    }
  });

  it("keeps a safe textual hint and omits its optional UI during an active attempt", () => {
    const ctx = activeContext();
    const plan = selectTeachingPlan(ctx);
    const response = composeSafeTeachingResponse(ctx, plan, [questionSource], "ACTIVE_ASSESSMENT_SOCRATIC_ONLY");
    const result = validateTeachingResponse({ ...response, uiSpec: { version: 1, blocks: [{ type: "callout", tone: "tip", content: "Periksa satuan." }] } },
      ctx, plan, new Map([[questionSource.id, questionSource.version]]));
    expect(result.valid).toBe(true);
    expect(result.response?.learnerFacingText).toBe(response.learnerFacingText);
    expect(result.response?.uiSpec).toBeNull();
  });

  it("keeps Markdown chart directives out of a fresh protected answer and rejects a legacy receipt containing one", async () => {
    const { client, testDb } = await createPostgresTestDb();
    const userId = "protected-tutor-test", courseId = "protected-tutor-course";
    const chartAnswer = 'Identify the relevant quantity.\n\n:::chart title="Values"\n| Trial | Value |\n| --- | --- |\n| First | 42 |\n:::';
    mock.module("server-only", () => ({}));
    mock.module("@/db", () => ({ db: testDb }));
    mock.module("@/lib/auth", () => ({ auth: { api: { getSession: async () => ({ user: { id: userId } }) } } }));
    mock.module("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => undefined }));
    const rag = await import("@/lib/tutor-rag");
    const run = spyOn(rag, "askTutorRag").mockResolvedValue({
      answer: chartAnswer, responseLanguage: "en", sources: [], matchedConcepts: [], confidence: 1, grounded: false,
      cached: false, addendum: null, personalized: null, budgetExhausted: false,
    });
    try {
      await testDb.insert(schema.peran).values({ id: "protected-tutor-role", code: "admin" });
      await testDb.insert(schema.user).values({ id: userId, name: "Test", email: "protected@example.test", role: "admin" });
      await testDb.insert(schema.pengguna).values({ id: userId });
      await testDb.insert(schema.penggunaPeran).values({ id: "protected-tutor-membership", penggunaId: userId, peranId: "protected-tutor-role", source: "test" });
      await testDb.insert(schema.courses).values({ id: courseId, title: "Course", category: "Physics" });
      await testDb.insert(schema.quizTemplates).values({ id: "protected-tutor-quiz", courseId, title: "Quiz", category: "chapter", status: "draft", selectionRules: {} });
      await testDb.insert(schema.studentQuizAttempts).values({ id: "protected-tutor-attempt", templateId: "protected-tutor-quiz", studentId: userId, status: "in_progress", questionsSnapshot: [] });

      const { askTutorRagAction } = await import("@/app/actions/tutor");
      const conversationId = randomUUID();
      const turn = () => askTutorRagAction(courseId, null, "Can I get a hint?", null, [], null, "protected-turn", null, undefined, "en", conversationId);
      const fresh = await turn();
      expect(fresh).toMatchObject({ answer: "Let's focus on the core concept first. Which definition or property applies here?", historySaved: true });
      expect(fresh.uiSpec).toBeUndefined();
      expect(fresh.canvasSpec).toBeUndefined();
      expect(rag.protectedTutorText(chartAnswer, "en")).toBe(fresh.answer);
      expect(rag.protectedTutorText("Identify the relevant quantity.\n\n```mermaid\nflowchart TD\nA-->B\n```", "en")).toBe(fresh.answer);

      const rows = await testDb.select().from(schema.tutorChatMessages);
      const student = rows.find((row) => row.role === "student")!;
      const assistant = rows.find((row) => row.role === "ai")!;
      expect(assistant.content).toBe(fresh.answer);
      const receipt = student.sources as Record<string, unknown>;
      expect(receipt.answer).toBe(fresh.answer);
      expect(await turn()).toMatchObject({ answer: fresh.answer, replayed: true });

      await testDb.update(schema.tutorChatMessages).set({ sources: { ...receipt, answer: chartAnswer } }).where(eq(schema.tutorChatMessages.id, student.id));
      await expect(turn()).rejects.toThrow("ZYRA_TURN_CONTEXT_CHANGED");
      expect(run).toHaveBeenCalledTimes(1);
    } finally {
      run.mockRestore();
      await client.close();
    }
  }, 120_000);
});
