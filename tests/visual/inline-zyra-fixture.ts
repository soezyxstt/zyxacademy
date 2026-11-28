import type { Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fixtureFontStyles } from "./fixtures/fonts";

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
] };

export function tutorEvents(events: unknown[]) {
  return events.map(event => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n";
}

export async function mockInlineTutor(page: Page, fixturePath: string, userId: string) {
  const requests: Record<string, unknown>[] = [];
  let saveCalls = 0;
  await page.route("**/api/auth/get-session**", route => route.fulfill({ json: { user: { id: userId, name: "Test", email: "test@example.test" }, session: { id: "session", userId, expiresAt: "2099-01-01T00:00:00.000Z" } } }));
  await page.route("**/api/zyra/allowance**", route => route.fulfill({ json: { summary: null } }));
  await page.route(`**${fixturePath}**`, async route => {
    const action = route.request().headers()["next-action"];
    if (!action) return route.fallback();
    const manifest = JSON.parse(readFileSync(".next/dev/server/server-reference-manifest.json", "utf8"));
    if (manifest.node[action]?.exportedName === "saveTutorMessagesAction") saveCalls++;
    await route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","b":"development"}\n1:${JSON.stringify({ success: true, sessionId: "inline-session" })}\n` });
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
