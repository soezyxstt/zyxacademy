import { describe, expect, test } from "bun:test";
import type { AddressInfo } from "node:net";
import { createBrowserServer } from "../../workers/fly-browser/server.mjs";

function listen(server: ReturnType<typeof createBrowserServer>): Promise<string> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve(`http://127.0.0.1:${port}`);
    });
  });
}

function closeServer(server: ReturnType<typeof createBrowserServer>): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe("workers/fly-browser concurrency and machine affinity", () => {
  const secret = "test-fly-shared-secret";
  const auth = { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" };

  test("enforces maxConcurrentRenders synchronously across parallel requests and releases slots on failure", async () => {
    let releaseFirst!: () => void;
    let firstStarted!: () => void;
    const firstReady = new Promise<void>((r) => { firstStarted = r; });
    const firstGate = new Promise<void>((r) => { releaseFirst = r; });
    let calls = 0;

    const server = createBrowserServer(secret, {
      maxConcurrentRenders: 1,
      machineId: "test-machine-1",
      renderHtmlToPdf: async () => {
        calls += 1;
        if (calls === 1) {
          firstStarted();
          await firstGate;
          return { pdfBytes: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n"), elapsedMs: 10, profileKey: "legacy-a4" };
        }
        throw new Error("boom");
      },
    });
    const base = await listen(server);
    try {
      const req1 = fetch(`${base}/render`, { method: "POST", headers: auth, body: JSON.stringify({ html: "<p>1</p>" }) });
      await firstReady;
      const req2 = await fetch(`${base}/render`, { method: "POST", headers: auth, body: JSON.stringify({ html: "<p>2</p>" }) });
      expect(req2.status).toBe(503);
      expect(req2.headers.get("retry-after")).toBe("5");

      releaseFirst();
      const res1 = await req1;
      expect(res1.status).toBe(200);

      // Invalid payload must also release the reserved render slot
      const badReq = await fetch(`${base}/render`, { method: "POST", headers: auth, body: JSON.stringify({}) });
      expect(badReq.status).toBe(400);

      // Failing render must also release the reserved render slot
      const failReq = await fetch(`${base}/render`, { method: "POST", headers: auth, body: JSON.stringify({ html: "<p>fail</p>" }) });
      expect(failReq.status).toBe(500);

      const health = await (await fetch(`${base}/health`)).json() as { activeRenders: number; machineId: string };
      expect(health.activeRenders).toBe(0);
      expect(health.machineId).toBe("test-machine-1");
    } finally {
      await closeServer(server);
    }
  });

  test("enforces maxConcurrentSessions synchronously while Chromium is launching and returns machineId", async () => {
    let releaseLaunch!: () => void;
    let launchStarted!: () => void;
    const ready = new Promise<void>((r) => { launchStarted = r; });
    const gate = new Promise<void>((r) => { releaseLaunch = r; });
    let launchCalls = 0;

    const server = createBrowserServer(secret, {
      maxConcurrentSessions: 1,
      machineId: "sin-machine-42",
      createCdpSession: async (sessionId: string) => {
        launchCalls += 1;
        if (launchCalls === 1) {
          launchStarted();
          await gate;
          return { sessionId, browserVersion: "151.0.7922.34" };
        }
        throw new Error("launch failed");
      },
    });
    const base = await listen(server);
    try {
      const id1 = "11111111-1111-4111-8111-111111111111";
      const id2 = "22222222-2222-4222-8222-222222222222";
      const req1 = fetch(`${base}/v1/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ sessionId: id1 }) });
      await ready;

      // Second parallel session creation must be rejected with 503 while first is still launching
      const req2 = await fetch(`${base}/v1/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ sessionId: id2 }) });
      expect(req2.status).toBe(503);
      expect(req2.headers.get("retry-after")).toBe("5");

      releaseLaunch();
      const res1 = await req1;
      expect(res1.status).toBe(200);
      const body1 = await res1.json() as { sessionId: string; machineId: string; cdpPath: string };
      expect(body1.sessionId).toBe(id1);
      expect(body1.machineId).toBe("sin-machine-42");
      expect(body1.cdpPath).toBe(`/v1/sessions/${id1}/cdp`);

      // Launch failure must also release the pending slot
      const failRes = await fetch(`${base}/v1/sessions`, { method: "POST", headers: auth, body: JSON.stringify({ sessionId: id2 }) });
      expect(failRes.status).toBe(500);

      const health = await (await fetch(`${base}/health`)).json() as { pendingSessions: number };
      expect(health.pendingSessions).toBe(0);
    } finally {
      await closeServer(server);
    }
  });
});
