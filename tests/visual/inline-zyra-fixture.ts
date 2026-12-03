import type { Page } from "@playwright/test";
import { fixtureFontStyles } from "./fixtures/fonts";
import { DEFAULT_OFFLINE_POLICY } from "../../lib/offline/sync-contract";
import { mockFixtureServerActions } from "./fixture-server-action";

/** Keep background account sync and telemetry local to the visual fixture. */
export async function mockFixtureBackground(page: Page, userId = "coding-student") {
  await page.addInitScript(() => {
    if (window.top !== window) return;
    if (navigator.serviceWorker) {
      navigator.serviceWorker.register = () => Promise.reject(new DOMException("Service worker registration disabled for the fixture", "AbortError"));
    }
    localStorage.setItem("fcm_consent", "denied");
  });
  await page.route("https://www.googletagmanager.com/**", route => route.fulfill({ body: "" }));
  const identity = (url: string) => ({ protocolVersion: 1, accountId: userId, sessionId: "session", environment: new URL(url).origin, locale: "id" });
  await page.route("**/api/offline/sync", route => route.fulfill({ json: {
    ...identity(route.request().url()), cursor: "0", reset: false, hasMore: false,
    serverTime: Date.now(), leaseExpiresAt: Date.now() + 86400000,
    policy: { ...DEFAULT_OFFLINE_POLICY, autoCache: false }, enrollments: [], access: [], changes: [],
  } }));
  await page.route("**/api/offline/stream?**", route => route.fulfill({ status: 204 }));
  await page.route("**/api/offline/resource?**", route => route.fulfill({ json: {
    ...identity(route.request().url()), cursor: "0", validatedAt: Date.now(), leaseExpiresAt: Date.now() + 86400000,
    resource: { key: '["achievement_catalog",null,"catalog"]', kind: "achievement_catalog", id: "catalog", courseId: null, chapterIds: [], title: "", revision: "fixture", updatedAt: 0, estimatedBytes: 0 },
    data: { achievements: [] }, assets: [],
  } }));
}

/** Use the repository's licensed copies of the app fonts in isolated runners. */
export async function loadVisualFonts(page: Page) {
  await page.addStyleTag({ content: fixtureFontStyles() + 'body{--font-inter:"Inter";--font-lexend:"Lexend";}' });
  await page.evaluate(() => document.fonts.ready);
}

export const AI_UI_FIXTURE = { version: 1, blocks: [
  { id: "method", type: "collapsible", title: "Periksa langkah", variant: "derivation", blocks: [
    { id: "explanation", type: "markdown", content: "Tentukan nilai awal, lalu periksa tiap langkah secara berurutan." },
    { id: "formula", type: "formula_card", latex: "x^2=4", note: "Periksa kedua nilai yang memenuhi persamaan." },
  ] },
  { id: "measurements", type: "interactive_visual", kind: "chart", title: "Perpindahan benda", spec: {
    chartType: "bar", xLabel: "Waktu (s)", yLabel: "Perpindahan (m)", data: [[0, 0], [1, 2]], summary: "Pengukuran perpindahan tiap detik",
  } },
] };

export function tutorEvents(events: unknown[]) {
  return events.map(event => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n";
}

export async function mockInlineTutor(page: Page, fixturePath: string, userId: string) {
  await mockFixtureBackground(page, userId);
  const requests: Record<string, unknown>[] = [];
  let saveCalls = 0;
  await page.route("**/api/auth/get-session**", route => route.fulfill({ json: { user: { id: userId, name: "Test", email: "test@example.test" }, session: { id: "session", userId, expiresAt: "2099-01-01T00:00:00.000Z" } } }));
  await page.route("**/api/zyra/allowance**", route => route.fulfill({ json: { summary: null } }));
  await mockFixtureServerActions(page, fixturePath, name => {
    if (name === "saveTutorMessagesAction") saveCalls++;
    return { success: true, sessionId: "inline-session" };
  });
  await page.route("**/api/zyra/chat", async route => {
    requests.push(route.request().postDataJSON());
    await route.fulfill({ contentType: "text/event-stream", body: tutorEvents([
      { type: "data-session", sessionId: "inline-session" },
      { type: "text-delta", textDelta: "Mulai dari informasi yang kamu pilih. Gunakan langkah berikut untuk memeriksa hasilnya." },
      { type: "data-ui", uiSpec: AI_UI_FIXTURE },
      { type: "data-sources", sources: [] },
      { type: "data-history", saved: true },
    ]) });
  });
  return { requests, get saveCalls() { return saveCalls; } };
}
