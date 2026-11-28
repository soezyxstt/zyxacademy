import { describe, expect, test } from "bun:test";
import type { PublicArticleReadModel } from "@/lib/articles/structured-read-model";
import { offlineEnvelopeSchema } from "@/lib/offline/client-validation";
import { buildOfflineReadingSections } from "@/lib/offline/reading-sections";
import { renderOfflineVisualHtml } from "@/lib/offline/offline-snapshot-renderer";
import { LEARNING_UI_3D, LEARNING_UI_STATICS } from "@/app/visual-fixtures/learning-ui/fixture-data";

function envelope() {
  return {
    protocolVersion: 1, accountId: "student", sessionId: "session", environment: "https://staging.zyxacademy.com", locale: "id",
    resource: { key: "article:course:article", kind: "article", id: "article", courseId: "course", chapterIds: ["chapter"], title: "Gaya dan bentuk", revision: "v2", updatedAt: 10, estimatedBytes: 1000 },
    cursor: "2", validatedAt: 10, leaseExpiresAt: 1000, assets: [],
    data: {
      id: "article", courseId: "course", chapterId: "chapter", slug: "gaya", title: "Gaya dan bentuk", courseTitle: "Fisika", chapterTitle: "Gaya", chapterNumber: 1, version: 2, totalEstimatedReadingMinutes: 5,
      progress: { completedSectionIds: ["section"] }, privateAnswer: "private article answer",
      visuals: [LEARNING_UI_STATICS],
      sections: [{
        id: "section", slug: "bentuk", title: "Bentuk dan keseimbangan", sectionNumber: "1", sectionKind: "topic", learningObjective: "Periksa hubungan bentuk dan gaya.", estimatedReadingMinutes: 5, orderIndex: 0, parentSectionId: null,
        privateAnswer: "private section answer", visuals: [LEARNING_UI_3D],
        blocks: [{
          id: "block", blockKey: "block", blockType: "explanation", title: null, orderIndex: 0, content: "", privateAnswer: "private block answer",
          visuals: [LEARNING_UI_STATICS],
          parts: [
            { id: "beam-ref", kind: "visual_ref" as const, visualId: LEARNING_UI_STATICS.id },
            { id: "shape-ref", kind: "visual_ref" as const, visualId: LEARNING_UI_3D.id },
          ],
          formativeCheck: { checkKind: "multiple_choice", options: [{ id: "a", text: "A", correct: true }], evaluationMode: "choice", correctAnswer: "a", rubric: "private evaluator" },
        }],
      }],
    },
  };
}

describe("Offline learning UI projections", () => {
  test("retains canonical UI at article, section and block placement while stripping private fields", () => {
    const parsed = offlineEnvelopeSchema.parse(envelope());
    const article = parsed.data as PublicArticleReadModel;
    expect(article.visuals).toEqual([LEARNING_UI_STATICS]);
    expect(article.sections[0].visuals).toEqual([LEARNING_UI_3D]);
    expect(article.sections[0].blocks[0].visuals).toEqual([LEARNING_UI_STATICS]);
    expect(article.sections[0].blocks[0].parts).toEqual(envelope().data.sections[0].blocks[0].parts);
    expect(article.sections[0].blocks[0].formativeCheck).toEqual({ checkKind: "multiple_choice", options: [{ id: "a", text: "A" }], evaluationMode: "choice" });
    expect(JSON.stringify(parsed.data)).not.toMatch(/private|progress|correctAnswer|rubric/);
  });

  test("rejects unsafe or incomplete new visuals before they reach the offline cache", () => {
    for (const ui of [
      { version: 1, blocks: [{ type: "markdown", content: "<script>alert(1)</script>" }] },
      { version: 1, blocks: [{ type: "interactive_visual", kind: "document", spec: {} }] },
      { version: 1, blocks: [{ type: "scene_3d", spec: { surface: { fn: "import(x)", xRange: [-1, 1], yRange: [-1, 1] }, summary: "Invalid expression" } }] },
    ]) {
      const raw = envelope();
      expect(() => offlineEnvelopeSchema.parse({ ...raw, data: { ...raw.data, visuals: [{ ...LEARNING_UI_STATICS, ui }] } })).toThrow();
    }
    const raw = envelope();
    expect(() => offlineEnvelopeSchema.parse({ ...raw, data: { ...raw.data, visuals: [{ ...LEARNING_UI_STATICS, staticFallback: undefined }] } })).toThrow();
  });

  test("portable visual_ref snapshots keep geometry, calculations, closed steps and authored fallbacks", () => {
    const article = offlineEnvelopeSchema.parse(envelope()).data as PublicArticleReadModel;
    const sections = buildOfflineReadingSections({ kind: "structured_article", article });
    expect(sections).toHaveLength(1);
    const html = sections[0].bodyHtml!;
    expect(html).toContain('data-learning-ui-block="beam-formula"');
    expect(html).toContain('data-learning-ui-block="area-formula"');
    expect(html).toContain("Tentukan jari-jari penampang");
    expect(html).toContain(LEARNING_UI_STATICS.staticFallback.summary);
    expect(html).toContain(LEARNING_UI_3D.staticFallback.summary);
    expect(html).toContain("<svg");
    expect(html).toContain("<table");
    expect(html).toContain("katex");
    expect(html).not.toMatch(/<script|<iframe|<canvas|(?:src|href)="https?:|NaN|Infinity/);
    expect(html.match(/data-visual-id="beam-reactions"/g)).toHaveLength(1);
  });

  test("unreadable stored UI still shows the authored static fallback", () => {
    const html = renderOfflineVisualHtml({ ...LEARNING_UI_STATICS, ui: { version: 1, blocks: [] } });
    expect(html).toContain(LEARNING_UI_STATICS.staticFallback.summary);
    expect(html).toContain("<table");
    expect(html).not.toContain("data-learning-ui-block");
  });
});
