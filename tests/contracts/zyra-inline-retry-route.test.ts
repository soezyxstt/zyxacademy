import { beforeEach, expect, mock, test } from "bun:test";
import type { AiRetryDisposition } from "@/lib/ai/retry-disposition";
import { consumeZyraStream } from "@/lib/zyra/stream-consumer";

let retryDisposition: AiRetryDisposition | undefined;
let quota = false;
let error: Error | undefined;
let hasAccess = true;
const answer = mock(async () => {
  if (error) throw error;
  return { responseLanguage: "en", answer: "", sessionId: "owned", sources: [], failureCode: "provider_unavailable", budgetExhausted: quota, retryDisposition };
});
const save = mock(async () => ({ success: true }));
mock.module("@/app/actions/tutor", () => ({ askTutorRagAction: answer, saveTutorMessagesAction: save }));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession: async () => ({ user: { id: "student" } }) } } }));
mock.module("@/lib/student/course-access", () => ({ resolveCourseAccess: async () => ({ hasCourseAccess: hasAccess, tier: "enrolled" }) }));
mock.module("@/lib/usage-budget-service", () => ({ FREE_ALLOWANCE_IDEMPOTENCY_PREFIX: "zyra-free:" }));
mock.module("@/lib/zyra/title-ai", () => ({ generateZyraSessionTitle: async () => ({ updated: false }) }));
mock.module("@/app/api/native/student/_session", () => ({ requireNativeStudent: async () => { throw new Error("Inline requests must use their own history path"); } }));
mock.module("next/server", () => ({ after: () => {} }));
mock.module("next/headers", () => ({ headers: async () => new Headers() }));
const { POST } = await import("@/app/api/zyra/chat/route");

const request = (inline = true) => POST(new Request("https://staging.zyxacademy.com/api/zyra/chat", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ courseId: "math", question: "Explain this step", requestId: "turn-1", responseLanguage: "en", ...(inline ? { inlineConversationId: "c2c776fc-a717-499b-8b79-f3cae186cf82" } : {}) }),
}));
async function events(inline = true) {
  const response = await request(inline);
  const result = [];
  for await (const event of consumeZyraStream(response.body!)) result.push(event);
  return result;
}
beforeEach(() => { retryDisposition = undefined; quota = false; error = undefined; hasAccess = true; answer.mockClear(); save.mockClear(); });

test("inline errors expose accurate recovery without saving or redispatching", async () => {
  for (const disposition of ["same_request", "new_request", "unavailable", "uncertain"] as const) {
    retryDisposition = disposition;
    const parts = await events();
    const failure = parts.find(part => part.type === "data-error");
    expect(failure).toMatchObject({ type: "data-error", data: { retryDisposition: disposition, retryable: disposition === "same_request" || disposition === "new_request" } });
    expect(parts.some(part => part.type === "data-history" || part.type === "text-delta" || part.type === "data-ui")).toBe(false);
    expect(parts.at(-1)?.type).toBe("done");
  }
  expect(answer).toHaveBeenCalledTimes(4);
  expect(save).not.toHaveBeenCalled();
});

test("unknown provider status is not retryable and context errors carry an explicit code", async () => {
  expect((await events()).find(part => part.type === "data-error")).toMatchObject({ data: { retryDisposition: "uncertain", retryable: false } });
  error = new Error("ZYRA_TURN_CONTEXT_CHANGED");
  expect((await events()).find(part => part.type === "data-error")).toMatchObject({ data: { code: "context_changed", retryable: false } });
});

test("quota and course access still stop inline retry, and non-inline errors keep their existing flow", async () => {
  quota = true;
  retryDisposition = "new_request";
  expect((await events()).find(part => part.type === "data-error")).toMatchObject({ data: { code: "limit", retryable: false } });
  hasAccess = false;
  expect((await request()).status).toBe(403);
  expect(answer).toHaveBeenCalledTimes(1);
  hasAccess = true;
  quota = false;
  const normal = await events(false);
  expect(normal.some(part => part.type === "data-error")).toBe(false);
  expect(normal.some(part => part.type === "text-delta")).toBe(true);
});
