import { describe, expect, test } from "bun:test";
import { readBoundedJson } from "@/lib/bounded-json";
import {
  QUIZ_SUBMIT_MAX_BYTES,
  quizSubmitSchema,
  validateQuizSubmitAnswers,
  type QuizSubmitSnapshotQuestion,
} from "@/lib/quiz/submit-answers";

const snapshot: QuizSubmitSnapshotQuestion[] = [
  { id: "single", question_type: "multiple_choice", options: ["A", "B"] },
  { id: "multi", question_type: "multiple_choices", options: ["A", "B", "C"] },
  { id: "short", question_type: "short_answer" },
  { id: "essay", question_type: "essay" },
];

function jsonRequest(body: string, headers?: Record<string, string>) {
  return new Request("http://localhost:3000/api/quiz/attempts/attempt-1", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body,
  });
}

describe("bounded JSON reader", () => {
  test("parses a valid body under the caller limit", async () => {
    const result = await readBoundedJson(jsonRequest('{"answers":{"single":0}}'), 1024);
    expect(result).toEqual({ status: "parsed", value: { answers: { single: 0 } } });
  });

  test("rejects a streamed body over the caller limit", async () => {
    const result = await readBoundedJson(jsonRequest('{"answers":{"essay":"0123456789"}}'), 16);
    expect(result).toEqual({ status: "size" });
  });

  test("rejects a declared content length over the caller limit", async () => {
    const result = await readBoundedJson(jsonRequest("{}", { "Content-Length": "999999" }), QUIZ_SUBMIT_MAX_BYTES);
    expect(result).toEqual({ status: "size" });
  });

  test("rejects invalid JSON", async () => {
    const result = await readBoundedJson(jsonRequest("{not json"), 1024);
    expect(result).toEqual({ status: "invalid" });
  });

  test("quiz submit reuses the existing native assessment body limit", () => {
    expect(QUIZ_SUBMIT_MAX_BYTES).toBe(512 * 1024);
  });
});

describe("quiz submit schema", () => {
  test("keeps valid historical answer fixtures unchanged", () => {
    const parsed = quizSubmitSchema.safeParse({
      answers: {
        single: [1],
        multi: [2, 0],
        short: "5.",
        essay: { text: "An answer", fileName: null, fileKey: null },
      },
      durationSeconds: 42,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.answers.single).toEqual([1]);
      expect(parsed.data.answers.essay).toEqual({ text: "An answer", fileName: null, fileSize: undefined, fileKey: null });
    }
  });

  test("rejects oversize strings and arrays from the native answer caps", () => {
    expect(quizSubmitSchema.safeParse({ answers: { essay: "x".repeat(20_001) } }).success).toBe(false);
    expect(quizSubmitSchema.safeParse({ answers: { multi: Array.from({ length: 101 }, () => 0) } }).success).toBe(false);
    expect(quizSubmitSchema.safeParse({ answers: { multi: ["x".repeat(241)] } }).success).toBe(false);
    expect(quizSubmitSchema.safeParse({ answers: { essay: { text: "ok", fileKey: "k".repeat(513) } } }).success).toBe(false);
  });

  test("keeps malformed objective fixtures that grading tolerates", () => {
    // Mirrors tests/gamification/submission-races-postgres.ts: 99, [-1, 99],
    // an unknown stable option string, and duplicates all submit with 200.
    for (const bad of [99, [-1, 99], "unknown-option", [0, 0]] as const) {
      expect(quizSubmitSchema.safeParse({ answers: { single: bad } }).success).toBe(true);
      expect(validateQuizSubmitAnswers({ single: bad }, snapshot)).toBeNull();
    }
  });
});

describe("quiz submit snapshot validation", () => {
  test("accepts known keys with the right container per question kind", () => {
    expect(validateQuizSubmitAnswers({ single: 0, multi: [2, 0], short: "x", essay: { text: "y" } }, snapshot)).toBeNull();
    expect(validateQuizSubmitAnswers({ single: "option-single-1", multi: ["option-multi-0"] }, snapshot)).toBeNull();
    expect(validateQuizSubmitAnswers({}, snapshot)).toBeNull();
  });

  test("rejects unknown answer keys", () => {
    expect(validateQuizSubmitAnswers({ unknown: 0 }, snapshot)).toBe("unknown");
    expect(validateQuizSubmitAnswers({ single: 0, extra: "pollution" }, snapshot)).toBe("extra");
  });

  test("rejects wrong containers and option arrays beyond the snapshot options", () => {
    expect(validateQuizSubmitAnswers({ single: { text: "x" } }, snapshot)).toBe("single");
    expect(validateQuizSubmitAnswers({ essay: 0 }, snapshot)).toBe("essay");
    expect(validateQuizSubmitAnswers({ short: ["x"] }, snapshot)).toBe("short");
    expect(validateQuizSubmitAnswers({ multi: [0, 1, 2, 0] }, snapshot)).toBe("multi");
  });
});
