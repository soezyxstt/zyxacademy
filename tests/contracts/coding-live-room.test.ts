import { describe, expect, it, test } from "bun:test";
import { LiveQuizRoom, verifyHmacToken } from "../../workers/realtime/src/room";
import { makeHostToken } from "../../lib/live-host-token";

type QuestionFrame = Record<string, unknown> & { type: string };
type TestSocket = { send(value: string): void };

async function setup(coding = true, questions?: object[], otherSockets: ReadonlyMap<TestSocket, string[]> = new Map()) {
  const data = new Map<string, unknown>();
  const messages: Array<{ type: string; totalAnswered?: number; perOptionCounts?: number[] }> = [];
  let beforePut: (() => Promise<void>) | undefined;
  let initialized = Promise.resolve();
  const host = { send: (value: string) => messages.push(JSON.parse(value)) };
  const context = {
    storage: {
      async get(key: string) { return data.get(key); },
      async put(key: string, value: unknown) { await beforePut?.(); data.set(key, structuredClone(value)); },
      async delete(key: string) { return data.delete(key); },
    },
    blockConcurrencyWhile(callback: () => Promise<void>) { initialized = callback(); return initialized; },
    getWebSockets: (tag?: string) => [host, ...Array.from(otherSockets).flatMap(([socket, tags]) => !tag || tags.includes(tag) ? [socket] : [])],
    getTags: (socket: TestSocket) => otherSockets.get(socket) ?? ["user:student", "role:student"], acceptWebSocket() {},
  };
  async function restoreRoom() {
    const room = new LiveQuizRoom(context as never, { LIVE_HMAC_SECRET: "secret", NEXT_APP_URL: "", LIVE_QUIZ_ROOM: {} } as never);
    await initialized;
    return room;
  }
  let room = await restoreRoom();
  async function post(operation: string, body: object, secret = "secret") { return room.fetch(new Request(`https://realtime.test/room/session/${operation}`, { method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" }, body: JSON.stringify(body) })); }
  await post("init", { sessionId: "session", courseId: "course", questions: questions ?? [{ prompt: "Python", options: coding ? [] : ["A", "B"], correctIndex: 0, ...(coding ? { coding: { problemId: "problem", version: 1, maxAttempts: null, assistance: "hints", scoring: "best", durationSeconds: 300 } } : {}) }] });
  const internal = room as unknown as { roomState: { deadlineTs: number; participants: Record<string, { userId: string; name: string; score: number; connected: boolean }>; answersByQuestion: Record<number, Record<string, unknown>>; codingPending: Record<string, number> } };
  internal.roomState.participants.student = { userId: "student", name: "Student", score: 0, connected: true };
  await post("control", { action: "start" });
  return {
    room, post, internal, data, messages,
    async restart() { room = await restoreRoom(); return room; },
    onPut(hook?: () => Promise<void>) { beforePut = hook; },
  };
}

describe("Live Quiz trusted Python grading", () => {
  it("requires service authentication and joined participant identity", async () => {
    const { post } = await setup();
    expect((await post("coding-state", { userId: "student", questionIndex: 0 }, "wrong")).status).toBe(401);
    expect((await post("coding-state", { userId: "outsider", questionIndex: 0 })).status).toBe(403);
    const state = await (await post("coding-state", { userId: "student", questionIndex: 0 })).json();
    expect(state.coding.problemId).toBe("problem");
    expect(state.deadlineMs).toBeGreaterThan(Date.now() + 250_000);
  });
  it("rejects fabricated scores and choice messages for coding questions", async () => {
    const { room, post, internal } = await setup();
    expect((await post("coding-result", { userId: "student", questionIndex: 0, requestId: "r", score: 1, ordinal: 1 })).status).toBe(409);
    await room.webSocketMessage({} as WebSocket, JSON.stringify({ type: "answer", questionIndex: 0, choice: 0 }));
    expect(internal.roomState.answersByQuestion[0]).toBeUndefined();
  });
  it("waits for grading before reveal, handles delivery replay and scores once", async () => {
    const { post, internal } = await setup();
    expect((await post("coding-reserve", { userId: "student", questionIndex: 0, requestId: "r" })).status).toBe(200);
    expect((await post("control", { action: "reveal" })).status).toBe(409);
    const result = { userId: "student", questionIndex: 0, requestId: "r", score: 0.5, ordinal: 1 };
    expect((await post("coding-result", result)).status).toBe(200);
    expect((await post("coding-result", result)).status).toBe(200);
    expect((await post("control", { action: "reveal" })).status).toBe(200);
    expect(internal.roomState.participants.student.score).toBe(500);
    expect((await post("control", { action: "reveal" })).status).toBe(400);
    expect(internal.roomState.participants.student.score).toBe(500);
  });
  it("does not accept a reservation after the server deadline", async () => {
    const { post, internal } = await setup(); internal.roomState.deadlineTs = 1;
    expect((await post("coding-reserve", { userId: "student", questionIndex: 0, requestId: "r" })).status).toBe(409);
  });
  it("keeps the legacy choice scoring path", async () => {
    const { room, post, internal } = await setup(false);
    await room.webSocketMessage({} as WebSocket, JSON.stringify({ type: "answer", questionIndex: 0, choice: 0 }));
    expect((await post("control", { action: "reveal" })).status).toBe(200);
    expect(internal.roomState.participants.student.score).toBeGreaterThanOrEqual(1000);
  });
});

function sendChoice(room: LiveQuizRoom, choice: number) {
  return room.webSocketMessage({} as WebSocket, JSON.stringify({ type: "answer", questionIndex: 0, choice }));
}

test("live choice counts follow durable writes and the first answer survives restart", async () => {
  const fixture = await setup(false);
  const pending = Promise.withResolvers<void>();
  fixture.onPut(() => pending.promise);
  const accepted = sendChoice(fixture.room, 0);
  expect(fixture.messages.filter((message) => message.type === "answer_counts")).toEqual([]);
  pending.resolve();
  await accepted;
  expect(fixture.messages.at(-1)).toMatchObject({ type: "answer_counts", totalAnswered: 1, perOptionCounts: [1, 0] });

  const restored = await fixture.restart();
  const count = fixture.messages.length;
  await sendChoice(restored, 1);
  expect(fixture.messages).toHaveLength(count);
  expect((await fixture.post("control", { action: "reveal" })).status).toBe(200);
  expect(fixture.messages.find((message) => message.type === "reveal")).toMatchObject({ perOptionCounts: [1, 0] });
  const saved = fixture.data.get("roomState") as typeof fixture.internal.roomState;
  expect(saved.answersByQuestion[0].student).toMatchObject({ choice: 0 });
  expect(saved.participants.student.score).toBeGreaterThanOrEqual(1000);
  expect((await fixture.post("control", { action: "reveal" })).status).toBe(400);
  expect((fixture.data.get("roomState") as typeof saved).participants.student.score).toBe(saved.participants.student.score);
});

test("failed live choice persistence leaves the count and first-answer slot open", async () => {
  const fixture = await setup(false);
  fixture.onPut(async () => { throw new Error("Storage unavailable"); });
  await expect(sendChoice(fixture.room, 0)).rejects.toThrow("Storage unavailable");
  expect(fixture.messages.filter((message) => message.type === "answer_counts")).toEqual([]);
  expect(fixture.internal.roomState.answersByQuestion[0]).toBeUndefined();
  fixture.onPut();
  await sendChoice(fixture.room, 1);
  expect(fixture.messages.at(-1)).toMatchObject({ type: "answer_counts", totalAnswered: 1, perOptionCounts: [0, 1] });
});

test("a reconnected Tutor receives live answer totals while a learner receives neither totals nor the answer key", async () => {
  const fixture = await setup(false);
  await sendChoice(fixture.room, 1);
  const room = await fixture.restart() as unknown as {
    sendStateSync(socket: { send(value: string): void }, id: string, host: boolean): void;
  };
  const frame = (id: string, host: boolean) => {
    let message: Record<string, unknown> = {};
    room.sendStateSync({ send(value) { message = JSON.parse(value); } }, id, host);
    return message;
  };
  expect(frame("tutor", true)).toMatchObject({ type: "state_sync", sessionState: "question",
    totalAnswered: 1, totalParticipants: 1, perOptionCounts: [0, 1] });
  const learner = frame("student", false);
  expect(learner).toMatchObject({ type: "state_sync", sessionState: "question", myAnswer: 1 });
  for (const field of ["totalAnswered", "totalParticipants", "perOptionCounts", "correctIndex"]) {
    expect(learner).not.toHaveProperty(field);
  }
});

test("signed locales select live question text while option positions, cutoff and disclosure stay shared", async () => {
  const secret = "secret";
  expect(await verifyHmacToken(makeHostToken("tutor", "Tutor", "session", secret, "en"), secret)).toMatchObject({ locale: "en", isHost: true });
  expect(await verifyHmacToken(makeHostToken("tutor", "Tutor", "session", secret), secret)).not.toHaveProperty("locale");

  const enFrames: QuestionFrame[] = [];
  const idFrames: QuestionFrame[] = [];
  const english = { send(value: string) { enFrames.push(JSON.parse(value)); } };
  const indonesian = { send(value: string) { idFrames.push(JSON.parse(value)); } };
  const sockets = new Map([
    [english, ["user:student", "role:student", "locale:en"]],
    [indonesian, ["user:student", "role:student"]],
  ]);
  const fixture = await setup(false, [
    { prompt: "Pilih satu", options: [{ text: "Satu", isCorrect: true }, "Dua"], correctIndex: 0,
      english: { prompt: "Choose one", options: ["One", null], explanation: "Private" } },
    { prompt: "Pilih lagi", options: ["Tiga", "Empat"], correctIndex: 1, english: { options: ["Wrong count"] } },
  ], sockets);
  expect(enFrames[0]).toMatchObject({ type: "question", prompt: "Choose one", options: ["One", "Dua"], questionIndex: 0 });
  expect(idFrames[0]).toMatchObject({ type: "question", prompt: "Pilih satu", options: ["Satu", "Dua"], questionIndex: 0 });
  expect(enFrames[0].deadline).toBe(idFrames[0].deadline);
  for (const frame of [enFrames[0], idFrames[0]]) {
    for (const field of ["correctIndex", "english", "explanation", "perOptionCounts"]) expect(frame).not.toHaveProperty(field);
  }

  await fixture.room.webSocketMessage(english as WebSocket, JSON.stringify({ type: "answer", questionIndex: 0, choice: 0 }));
  const restart = await fixture.restart();
  const sync = restart as unknown as { sendStateSync(socket: TestSocket, id: string, host: boolean): void };
  sync.sendStateSync(english, "student", false);
  expect(enFrames.at(-1)).toMatchObject({ type: "state_sync", sessionState: "question", options: ["One", "Dua"], myAnswer: 0 });
  expect(enFrames.at(-1)).not.toHaveProperty("correctIndex");
  expect((await fixture.post("control", { action: "reveal" })).status).toBe(200);
  expect(enFrames.find(frame => frame.type === "reveal")).toMatchObject({ correctIndex: 0, perOptionCounts: [1, 0] });
  sync.sendStateSync(english, "student", false);
  expect(enFrames.at(-1)).toMatchObject({ type: "state_sync", sessionState: "reveal", options: ["One", "Dua"], myAnswer: 0, correctIndex: 0 });
  const saved = fixture.data.get("roomState") as typeof fixture.internal.roomState;
  expect(saved.participants.student.score).toBeGreaterThanOrEqual(1000);
  expect((await fixture.post("control", { action: "next" })).status).toBe(200);
  expect(enFrames.at(-1)).toMatchObject({ type: "question", prompt: "Pilih lagi", options: ["Tiga", "Empat"], questionIndex: 1 });
});
