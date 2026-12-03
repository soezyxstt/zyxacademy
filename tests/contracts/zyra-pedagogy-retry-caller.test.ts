import { beforeEach, expect, mock, spyOn, test } from "bun:test";
import type { PromptExecutionResult } from "@/lib/prompt-executor";
import * as kv from "@/lib/kv-cache";
import * as canonical from "@/lib/zyra/canonical-runtime";

const run = mock(async (_input: Record<string, unknown>): Promise<PromptExecutionResult<unknown>> => {
  throw new Error("Unexpected generation");
});
mock.module("@/lib/prompt-executor", () => ({ PromptExecutor: { run } }));
mock.module("@/lib/learner-profile", () => ({
  buildLearnerProfile: async () => ({ weakConcepts: [], masteredConcepts: [], recentStruggles: [], recentTutorTopics: [] }),
  countDueFlashcardsForConcept: async () => 0,
  updateTutorSessionSummary: async () => {},
}));
mock.module("@/lib/learning-events", () => ({ recordLearningEvent: async () => {} }));
mock.module("@/lib/zyra/personalization", () => ({
  getZyraAdaptation: async () => null,
  composePersonalizedAnswer: (answer: string) => answer,
  recordZyraLearningEvent: async () => {},
  assertProfileFreeSharedPayload: () => {},
}));
mock.module("@/lib/zyra/ops/telemetry", () => ({
  recordZyraOperationalEventSafe: async () => {},
  zyraOperationalFingerprint: () => null,
  zyraLatencyBucket: () => "lt_1s",
  zyraSizeBucket: () => "small",
}));

// Exercise the actual caller and pedagogy harness. The provider boundary alone
// supplies execution outcomes; it must never receive a second call for the key.
const { askTutorRag } = await import("@/lib/tutor-rag");
const request = {
  studentId: "retry-caller-student", courseId: "python", courseTitle: "Python",
  question: "Jelaskan hasil pembagian ini.", responseLanguage: "id" as const,
  idempotencyKey: "retry-caller-turn", pedagogyMode: "primary" as const,
  pedagogyAction: "follow_up" as const,
  pageContext: { id: "coding:explain:fixture", label: "Pembagian", href: "/courses/python/playground", content: "result = 1 / 4\nprint(result)" },
};
const unavailable: PromptExecutionResult<unknown> = {
  success: false, outcome: "uncertain", errors: ["The request result cannot be replayed"],
  violationCodes: ["PROVIDER_OUTCOME_UNCERTAIN"], retryCount: 0, retryDisposition: "unavailable",
};

beforeEach(() => run.mockReset());

for (const scenario of [
  { disposition: "new_request", outcome: "provider_failure", error: "Confirmed HTTP 503", code: "PROVIDER_REQUEST_FAILED" },
  { disposition: "same_request", outcome: "provider_failure", error: "Request is already in progress", code: "IDEMPOTENCY_IN_PROGRESS" },
  { disposition: "unavailable", outcome: "provider_failure", error: "Request result is unavailable", code: "IDEMPOTENCY_REPLAY_UNAVAILABLE" },
  { disposition: "uncertain", outcome: "uncertain", error: "Provider outcome requires reconciliation", code: "PROVIDER_OUTCOME_UNCERTAIN" },
  { disposition: "unavailable", outcome: "quota_exceeded", error: "DAILY_QUOTA_EXCEEDED: AI allowance exhausted", code: "ALLOWANCE_TOTAL_INTERACTION_LIMIT" },
] as const) {
  test(`primary tutor preserves ${scenario.outcome}/${scenario.disposition} without executing the same key again`, async () => {
    run.mockResolvedValue(unavailable).mockResolvedValueOnce({
      success: false, outcome: scenario.outcome, errors: [scenario.error],
      violationCodes: [scenario.code], retryCount: 0, retryDisposition: scenario.disposition,
    });
    const result = await askTutorRag(request);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][0]).toMatchObject({ idempotencyKey: request.idempotencyKey, contract: { stageId: "playground" } });
    expect(result.answer).toBe("");
    expect(result.sources).toEqual([]);
    expect(result.failureCode).toBe(scenario.outcome === "quota_exceeded" ? "quota_exhausted" : "provider_unavailable");
    expect(result.budgetExhausted).toBe(scenario.outcome === "quota_exceeded");
    if (scenario.outcome !== "quota_exceeded") expect(result.retryDisposition).toBe(scenario.disposition);
  });
}

test("primary tutor keeps deterministic composition when no provider failure preceded it", async () => {
  run.mockResolvedValue({ success: false, outcome: "rejected", errors: [], violationCodes: ["INVALID_CITATION"], retryCount: 0 });
  const result = await askTutorRag({ ...request, pageContext: { ...request.pageContext, content: "" } });
  // Empty sanitized evidence composes the candidate without a provider call.
  // The pre-existing optional legacy attempt may still fall back to that text.
  expect(run).toHaveBeenCalledTimes(1);
  expect(run.mock.calls[0][0]).toMatchObject({ idempotencyKey: request.idempotencyKey, structuredOutputMode: "legacy-fallback" });
  expect(result.answer.length).toBeGreaterThan(0);
  expect(result.failureCode).toBeUndefined();
  expect(result.retryDisposition).toBeUndefined();
  expect(result.budgetExhausted).toBe(false);
});

test("active tutor retrieval bypasses shared KV reads and writes and preserves a textual hint", async () => {
  const retrieve = spyOn(canonical, "retrieveCanonicalEvidence").mockResolvedValue({ rejected: [], sources: [{
    type: "chapter", id: "momentum-source", entityType: "source_material", version: 1, score: 1,
    label: "Momentum", href: "/courses/python/material", content: "Momentum mengukur gerak suatu benda.",
  }] });
  const read = spyOn(kv, "kvGet").mockResolvedValue(null);
  const write = spyOn(kv, "kvPut").mockResolvedValue(undefined);
  run.mockResolvedValue({ success: true, outcome: "success", data: {
    covered: true, answer: "Tentukan besaran gerak yang diketahui.", sourceIds: ["momentum-source"], matchedConcepts: [], confidence: 1,
  }, errors: [], violationCodes: [], retryCount: 0 });
  try {
    const result = await askTutorRag({ ...request, pageContext: undefined, pedagogyMode: "legacy", question: "Jelaskan momentum",
      activityKind: "quiz", attemptState: "in_progress", answerReleaseState: "hidden", protectedAnswers: { correctOptions: ["42"] },
    });
    expect(retrieve.mock.calls[0]?.[0]).toMatchObject({ activityKind: "quiz", attemptState: "in_progress", answerReleaseState: "hidden" });
    expect(read).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(result.answer).toBe("Tentukan besaran gerak yang diketahui.");
    expect(result.uiSpec).toBeNull();
  } finally {
    retrieve.mockRestore();
    read.mockRestore();
    write.mockRestore();
  }
});
