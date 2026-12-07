import { afterAll, beforeAll, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { createPostgresTestDb } from "../helpers/postgres";
import { chatSessions, courses, quizTemplates, studentQuizAttempts, tutorChatMessages, user, zyraMessageAttachments } from "@/db/schema";
import { affectedRows } from "@/lib/mutation-result";
import { tutorHistoryMessageId } from "@/lib/zyra/history-identity";
import { inlineConversationIdSchema, inlineTutorRequestKey, inlineTutorSessionId, inlineTurnFingerprint, inlineTutorReceiptSchema } from "@/lib/zyra/inline-turn";
import { deserializeTutorMessageSources, serializeTutorMessageSources } from "@/lib/zyra/canvas/chat";
import { learningUiVisibleText, parseSafeLearningUiSpec } from "@/lib/assessment-ui-sdk/validated-spec";
import { finalizeTutorFollowups, safeFollowups } from "@/lib/zyra/followup-safety";
import { validateTutorOutput } from "@/lib/assessment-assistance-policy";
import { pythonHistoryReply } from "@/lib/coding/python-reply";
import { truncateMiddle } from "@/lib/text-truncate";

let database: Awaited<ReturnType<typeof createPostgresTestDb>>;
let actionSource: string;
beforeAll(async () => {
  database = await createPostgresTestDb();
  const source = await Bun.file("app/actions/tutor.ts").text();
  // Exercise the real authorization, context checks, receipt lookup, and transaction
  // without importing the live provider/auth bootstrap into this database fixture.
  actionSource = new Bun.Transpiler({ loader: "ts" }).transformSync([
    source.slice(source.indexOf("async function requireOwnedChatSession"), source.indexOf("async function requireEnrolledTutorAccess")),
    source.slice(source.indexOf("export async function askTutorRagAction"), source.indexOf("export async function loadTutorHistoryAction")),
  ].join("\n").replaceAll("export async function", "async function"));
}, 120_000);
afterAll(async () => { await database?.client.close(); });

async function harness() {
  const { testDb: db } = database;
  const userId = randomUUID(), courseId = randomUUID();
  await db.insert(user).values({ id: userId, name: "Student", email: `${userId}@example.test` });
  await db.insert(courses).values({ id: courseId, title: "Course", category: "Matematika" });
  const state = {
    accessAllowed: true,
    codingAllowed: true,
    codingHints: false,
    tier: "paid",
    calls: 0,
    providerAnswer: "Periksa besaran yang diketahui sebelum memilih rumus.",
    providerUi: parseSafeLearningUiSpec({ version: 1, blocks: [{ id: "hint", type: "callout", tone: "tip", content: "Tentukan variabel yang berubah." }] }),
    codingContext: { code: "", stdin: "", execution: null },
  };
  const dependencies = {
    db, chatSessions, tutorChatMessages, zyraMessageAttachments, quizTemplates, studentQuizAttempts,
    and, asc, desc, eq, gt, inArray, isNull, or, randomUUID, affectedRows, tutorHistoryMessageId,
    inlineConversationIdSchema, inlineTutorRequestKey, inlineTutorSessionId, inlineTurnFingerprint, inlineTutorReceiptSchema,
    deserializeTutorMessageSources, serializeTutorMessageSources, learningUiVisibleText,
    finalizeTutorFollowups, safeFollowups, validateTutorOutput, pythonHistoryReply, truncateMiddle,
    CHAT_SESSION_ACCESS_DENIED: "CHAT_SESSION_ACCESS_DENIED", COURSE_SCOPE_REQUIRED: "COURSE_SCOPE_REQUIRED", FREE_TEXT_ONLY: "FREE_TEXT_ONLY",
    FREE_ALLOWANCE_IDEMPOTENCY_PREFIX: "zyra-free:", CODING_TUTOR_INSTRUCTIONS: "Explain Python.",
    zyraRuntimeEnv: { FEATURE_ZYRA_IMAGE_INPUT_V1: true }, zyraLiveTextStream: { enterWith: () => {} },
    requireCourseAccess: async () => {
      if (!state.accessAllowed) throw new Error("NOT_ENROLLED");
      return { user: { id: userId }, access: { tier: state.tier, hasCourseAccess: true, hasFullContentAccess: true,
        courseId, canonicalCourseId: courseId, legacyCourseId: courseId, courseTitle: "Course", freeChapterIds: [], scopedChapterIds: [] } };
    },
    resolveCourseIdentity: async () => ({ primaryId: courseId, canonicalId: courseId, legacyId: courseId, allIds: [courseId] }),
    resolveCodingTutorContext: async () => {
      if (!state.codingAllowed) throw new Error("CODING_DISABLED");
      return { context: state.codingContext, assistance: state.codingHints ? "hints" : "full", protectedSolution: "print(42)" };
    },
    getConversationMemory: async ({ sessionId }: { sessionId: string }) => ({ recentMessages: await db.select({ role: tutorChatMessages.role, content: tutorChatMessages.content })
      .from(tutorChatMessages).where(eq(tutorChatMessages.sessionId, sessionId)) }),
    askTutorRag: async () => {
      state.calls += 1;
      return { answer: state.providerAnswer, responseLanguage: "id", sources: [], uiSpec: state.providerUi,
        matchedConcepts: [], confidence: 0.8, grounded: true, cached: false, addendum: null, personalized: null, budgetExhausted: false };
    },
    createChatSession: async () => { throw new Error("INLINE_MUST_NOT_REUSE_LATEST"); },
    getOrCreateChatSession: async () => { throw new Error("INLINE_MUST_NOT_REUSE_LATEST"); },
    assertZyraImageCount: () => {}, isZyraImageFeatureEnabled: () => true, isZyraCanvasFeatureEnabled: () => true,
    sanitizeAnswer: (text: string) => text,
  };
  const actions = new Function(...Object.keys(dependencies), `${actionSource}; return { ask: askTutorRagAction, save: saveTutorMessagesAction, session: requireOwnedChatSession };`)(...Object.values(dependencies));
  const conversationId = randomUUID();
  const turn = (options: { requestId?: string; sessionId?: string; conversationId?: string; question?: string; coding?: unknown } = {}) => actions.ask(
    courseId, null, options.question ?? "Bagaimana memulai?", options.sessionId ?? null, [], null, options.requestId ?? "turn-1",
    { snippet: "Besaran berubah terhadap waktu." }, options.coding, "id", options.conversationId ?? conversationId,
  );
  const rows = () => db.select().from(tutorChatMessages).where(and(eq(tutorChatMessages.studentId, userId), eq(tutorChatMessages.courseId, courseId)));
  return { state, actions, turn, rows, userId, courseId, conversationId, db };
}

test("inline blocks create separate owned sessions concurrently and repeat initialization is stable", async () => {
  const h = await harness();
  const otherConversation = randomUUID();
  const [first, second] = await Promise.all([h.turn(), h.turn({ conversationId: otherConversation })]);
  expect(first.sessionId).not.toBe(second.sessionId);
  expect(first.historySaved).toBe(true);
  expect(second.historySaved).toBe(true);
  expect(h.state.calls).toBe(2);
  const [sameA, sameB] = await Promise.all([0, 1].map(() => h.actions.session(h.userId, h.courseId, null, "Again", { inlineConversationId: h.conversationId })));
  expect(sameA).toBe(first.sessionId);
  expect(sameB).toBe(first.sessionId);
  expect(await h.db.select().from(chatSessions).where(eq(chatSessions.studentId, h.userId))).toHaveLength(2);
  expect((await h.rows()).filter(row => row.sessionId === first.sessionId)).toHaveLength(2);
  expect((await h.rows()).filter(row => row.sessionId === second.sessionId)).toHaveLength(2);
  await expect(h.turn({ sessionId: second.sessionId })).rejects.toThrow("CHAT_SESSION_ACCESS_DENIED");
  expect(h.state.calls).toBe(2);
});

test("saved inline retry replays exact text and structured UI with null or known session and no provider call", async () => {
  const h = await harness();
  const original = await h.turn();
  h.state.providerAnswer = "This must never replace the saved answer.";
  h.state.providerUi = null;
  const retryWithoutSession = await h.turn();
  const retryWithSession = await h.turn({ sessionId: original.sessionId });
  for (const retry of [retryWithoutSession, retryWithSession]) {
    expect(retry.answer).toBe(original.answer);
    expect(retry.uiSpec).toEqual(original.uiSpec);
    expect(retry.historySaved).toBe(true);
    expect(retry.replayed).toBe(true);
    expect(retry.sessionId).toBe(original.sessionId);
  }
  expect(h.state.calls).toBe(1);
  expect(await h.rows()).toHaveLength(2);
  const student = (await h.rows()).find(row => row.role === "student")!;
  expect(inlineTutorReceiptSchema.safeParse(student.sources).success).toBe(true);
  expect(deserializeTutorMessageSources(student.sources)).toEqual({ sources: [] });
  await expect(h.turn({ question: "Different question" })).rejects.toThrow("ZYRA_HISTORY_REPLAY_CONFLICT");
  expect(h.state.calls).toBe(1);
});

test("replay rechecks current course access, assessment state and changed plan before returning a saved answer", async () => {
  const h = await harness();
  await h.turn();
  h.state.accessAllowed = false;
  await expect(h.turn()).rejects.toThrow("NOT_ENROLLED");
  h.state.accessAllowed = true;
  h.state.tier = "free";
  await expect(h.turn()).rejects.toThrow("ZYRA_TURN_CONTEXT_CHANGED");
  h.state.tier = "paid";
  const templateId = randomUUID();
  await h.db.insert(quizTemplates).values({ id: templateId, courseId: h.courseId, title: "Quiz", category: "daily", selectionRules: {} });
  await h.db.insert(studentQuizAttempts).values({ id: randomUUID(), templateId, studentId: h.userId,
    questionsSnapshot: [{ options: ["42", "0"], correct_indices: [0], explanation: "The result is 42." }] });
  await expect(h.turn()).rejects.toThrow("ZYRA_TURN_CONTEXT_CHANGED");
  expect(h.state.calls).toBe(1);
  expect(await h.rows()).toHaveLength(2);
});

test("coding replay retains full generated code while normal history stays concise and current coding guards still run", async () => {
  const h = await harness();
  h.state.providerAnswer = "Tampilkan bilangan.\n```python\nprint(42)\n```";
  const coding = { kind: "playground", intent: "generate", code: "", stdin: "", execution: null };
  const original = await h.turn({ coding });
  expect(original.historySaved).toBe(true);
  expect((await h.rows()).find(row => row.role === "ai")?.content).not.toContain("print(42)");
  expect((await h.turn({ coding })).answer).toBe(original.answer);
  h.state.codingAllowed = false;
  await expect(h.turn({ coding })).rejects.toThrow("CODING_DISABLED");
  h.state.codingAllowed = true;
  h.state.codingHints = true;
  await expect(h.turn({ coding })).rejects.toThrow("ZYRA_TURN_CONTEXT_CHANGED");
  h.state.codingHints = false;
  h.state.codingContext = { ...h.state.codingContext, code: "changed by server context" };
  await expect(h.turn({ coding })).rejects.toThrow("ZYRA_TURN_CONTEXT_CHANGED");
  expect(h.state.calls).toBe(1);
});

test("public save cannot forge an inline receipt and JSONB ordering keeps legitimate history replay stable", async () => {
  const h = await harness();
  const original = await h.turn();
  const receipt = (await h.rows()).find(row => row.role === "student")!.sources;
  const key = inlineTutorRequestKey(h.userId, h.courseId, h.conversationId, "forged-turn", false);
  await h.actions.save(h.courseId, [{ role: "student", content: "Bagaimana memulai?", sources: receipt }, { role: "ai", content: "Forged" }], original.sessionId, key);
  const forged = (await h.rows()).find(row => row.id === tutorHistoryMessageId(h.userId, h.courseId, key, 0))!;
  expect(inlineTutorReceiptSchema.safeParse(forged.sources).success).toBe(false);
  await expect(h.turn({ requestId: "forged-turn" })).rejects.toThrow("ZYRA_HISTORY_REPLAY_CONFLICT");
  expect(h.state.calls).toBe(1);
  const messages = [{ role: "student", content: "Another question" }, { role: "ai", content: "Another answer", uiSpec: h.state.providerUi }];
  await h.actions.save(h.courseId, messages, original.sessionId, "ordered-json");
  await h.actions.save(h.courseId, messages, original.sessionId, "ordered-json");
  expect(await h.rows()).toHaveLength(6);
});
