import { publicQuizOptionTexts } from "../../../lib/asesmen/question-options";

// --- Minimal Durable Object & Worker types (avoids requiring @cloudflare/workers-types locally) ---

interface DurableObjectStorage {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
}

interface DurableObjectState {
  storage: DurableObjectStorage;
  blockConcurrencyWhile<T>(callback: () => Promise<T>): Promise<T>;
  acceptWebSocket(ws: WebSocket, tags?: string[]): void;
  getWebSockets(tag?: string): WebSocket[];
  getTags(ws: WebSocket): string[];
}

interface DurableObjectNamespace {
  idFromName(name: string): any;
  get(id: any): any;
}

declare class WebSocketPair {
  0: WebSocket;
  1: WebSocket;
  [Symbol.iterator](): Iterator<WebSocket>;
}

interface Env {
  LIVE_QUIZ_ROOM: DurableObjectNamespace;
  LIVE_HMAC_SECRET: string | undefined;
  NEXT_APP_URL: string;
}

// Fail closed when LIVE_HMAC_SECRET is missing, and compare in constant time.
// TextEncoder keeps the comparison portable across Workers runtimes.
export function isLiveAuthorized(auth: string | null, secret: string | undefined): boolean {
  if (!secret || !auth) return false;
  const expected = new TextEncoder().encode(`Bearer ${secret}`);
  const received = new TextEncoder().encode(auth);
  if (expected.length !== received.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected[i] ^ received[i];
  return diff === 0;
}

export interface Question {
  coding?: { problemId: string; version: number; maxAttempts: number | null; assistance: "disabled" | "hints" | "full"; scoring: "best" | "latest"; durationSeconds: number };
  prompt: string;
  options: string[];
  english?: { prompt?: string; options?: (string | null)[] };
  correctIndex: number;
  origin?: "zyx_original" | "historical_reference" | "itb_example";
  sourceEventName?: string | null;
  sourceReferenceId?: string | null;
}

interface Participant {
  userId: string;
  name: string;
  score: number;
  connected: boolean;
}

type SessionState = "lobby" | "question" | "reveal" | "ended";

interface RoomState {
  sessionState: SessionState;
  currentQuestionIndex: number;
  deadlineTs: number;
  participants: Record<string, Participant>;
  // answersByQuestion[qi][userId] = { choice, receivedTs }
  answersByQuestion: Record<number, Record<string, { choice: number; receivedTs: number }>>;
  codingPending?: Record<string, number>;
  codingResults?: Record<number, Record<string, { score: number; ordinal: number }>>;
}

export interface TokenPayload {
  userId: string;
  name: string;
  sessionId: string;
  exp: number;
  isHost?: boolean;
  locale?: "id" | "en";
}

function questionPresentation(question: Question, english: boolean) {
  const translation = english ? question.english : undefined;
  const translatedOptions = translation?.options?.length === question.options.length ? translation.options : undefined;
  return {
    prompt: translation?.prompt || question.prompt,
    options: question.options.map((option, index) => translatedOptions?.[index] || publicQuizOptionTexts([option])[0] || ""),
    coding: question.coding,
    origin: question.origin,
    sourceEventName: question.sourceEventName,
    sourceReferenceId: question.sourceReferenceId,
  };
}

const BASE_POINTS = 1000;
const QUESTION_WINDOW_MS = 30_000;
const MAX_PARTICIPANTS = 150;

export class LiveQuizRoom {
  ctx: DurableObjectState;
  env: Env;
  private questions: Question[] = [];
  private roomState: RoomState = {
    sessionState: "lobby",
    currentQuestionIndex: 0,
    deadlineTs: 0,
    participants: {},
    answersByQuestion: {},
  };
  private currentOptionCounts: number[] = [];
  private sessionId = "";
  private courseId = "";

  constructor(ctx: DurableObjectState, env: Env) {
    this.ctx = ctx;
    this.env = env;
    this.ctx.blockConcurrencyWhile(async () => {
      const savedState = await this.ctx.storage.get<RoomState>("roomState");
      if (savedState) this.roomState = savedState;
      const questions = await this.ctx.storage.get<Question[]>("questions");
      if (questions) this.questions = questions;
      const sessionId = await this.ctx.storage.get<string>("sessionId");
      if (sessionId) this.sessionId = sessionId;
      const courseId = await this.ctx.storage.get<string>("courseId");
      if (courseId) this.courseId = courseId;
      this.recomputeCurrentOptionCounts();
    });
  }

  private recomputeCurrentOptionCounts(): void {
    const qi = this.roomState.currentQuestionIndex;
    const q = this.questions[qi];
    if (!q) {
      this.currentOptionCounts = [];
      return;
    }
    const counts = new Array(q.options.length).fill(0);
    const answersForQ = this.roomState.answersByQuestion[qi];
    if (answersForQ) {
      for (const ans of Object.values(answersForQ)) {
        if (ans.choice >= 0 && ans.choice < counts.length) {
          counts[ans.choice]++;
        }
      }
    }
    this.currentOptionCounts = counts;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (/\/coding-(state|reserve|result)$/.test(url.pathname) && request.method === "POST") return this.handleCoding(request);
    if (url.pathname.endsWith("/init") && request.method === "POST") {
      return this.handleInit(request);
    }
    if (url.pathname.endsWith("/control") && request.method === "POST") {
      return this.handleControl(request);
    }
    if (request.headers.get("Upgrade") === "websocket") {
      return this.handleWebSocket(request);
    }

    return new Response("Not Found", { status: 404 });
  }

  private async handleCoding(request: Request): Promise<Response> {
    if (!isLiveAuthorized(request.headers.get("Authorization"), this.env.LIVE_HMAC_SECRET)) return new Response("Unauthorized", { status: 401 });
    const data = await request.json().catch(() => null) as { userId?: string; questionIndex?: number; requestId?: string; score?: number | null; ordinal?: number } | null;
    if (!data || typeof data.userId !== "string" || !Number.isInteger(data.questionIndex)) return new Response("Invalid body", { status: 400 });
    const userId = data.userId, qi = data.questionIndex!;
    const q = this.questions[qi];
    if (!this.roomState.participants[userId]) return new Response("Forbidden", { status: 403 });
    if (!q?.coding || qi !== this.roomState.currentQuestionIndex || this.roomState.sessionState !== "question") return new Response("Question closed", { status: 409 });
    const operation = new URL(request.url).pathname.split("/").pop();
    if (operation === "coding-state") return Response.json({ coding: q.coding, deadlineMs: this.roomState.deadlineTs });
    if (typeof data.requestId !== "string" || data.requestId.length > 160) return new Response("Invalid request", { status: 400 });
    const key = `${qi}:${userId}:${data.requestId}`;
    this.roomState.codingPending ??= {};
    if (operation === "coding-reserve") {
      if (Date.now() > this.roomState.deadlineTs) return new Response("Deadline passed", { status: 409 });
      this.roomState.codingPending[key] = Date.now() + 60_000;
      await this.persistState();
      return Response.json({ ok: true });
    }
    this.roomState.codingResults ??= {};
    this.roomState.codingResults[qi] ??= {};
    const previous = this.roomState.codingResults[qi][userId];
    // Completed delivery may be replayed after an HTTP response was lost.
    if (!this.roomState.codingPending[key]) {
      if (previous && data.ordinal !== undefined && previous.ordinal >= data.ordinal) return Response.json({ ok: true });
      return new Response("Reservation required", { status: 409 });
    }
    if (this.roomState.codingPending[key] < Date.now()) return new Response("Reservation expired", { status: 409 });
    if (data.score !== null && (typeof data.score !== "number" || !Number.isFinite(data.score) || data.score < 0 || data.score > 1 || !Number.isInteger(data.ordinal) || data.ordinal! < 1)) return new Response("Invalid result", { status: 400 });
    delete this.roomState.codingPending[key];
    if (data.score !== null && data.score !== undefined && (!previous || data.ordinal! > previous.ordinal)) {
      this.roomState.codingResults[qi][userId] = { score: data.score, ordinal: data.ordinal! };
    }
    await this.persistState();
    this.sendAnswerCountsToHosts(qi);
    return Response.json({ ok: true });
  }

  // ── Init ────────────────────────────────────────────────────────────────────

  private async handleInit(request: Request): Promise<Response> {
    if (!isLiveAuthorized(request.headers.get("Authorization"), this.env.LIVE_HMAC_SECRET)) {
      return new Response("Unauthorized", { status: 401 });
    }

    const url = new URL(request.url);
    const match = url.pathname.match(/^\/room\/([^/]+)\/init$/);
    const urlSessionId = match ? match[1] : null;

    let body: {
      sessionId?: string;
      courseId?: string;
      questions?: Question[];
    };
    try {
      body = (await request.json()) as {
        sessionId?: string;
        courseId?: string;
        questions?: Question[];
      };
    } catch {
      return Response.json({ error: "Invalid body" }, { status: 400 });
    }

    if (!body || !body.sessionId || (urlSessionId && body.sessionId !== urlSessionId)) {
      return Response.json({ error: "Session ID mismatch" }, { status: 400 });
    }

    this.questions = Array.isArray(body.questions) ? body.questions : [];
    this.sessionId = body.sessionId;
    this.courseId = body.courseId ?? "";

    await this.ctx.storage.put("questions", this.questions);
    await this.ctx.storage.put("sessionId", this.sessionId);
    await this.ctx.storage.put("courseId", this.courseId);
    await this.persistState();

    return Response.json({ ok: true });
  }

  // ── Control (host commands via Next.js API proxy) ───────────────────────────

  private async handleControl(request: Request): Promise<Response> {
    if (!isLiveAuthorized(request.headers.get("Authorization"), this.env.LIVE_HMAC_SECRET)) {
      return new Response("Unauthorized", { status: 401 });
    }

    const body = (await request.json()) as { action: string };
    switch (body.action) {
      case "start":
        return this.startSession();
      case "next":
        return this.nextQuestion();
      case "reveal":
        return this.revealQuestion();
      case "end":
        return this.endSession();
      default:
        return Response.json({ error: "Unknown action" }, { status: 400 });
    }
  }

  // ── WebSocket ───────────────────────────────────────────────────────────────

  private async handleWebSocket(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const token = url.searchParams.get("token");
    if (!token) return new Response("Missing token", { status: 400 });

    const payload = await verifyHmacToken(token, this.env.LIVE_HMAC_SECRET);
    if (!payload) return new Response("Invalid or expired token", { status: 401 });

    const match = url.pathname.match(/^\/room\/([^/]+)\/websocket$/);
    const urlSessionId = match ? match[1] : null;

    if (urlSessionId && payload.sessionId !== urlSessionId) {
      return new Response("Token sessionId does not match room", { status: 403 });
    }
    if (this.sessionId && payload.sessionId !== this.sessionId) {
      return new Response("Token sessionId does not match room", { status: 403 });
    }

    const isHost = !!payload.isHost;

    if (!isHost) {
      const connectedNonHosts = Object.values(this.roomState.participants).filter(
        (p) => p.connected
      ).length;
      if (
        connectedNonHosts >= MAX_PARTICIPANTS &&
        !this.roomState.participants[payload.userId]
      ) {
        return new Response("Room full", { status: 429 });
      }
    }

    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    const tags = [`user:${payload.userId}`, isHost ? "role:host" : "role:student"];
    if (payload.locale === "en") tags.push("locale:en");
    this.ctx.acceptWebSocket(server, tags);

    if (!isHost) {
      if (!this.roomState.participants[payload.userId]) {
        this.roomState.participants[payload.userId] = {
          userId: payload.userId,
          name: payload.name,
          score: 0,
          connected: true,
        };
      } else {
        this.roomState.participants[payload.userId].connected = true;
      }
      await this.persistState();
    }

    // Send current state to the new connection
    this.sendStateSync(server, payload.userId, isHost);

    if (this.roomState.sessionState === "lobby") {
      this.broadcastLobbyUpdate();
    } else if (!isHost && this.roomState.sessionState === "question") {
      this.sendAnswerCountsToHosts(this.roomState.currentQuestionIndex);
    }

    return new Response(null, { status: 101, webSocket: client } as ResponseInit);
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const userId = this.getUserId(ws);
    if (!userId) return;

    let data: { type: string; questionIndex?: number; choice?: number; clientTs?: number };
    try {
      data = JSON.parse(typeof message === "string" ? message : new TextDecoder().decode(message));
    } catch {
      return;
    }

    if (data.type === "answer" && data.questionIndex !== undefined && data.choice !== undefined) {
      await this.handleAnswer(userId, data.questionIndex, data.choice, data.clientTs);
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const userId = this.getUserId(ws);
    const participant = userId && this.roomState.participants[userId];
    if (!userId || !participant || !this.ctx.getTags(ws).includes("role:student")) return;
    if (this.ctx.getWebSockets("role:student").some(other => other !== ws && this.getUserId(other) === userId)) return;
    const participants = { ...this.roomState.participants, [userId]: { ...participant, connected: false } };
    await this.ctx.storage.put("roomState", { ...this.roomState, participants });
    this.roomState.participants = participants;
    if (this.roomState.sessionState === "lobby") this.broadcastLobbyUpdate();
    else if (this.roomState.sessionState === "question") this.sendAnswerCountsToHosts(this.roomState.currentQuestionIndex);
  }

  async webSocketError(_ws: WebSocket, _error: unknown): Promise<void> {
    // Handled by close event
  }

  // ── Answer handling ─────────────────────────────────────────────────────────

  private async handleAnswer(
    userId: string,
    questionIndex: number,
    choice: number,
    _clientTs?: number
  ): Promise<void> {
    if (this.roomState.sessionState !== "question") return;
    if (this.questions[questionIndex]?.coding || Date.now() > this.roomState.deadlineTs) return;
    const q = this.questions[questionIndex];
    if (!q || !Number.isInteger(choice) || choice < 0 || choice >= q.options.length) return;
    if (questionIndex !== this.roomState.currentQuestionIndex) return;

    if (!this.roomState.participants[userId]) return;
    const answers = this.roomState.answersByQuestion[questionIndex] ?? {};
    // Rate limit: 1 answer per question per user
    if (Object.hasOwn(answers, userId)) return;

    const answersByQuestion = {
      ...this.roomState.answersByQuestion,
      [questionIndex]: { ...answers, [userId]: { choice, receivedTs: Date.now() } },
    };
    // The Durable Object input gate serializes other events during this write.
    // Keep the in-memory state unchanged if storage rejects the answer.
    await this.ctx.storage.put("roomState", { ...this.roomState, answersByQuestion });
    this.roomState.answersByQuestion = answersByQuestion;

    if (choice >= 0 && choice < this.currentOptionCounts.length) {
      this.currentOptionCounts[choice] = (this.currentOptionCounts[choice] ?? 0) + 1;
    }

    this.sendAnswerCountsToHosts(questionIndex);
  }

  // ── State machine ───────────────────────────────────────────────────────────

  private async startSession(): Promise<Response> {
    if (this.roomState.sessionState !== "lobby") {
      return Response.json({ error: "Not in lobby" }, { status: 400 });
    }
    if (this.questions.length === 0) {
      return Response.json({ error: "No questions" }, { status: 400 });
    }

    this.roomState.sessionState = "question";
    this.roomState.currentQuestionIndex = 0;
    this.roomState.deadlineTs = Date.now() + (this.questions[this.roomState.currentQuestionIndex]?.coding?.durationSeconds ?? QUESTION_WINDOW_MS / 1000) * 1000;
    const q = this.questions[0];
    this.currentOptionCounts = new Array(q.options.length).fill(0);
    await this.persistState();
    this.broadcastQuestion(q, 0);

    return Response.json({ ok: true });
  }

  private async nextQuestion(): Promise<Response> {
    if (this.roomState.sessionState !== "reveal") {
      return Response.json({ error: "Must reveal before advancing" }, { status: 400 });
    }

    const nextIndex = this.roomState.currentQuestionIndex + 1;
    if (nextIndex >= this.questions.length) {
      return Response.json({ error: "No more questions" }, { status: 400 });
    }

    this.roomState.sessionState = "question";
    this.roomState.currentQuestionIndex = nextIndex;
    this.roomState.deadlineTs = Date.now() + (this.questions[this.roomState.currentQuestionIndex]?.coding?.durationSeconds ?? QUESTION_WINDOW_MS / 1000) * 1000;
    const q = this.questions[nextIndex];
    this.currentOptionCounts = new Array(q.options.length).fill(0);
    await this.persistState();
    this.broadcastQuestion(q, nextIndex);

    return Response.json({ ok: true });
  }

  private async revealQuestion(): Promise<Response> {
    if (this.roomState.sessionState !== "question") {
      return Response.json({ error: "Not in question state" }, { status: 400 });
    }

    const qi = this.roomState.currentQuestionIndex;
    const q = this.questions[qi];
    if (!q) return Response.json({ error: "No question" }, { status: 400 });

    const answersForQ = this.roomState.answersByQuestion[qi] ?? {};
    const correctIndex = q.correctIndex;
    const questionDeadline = this.roomState.deadlineTs;

    const perOptionCounts = [...this.currentOptionCounts];
    if (q.coding) {
      const pending = Object.entries(this.roomState.codingPending ?? {}).some(([key, expiry]) => key.startsWith(`${qi}:`) && expiry > Date.now());
      if (pending) return Response.json({ error: "Masih ada kode yang diperiksa. Coba lagi sebentar." }, { status: 409 });
      for (const [userId, result] of Object.entries(this.roomState.codingResults?.[qi] ?? {})) {
        if (this.roomState.participants[userId]) this.roomState.participants[userId].score += Math.round(BASE_POINTS * result.score);
      }
    }

    // Score: base + linear time bonus from server receive time
    for (const [userId, answer] of Object.entries(answersForQ)) {
      if (!q.coding && answer.choice === correctIndex) {
        const elapsed = answer.receivedTs - (questionDeadline - QUESTION_WINDOW_MS);
        const timeBonus = Math.max(0, Math.round(BASE_POINTS * (1 - elapsed / QUESTION_WINDOW_MS)));
        const points = BASE_POINTS + timeBonus;
        if (this.roomState.participants[userId]) {
          this.roomState.participants[userId].score += points;
        }
      }
    }

    this.roomState.sessionState = "reveal";
    await this.persistState();

    const leaderboard = this.buildLeaderboard();

    // Broadcast reveal (correctIndex included only in reveal frame)
    this.broadcast({
      type: "reveal",
      questionIndex: qi,
      correctIndex,
      perOptionCounts,
    });

    // Personalized leaderboard to every connected socket
    for (const ws of this.ctx.getWebSockets()) {
      const wsUserId = this.getUserId(ws);
      if (!wsUserId) continue;
      const myEntry = leaderboard.find((e) => e.userId === wsUserId);
      try {
        ws.send(
          JSON.stringify({
            type: "leaderboard",
            top10: leaderboard.slice(0, 10),
            yourRank: myEntry?.rank ?? null,
            yourScore: myEntry?.score ?? 0,
          })
        );
      } catch {
        // socket gone
      }
    }

    return Response.json({ ok: true });
  }

  private async endSession(): Promise<Response> {
    if (this.roomState.sessionState === "question" && this.questions[this.roomState.currentQuestionIndex]?.coding) {
      const revealed = await this.revealQuestion();
      if (!revealed.ok) return revealed;
    }
    this.roomState.sessionState = "ended";
    await this.persistState();

    const finalBoard = this.buildLeaderboard();
    this.broadcast({ type: "ended", finalBoard });

    // POST results to callback with bounded retry
    const callbackResult = await this.sendCallback(finalBoard);
    if (!callbackResult.success) {
      console.error("sendCallback failed on session end:", callbackResult.error);
    }

    return Response.json({ ok: true, callback: callbackResult });
  }

  // ── Helpers ─────────────────────────────────────────────────────────────────

  private buildLeaderboard(): Array<{
    userId: string;
    name: string;
    score: number;
    rank: number;
  }> {
    return Object.values(this.roomState.participants)
      .sort((a, b) => b.score - a.score)
      .map((p, i) => ({ userId: p.userId, name: p.name, score: p.score, rank: i + 1 }));
  }

  private broadcast(message: unknown): void {
    const str = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(str);
      } catch {
        // skip closed
      }
    }
  }

  private broadcastQuestion(question: Question, questionIndex: number): void {
    const frame = {
      type: "question",
      questionIndex,
      deadline: this.roomState.deadlineTs,
      total: this.questions.length,
    };
    const base = JSON.stringify({ ...frame, ...questionPresentation(question, false) });
    const english = JSON.stringify({ ...frame, ...questionPresentation(question, true) });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(this.ctx.getTags(ws).includes("locale:en") ? english : base);
      } catch {
        // skip closed
      }
    }
  }

  private broadcastLobbyUpdate(): void {
    const participantCount = Object.values(this.roomState.participants).filter(
      (p) => p.connected
    ).length;
    this.broadcast({ type: "lobby_update", participantCount });
  }

  private answerCounts(questionIndex: number) {
    const q = this.questions[questionIndex];
    if (!q) return;
    const answersForQ = this.roomState.answersByQuestion[questionIndex] ?? {};
    const perOptionCounts = [...this.currentOptionCounts];
    const totalAnswered = q.coding ? Object.keys(this.roomState.codingResults?.[questionIndex] ?? {}).length : Object.keys(answersForQ).length;
    const totalParticipants = Object.values(this.roomState.participants).filter(
      (p) => p.connected
    ).length;
    return { perOptionCounts, totalAnswered, totalParticipants };
  }

  private sendAnswerCountsToHosts(questionIndex: number): void {
    const counts = this.answerCounts(questionIndex);
    if (!counts) return;
    const msg = JSON.stringify({ type: "answer_counts", questionIndex, ...counts });
    for (const ws of this.ctx.getWebSockets("role:host")) {
      try {
        ws.send(msg);
      } catch {
        // skip
      }
    }
  }

  private sendStateSync(ws: WebSocket, userId: string, isHost: boolean): void {
    const { sessionState, currentQuestionIndex, deadlineTs } = this.roomState;
    const base = { type: "state_sync", sessionState, currentQuestionIndex };

    if (sessionState === "lobby") {
      const participantCount = Object.values(this.roomState.participants).filter(
        (p) => p.connected
      ).length;
      ws.send(
        JSON.stringify({
          ...base,
          participantCount,
        })
      );
      return;
    }

    const q = this.questions[currentQuestionIndex];
    if (!q) return;
    const presentation = questionPresentation(q, this.ctx.getTags(ws).includes("locale:en"));
    const myAnswer = this.roomState.answersByQuestion[currentQuestionIndex]?.[userId]?.choice ?? null;

    if (sessionState === "question") {
      ws.send(
        JSON.stringify({
          ...base,
          ...presentation,
          deadline: deadlineTs,
          myAnswer,
          total: this.questions.length,
          ...(isHost ? this.answerCounts(currentQuestionIndex) : {}),
        })
      );
      return;
    }

    if (sessionState === "reveal") {
      const leaderboard = this.buildLeaderboard();
      const myEntry = leaderboard.find((e) => e.userId === userId);
      ws.send(
        JSON.stringify({
          ...base,
          ...presentation,
          myAnswer,
          total: this.questions.length,
          correctIndex: q.correctIndex,
          top10: leaderboard.slice(0, 10),
          yourRank: myEntry?.rank ?? null,
          yourScore: myEntry?.score ?? 0,
        })
      );
      return;
    }

    if (sessionState === "ended") {
      ws.send(JSON.stringify({ ...base, finalBoard: this.buildLeaderboard() }));
    }
  }

  private getUserId(ws: WebSocket): string | null {
    const tags = this.ctx.getTags(ws);
    const tag = tags.find((t: string) => t.startsWith("user:"));
    return tag ? tag.slice(5) : null;
  }

  private async persistState(): Promise<void> {
    await this.ctx.storage.put("roomState", this.roomState);
  }

  async sendCallback(
    leaderboard: Array<{ userId: string; name: string; score: number; rank: number }>
  ): Promise<{ success: boolean; attempts: number; error?: string }> {
    if (!this.env.NEXT_APP_URL || !this.sessionId) {
      return { success: false, attempts: 0, error: "MISSING_CONFIG_OR_SESSION_ID" };
    }
    if (!this.env.LIVE_HMAC_SECRET) {
      return { success: false, attempts: 0, error: "MISSING_LIVE_HMAC_SECRET" };
    }

    const MAX_RETRIES = 3;
    let lastError: string | undefined;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        const res = await fetch(`${this.env.NEXT_APP_URL}/api/live/callback`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.env.LIVE_HMAC_SECRET}`,
          },
          body: JSON.stringify({
            sessionId: this.sessionId,
            courseId: this.courseId,
            leaderboard,
            answersByQuestion: this.roomState.answersByQuestion,
            questions: this.questions,
            codingResults: this.roomState.codingResults ?? {},
          }),
        });

        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`HTTP ${res.status}: ${text || res.statusText}`);
        }

        return { success: true, attempts: attempt };
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
        console.error(`Realtime sendCallback attempt ${attempt}/${MAX_RETRIES} failed:`, lastError);
        if (attempt < MAX_RETRIES) {
          await new Promise((resolve) => setTimeout(resolve, attempt * 50));
        }
      }
    }

    console.error(`Realtime sendCallback failed after ${MAX_RETRIES} attempts:`, lastError);
    return { success: false, attempts: MAX_RETRIES, error: lastError };
  }
}

// ── HMAC token verification (Web Crypto) ──────────────────────────────────────

export async function verifyHmacToken(
  token: string,
  secret: string | undefined
): Promise<TokenPayload | null> {
  if (!secret) return null;
  try {
    const dotIdx = token.lastIndexOf(".");
    if (dotIdx === -1) return null;
    const payloadB64 = token.slice(0, dotIdx);
    const sigHex = token.slice(dotIdx + 1);

    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );
    const sig = hexToBytes(sigHex);
    const valid = await crypto.subtle.verify("HMAC", key, sig as BufferSource, encoder.encode(payloadB64));
    if (!valid) return null;

    const parsed = JSON.parse(
      atob(payloadB64.replace(/-/g, "+").replace(/_/g, "/"))
    );
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }

    const { userId, sessionId, name, exp, isHost, locale } = parsed as Record<string, unknown>;

    if (typeof userId !== "string" || userId.trim() === "") {
      return null;
    }
    if (typeof sessionId !== "string" || sessionId.trim() === "") {
      return null;
    }
    if (typeof name !== "string" || name.trim() === "") {
      return null;
    }
    if (typeof exp !== "number" || !Number.isFinite(exp)) {
      return null;
    }
    if (exp < Date.now()) {
      return null;
    }

    const payload: TokenPayload = {
      userId: userId.trim(),
      sessionId: sessionId.trim(),
      name: name.trim(),
      exp,
    };
    if (typeof isHost === "boolean") {
      payload.isHost = isHost;
    }
    if (locale === "en" || locale === "id") payload.locale = locale;

    return payload;
  } catch {
    return null;
  }
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}
