import { expect, mock, test } from "bun:test";
import React from "react";
import { ProductFormativeReveal } from "@/components/course/product-learning-blocks";
import { renderWithMessages } from "../helpers/render-with-messages";

const visual = { id: "answer_scene", kind: "interactive_scene", label: "Jawaban", description: "Diagram", viewBox: { x: 0, y: 0, width: 20, height: 20 }, parameters: [{ id: "x", label: "X", min: 0, max: 1, step: 1, initial: 0, control: "range" }], shapes: [{ type: "circle", cx: "x", cy: 1, r: 1 }], staticFallback: { type: "text", summary: "Awal", content: "Awal" } };
const fence = `\`\`\`zyx-visual\n${JSON.stringify(visual)}\n\`\`\``;
const formativeCheck = { checkKind: "multiple_choice", answer: "fallback", explanation: "Penjelasan", translations: { en: { explanation: "Explanation" } }, options: [{ isCorrect: true, text: fence }] };
let activeAdmin = true;
const hasAuthoringActor = mock(async () => activeAdmin);
mock.module("@/lib/auth/authoring-actor", () => ({ hasAuthoringActor }));
const resolved = { ok: true, context: { formativeCheck, article: { courseId: "course", chapterId: "chapter" } } };
let revealLocale = "id";
mock.module("next/headers", () => ({
  headers: async () => new Headers({ "x-app-locale": revealLocale }),
  cookies: async () => ({ get: () => undefined }),
}));
mock.module("@/lib/auth", () => ({ auth: { api: { getSession: async () => ({ user: { id: "admin", role: "admin" } }) } } }));
mock.module("@/lib/student/course-access", () => ({ resolveCourseAccess: async () => ({}), canAccessCourseContent: () => true }));
mock.module("@/lib/materials/formative-check-server", () => ({ formativeCheckLocatorSchema: { safeParse: (data: unknown) => ({ success: true, data }) }, resolvePublishedFormativeCheck: async () => resolved }));
const resolveDraft = mock(async () => resolved);
mock.module("@/lib/materials/formative-check-draft-server", () => ({ resolveDraftProductFormativeCheck: resolveDraft }));

test("published and draft reveal endpoints preserve a visual-only option as Markdown", async () => {
  const published = await import("@/app/api/materials/formative-check/reveal/route");
  const draft = await import("@/app/api/admin/bundles/product/[id]/formative-check/reveal/route");
  const request = () => new Request("http://localhost/reveal", { method: "POST", body: "{}" });
  for (const response of [await published.POST(request()), await draft.POST(request(), { params: Promise.resolve({ id: "draft" }) })]) {
    expect(response.status).toBe(200);
    const reveal = await response.json();
    expect(reveal.answer).toBe(`A.\n\n${fence}`);
    const html = renderWithMessages(<ProductFormativeReveal reveal={reveal} />);
    expect(html).toContain('id="answer_scene"');
    expect(html).not.toContain('kind&quot;:&quot;interactive_scene');
  }
});

test("English reveal retains the referenced answer visual", async () => {
  revealLocale = "en";
  try {
    const { POST } = await import("@/app/api/materials/formative-check/reveal/route");
    const response = await POST(new Request("http://localhost/reveal", { method: "POST", body: "{}" }));
    expect(response.status).toBe(200);
    const reveal = await response.json();
    expect(reveal.explanation).toBe("Explanation");
    expect(reveal.answer).toBe(`A.\n\n${fence}`);
  } finally {
    revealLocale = "id";
  }
});

test("draft reveal denies an inactive admin before resolving private content", async () => {
  activeAdmin = false;
  resolveDraft.mockClear();
  try {
    const { POST } = await import("@/app/api/admin/bundles/product/[id]/formative-check/reveal/route");
    const response = await POST(new Request("http://localhost/reveal", { method: "POST", body: "{}" }), { params: Promise.resolve({ id: "draft" }) });
    expect(response.status).toBe(403);
    expect(hasAuthoringActor).toHaveBeenCalledWith("admin", ["admin"]);
    expect(resolveDraft).not.toHaveBeenCalled();
  } finally { activeAdmin = true; }
});
