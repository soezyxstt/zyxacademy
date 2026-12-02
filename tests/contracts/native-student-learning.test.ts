import { beforeEach, describe, expect, mock, test } from "bun:test";
import { externalVideoPath, isFlashcardReviewReceipt, learningApi, learningRequestPath, learningRouteViews, liveHostPattern } from "@/packages/native-parity/student/learning/contracts";
import { createStudentFixtureRequest } from "@/packages/native-parity/student/fixture-request";
import { applyLiveStateSync, type LiveQuizState } from "@/packages/native-parity/student/learning/live-socket";
import { createLearningFixtureRequest, learningFixtureCases } from "@/packages/native-parity/student/learning/fixtures";
import { PKA_COURSE_ID } from "@/lib/pka-config";
import type { Locale } from "@/lib/i18n/locale";

const sessionGuard = mock(async (_request: Request): Promise<{ userId: string } | Response> => ({ userId: "student-a" }));
const courseRead = mock(async (_courseId: string, _locale?: Locale) => ({ title: "Calculation", legacyId: "calculus" }));
const accessRead = mock(async (_context: { courseId: string; userId: string }) => ({ hasCourseAccess: true, hasFullContentAccess: true }));
const flashcardAccess = mock(async (_userId: string, _courseId: string) => ({ policy: { capabilities: { canReviewFlashcard: true } } }));
const conceptRead = mock(async (_id: string, _slug: string, _student: string) => null);
const reviewQueue = mock(async (_userId: string, _courseId: string) => []);
const submitReview = mock(async (..._arguments: unknown[]) => ({ nextReviewDue: new Date("2026-07-23T10:00Z"), nextIntervalDays: 3, nextBox: 2 }));
const videosRead = mock(async (..._arguments: unknown[]) => ({
  hasFullContentAccess: false,
  chapters: [{ id: "limits", title: "Limits" }],
  playlists: [{ id: "fundamentals", title: "Fundamentals", description: null, videos: [{
    id: "intro", title: "Introduction", description: null, chapterId: "limits", chapterTitle: "Limits",
    thumbnailUrl: null, duration: 120, locked: true,
    videoUrl: "https://example.test/private.mp4", fallbackVideoUrl: "https://example.test/fallback.mp4", videoKey: "private.mp4",
  }] }],
}));
const pkaRead = mock(async (_input: unknown) => null);
const announceRead = mock(async (_userId: string, _announcementId: string) => "ok");
const revalidate = mock((_path: string) => {});

mock.module("@/app/api/native/student/_session", () => ({ requireNativeStudent: sessionGuard }));
mock.module("@/lib/course-utils", () => ({ getCourse: courseRead, getStudentCourseAccess: flashcardAccess }));
mock.module("@/lib/student/course-access", () => ({ resolveCourseAccess: accessRead }));
mock.module("@/lib/concept-explorer-service", () => ({ getConceptExplorerData: conceptRead }));
mock.module("@/lib/flashcard-actions", () => ({ getReviewQueue: reviewQueue, submitReview }));
mock.module("@/app/actions/video-actions", () => ({ getCourseVideosData: videosRead }));
mock.module("@/lib/learning-analytics", () => ({ getCourseLearningSummary: mock() }));
mock.module("@/lib/student/idea-mastery-read", () => ({ getStudentIdeaMasteryReadModel: mock() }));
mock.module("@/lib/student/legacy-mastery-read", () => ({ getLegacyMasteryReadModel: mock() }));
mock.module("@/lib/student/native-pka-learning", () => ({ readNativePkaLearning: pkaRead, acknowledgeNativePkaAnnouncement: announceRead }));
mock.module("@/lib/env", () => ({ env: { FEATURE_LIVE: "1", NEXT_PUBLIC_REALTIME_URL: "https://realtime.example" } }));
mock.module("next/cache", () => ({ revalidatePath: revalidate }));

const { GET, POST } = await import("@/app/api/native/student/learning/route");
const request = (query: string, body?: unknown) => new Request(`https://student.example${learningApi}${query}`,
  body ? { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json" } } : undefined);

beforeEach(() => {
  for (const spy of [sessionGuard, courseRead, accessRead, flashcardAccess, conceptRead, reviewQueue, submitReview, videosRead, pkaRead, announceRead, revalidate]) spy.mockClear();
});

describe("native student learning HTTPS boundary", () => {
  test("short-circuits current-account and role failures before reads or writes", async () => {
    sessionGuard.mockResolvedValueOnce(Response.json({ error: "ACCOUNT_CHANGED" }, { status: 409 }));
    expect((await GET(request("?view=concept&courseId=calc&slug=limit"))).status).toBe(409);
    expect(courseRead).not.toHaveBeenCalled();
    sessionGuard.mockResolvedValueOnce(Response.json({ error: "STUDENT_REQUIRED" }, { status: 403 }));
    expect((await POST(request("", { action: "pka-announcement-read", announcementId: "ann" }))).status).toBe(403);
    expect(announceRead).not.toHaveBeenCalled();
  });

  test("validates duplicate parameters, scoped locators, and PKA stage before reading", async () => {
    for (const url of ["?view=path&view=video&courseId=calc", "?view=concept&courseId=calc", "?view=concept&courseId=calc&slug=%2Fhidden",
      "?view=pka-stage&subject=matematika&stage=4", "?view=pka-stage&subject=secret&stage=1", "?view=progress&courseId=calc&studentId=student-b"]) {
      expect((await GET(request(url))).status).toBe(400);
    }
    expect(courseRead).not.toHaveBeenCalled();
    expect(pkaRead).not.toHaveBeenCalled();
    const forged = await POST(request("", { action: "flashcard-review", courseId: "calc", flashcardId: "card", grade: 3,
      isExamMode: false, studentId: "student-b" }));
    expect(forged.status).toBe(400);
    expect(submitReview).not.toHaveBeenCalled();
  });

  test("limits streamed JSON before the review service sees oversized input", async () => {
    const oversized = request("", { action: "flashcard-review", courseId: "calc", flashcardId: "card", grade: 3,
      isExamMode: true, manualAnswer: "x".repeat(65_537) });
    expect((await POST(oversized)).status).toBe(400);
    expect(submitReview).not.toHaveBeenCalled();
  });

  test("returns lock state without reading a concept or flashcard queue after entitlement loss", async () => {
    accessRead.mockResolvedValueOnce({ hasCourseAccess: true, hasFullContentAccess: false });
    const concept = await GET(request("?view=concept&courseId=calc&slug=limit"));
    expect(await concept.json()).toEqual({ view: "concept", state: "locked", courseTitle: "Calculation" });
    expect(concept.headers.get("cache-control")).toBe("private, no-store");
    expect(conceptRead).not.toHaveBeenCalled();

    flashcardAccess.mockResolvedValueOnce({ policy: { capabilities: { canReviewFlashcard: false } } });
    const flashcards = await GET(request("?view=flashcard&courseId=calc"));
    expect(await flashcards.json()).toEqual({ view: "flashcard", state: "locked", courseTitle: "Calculation" });
    expect(reviewQueue).not.toHaveBeenCalled();
  });

  test("submits the web review operation with session identity, exam fields, course and locale", async () => {
    const review = request("", { action: "flashcard-review", courseId: "math", flashcardId: "card", grade: 3, manualAnswer: "left and right", isExamMode: true });
    review.headers.set("Accept-Language", "en");
    const result = await POST(review);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ nextReviewDue: "2026-07-23T10:00:00.000Z", nextIntervalDays: 3, nextBox: 2 });
    expect(submitReview).toHaveBeenCalledWith("student-a", "card", 3, "left and right", true, "math", "en");
    expect(revalidate).toHaveBeenCalledWith("/courses/math/flashcard");
    submitReview.mockRejectedValueOnce(new Error("FLASHCARD_ACCESS_DENIED"));
    expect((await POST(request("", { action: "flashcard-review", courseId: "math", flashcardId: "other-card", grade: 3, isExamMode: false }))).status).toBe(403);
  });

  test("passes the session identity, stage locator and requested language to PKA", async () => {
    const stage = request("?view=pka-stage&subject=fisika&stage=2&attemptId=own-attempt&locale=en");
    stage.headers.set("Accept-Language", "id");
    expect((await GET(stage)).status).toBe(404);
    expect(courseRead).toHaveBeenCalledWith(PKA_COURSE_ID, "en");
    expect(pkaRead).toHaveBeenCalledWith({ view: "pka-stage", userId: "student-a", courseTitle: "Calculation", stage: { subject: "fisika", number: 2, attemptId: "own-attempt" }, locale: "en" });
  });

  test("lists videos without pre-minting playback URLs", async () => {
    const response = await GET(request("?view=video&courseId=calc"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(videosRead).toHaveBeenCalledWith("calc", { includePlayback: false });
    const data = await response.json();
    expect(data.hasFullContentAccess).toBe(false);
    expect(data.playlists[0].videos).toEqual([{
      id: "intro", title: "Introduction", description: null, chapterId: "limits", chapterTitle: "Limits",
      thumbnailUrl: null, duration: 120, locked: true,
    }]);
  });
});

describe("native student learning fixtures", () => {
  test("defines three deterministic cases for each owned route, including PKA aliases and live host", () => {
    const patterns = Object.keys(learningRouteViews).concat(liveHostPattern);
    expect(patterns).toHaveLength(17);
    expect(new Set(learningFixtureCases.map((item) => item.id)).size).toBe(51);
    for (const pattern of patterns) expect(learningFixtureCases.filter((item) => item.pattern === pattern)).toHaveLength(3);
  });

  test("PKA gates aliases, preserves stage, and returns only owned attempt metadata", async () => {
    const enrolled = createLearningFixtureRequest();
    const denied = createLearningFixtureRequest("revoked");
    const alias = learningRequestPath("pka-material", { materialId: "nested" }, {});
    expect(await (await enrolled(alias)).json()).toMatchObject({ view: "pka-material", state: "ready" });
    expect(await (await denied(alias)).json()).toMatchObject({ state: "redirect", path: "/courses/tutorial-pka/daftar" });
    const ready = learningRequestPath("pka-stage", { subject: "matematika", stage: "1" }, { attemptId: "pka-attempt-complete" });
    expect(await (await enrolled(ready)).json()).toMatchObject({ stage: { stage: 1 }, attempt: { status: "completed", score: 75 } });
    const other = ready.replace("pka-attempt-complete", "another-account-attempt");
    expect((await enrolled(other)).status).toBe(404);
  });

  test("binds fixture mutations to one transport and recovers a failed request without stale data", async () => {
    const flashcardPath = learningRequestPath("flashcard", { id: "calculus" }, {});
    const offline = createLearningFixtureRequest("offline");
    await expect(offline(flashcardPath)).rejects.toThrow("Network request failed");
    expect((await offline(flashcardPath)).status).toBe(200);
    const current = createLearningFixtureRequest();
    const independent = createLearningFixtureRequest();
    await current(learningApi, { method: "POST", body: JSON.stringify({ action: "flashcard-review", flashcardId: "card-1", grade: 3 }) });
    expect((await (await current(flashcardPath)).json()).cards).toHaveLength(1);
    expect((await (await independent(flashcardPath)).json()).cards).toHaveLength(2);
  });
});

test("normalizes authorized YouTube playback locators without rewriting a signed storage URL", () => {
  expect(externalVideoPath("youtube/QvmF7d8V9_A")).toBe("https://www.youtube.com/watch?v=QvmF7d8V9_A");
  expect(externalVideoPath("youtube/https://other.test")).toBeNull();
  const direct = "https://storage.test/asset.mp4?signature=a%3Db";
  expect(externalVideoPath(direct)).toBe(direct);
});

test("restores the revealed question, options, and score from the worker after reconnect", () => {
  const initial: LiveQuizState = {
    connectionStatus: "connected", sessionState: "lobby", participantCount: 0, currentQuestion: null, myAnswer: null,
    countdown: 0, answerCounts: [], totalAnswered: 0, totalParticipants: 0, revealCorrectIndex: null, top10: [],
    yourRank: null, yourScore: 0, finalBoard: [],
  };
  const revealed = applyLiveStateSync(initial, { sessionState: "reveal", currentQuestionIndex: 1,
    prompt: "Which value is correct?", options: ["One", "Two"], correctIndex: 1, yourRank: 1, yourScore: 100 });
  expect(revealed).toMatchObject({
    sessionState: "reveal", revealCorrectIndex: 1, yourScore: 100,
    currentQuestion: { questionIndex: 1, prompt: "Which value is correct?", options: ["One", "Two"], deadline: 0, total: 0 },
  });
});

test("accepts flashcard advancement only after the SM-2 receipt validates", () => {
  const receipt = { nextReviewDue: "2026-07-23T10:00:00.000Z", nextIntervalDays: 3, nextBox: 2 };
  expect(isFlashcardReviewReceipt(receipt)).toBeTrue();
  expect(isFlashcardReviewReceipt({ ...receipt, nextBox: -1 })).toBeFalse();
  expect(isFlashcardReviewReceipt({ ...receipt, nextReviewDue: "unparseable" })).toBeFalse();
  expect(isFlashcardReviewReceipt({ success: true })).toBeFalse();
});

test("composes the PKA stage fixture through the assessment start, answer, submit, and result endpoints", async () => {
  const learner = createStudentFixtureRequest("enrolled");
  const stage = (number: string, attemptId?: string) => learningRequestPath("pka-stage", { subject: "matematika", stage: number }, attemptId ? { attemptId } : {});
  const api = "/api/native/student/assessment/tutorial-pka/quiz/pka-fixture-quiz";
  const gateway = await (await learner(stage("1"))).json();
  expect(gateway.stage.status).toBe("unlocked");
  const started = await (await learner(api, { method: "POST", body: JSON.stringify({ requestId: "fixture-start" }) })).json();
  const player = await (await learner(`${api}?attemptId=${started.attemptId}`)).json();
  expect(player.player.questions).toHaveLength(2);
  expect(player.player.questions[0]).not.toHaveProperty("correctIndex");
  expect((await learner(`${api}/attempt/${started.attemptId}`, { method: "POST", body: JSON.stringify({ answers: { "pka-limit": 2 } }) })).status).toBe(200);
  expect(await (await learner(stage("1", started.attemptId))).json()).toMatchObject({ attempt: { status: "completed", score: 75 } });
  expect(await (await learner(stage("2"))).json()).toMatchObject({ stage: { status: "skipped" } });
  expect(await (await learner(`${api}/summary/${started.attemptId}`)).json()).toMatchObject({ kind: "summary", result: { score: 75 } });
});
