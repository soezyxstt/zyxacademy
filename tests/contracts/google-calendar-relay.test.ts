import { afterAll, expect, mock, test } from "bun:test";
const saved = { provider: process.env.QUEUE_PROVIDER, secret: process.env.COMPUTE_SERVICE_SECRET };
process.env.QUEUE_PROVIDER = "cloud-tasks";
process.env.COMPUTE_SERVICE_SECRET = "fixture-relay-secret";
const relayed: string[] = [];
const envelopes: Array<{ name: string; id?: string; delaySeconds?: number; data: Record<string, unknown> }> = [];
mock.module("@/lib/queue/cloud-tasks", () => ({ enqueueTask: async (event: { name: string; id?: string; delaySeconds?: number; data: Record<string, unknown> }) => { relayed.push(event.name); envelopes.push(event); return "fixture-task"; } }));
const { POST } = await import("@/app/api/internal/queue/route");
afterAll(() => {
  for (const [key, value] of [["QUEUE_PROVIDER", saved.provider], ["COMPUTE_SERVICE_SECRET", saved.secret]]) {
    if (value === undefined) delete process.env[key!]; else process.env[key!] = value;
  }
});
test("authenticated compute can relay both the daily cron and manual calendar event", async () => {
  for (const name of ["google-calendar-sync-cron", "google-calendar/sync.requested", "ai-model-catalog-cron"]) {
    const response = await POST(new Request("https://fixture.test/api/internal/queue", { method: "POST", headers: { Authorization: "Bearer fixture-relay-secret", "Content-Type": "application/json" }, body: JSON.stringify({ name, id: `fixture-${name}`, data: {} }) }));
    expect(response.status).toBe(200);
  }
  expect(relayed).toEqual(["google-calendar-sync-cron", "google-calendar/sync.requested", "ai-model-catalog-cron"]);
  expect(envelopes[0]).toEqual({ name: "google-calendar-sync-cron", id: "fixture-google-calendar-sync-cron", data: {}, delaySeconds: undefined });
  expect((await POST(new Request("https://fixture.test/api/internal/queue", { method: "POST" }))).status).toBe(401);

  for (const provider of [undefined, "cloud-tasks"] as const) {
    if (provider === undefined) delete process.env.QUEUE_PROVIDER;
    else process.env.QUEUE_PROVIDER = provider;
    const response = await POST(new Request("https://fixture.test/api/internal/queue", {
      method: "POST",
      headers: { Authorization: "Bearer fixture-relay-secret", "Content-Type": "application/json" },
      body: JSON.stringify({ name: "google-calendar-sync-cron", id: `fixture-compat-${provider ?? "unset"}`, data: {} }),
    }));
    expect(response.status).toBe(200);
  }

  process.env.QUEUE_PROVIDER = "noop";
  expect((await POST(new Request("https://fixture.test/api/internal/queue", {
    method: "POST",
    headers: { Authorization: "Bearer fixture-relay-secret", "Content-Type": "application/json" },
    body: JSON.stringify({ name: "google-calendar-sync-cron", id: "fixture-noop", data: {} }),
  }))).status).toBe(404);
});
test("relay preserves deterministic id and delaySeconds", async () => {
  process.env.QUEUE_PROVIDER = "cloud-tasks";
  const before = envelopes.length;
  const response = await POST(new Request("https://fixture.test/api/internal/queue", {
    method: "POST",
    headers: { Authorization: "Bearer fixture-relay-secret", "Content-Type": "application/json" },
    body: JSON.stringify({ name: "google-calendar-sync-cron", id: "cron:google-calendar-sync-cron:2026-12-05T00:00:00Z", data: { region: "fixture" }, delaySeconds: 3600 }),
  }));
  expect(response.status).toBe(200);
  expect(envelopes[before]).toEqual({ name: "google-calendar-sync-cron", id: "cron:google-calendar-sync-cron:2026-12-05T00:00:00Z", data: { region: "fixture" }, delaySeconds: 3600 });
});
