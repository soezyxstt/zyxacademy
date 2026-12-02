import { describe, expect, test } from "bun:test";
import { LEARNING_UI_DIKTAT_CANONICAL, LEARNING_UI_DIKTAT_SOURCE, LEARNING_UI_STATICS } from "@/app/visual-fixtures/learning-ui/fixture-data";
import { projectDiktatWebMarkdown } from "@/lib/materials/diktat-web-projection";
import { materializeAuthoredDiktat, type AuthoredDiktatUnits } from "@/lib/materials/diktat-v4";
import { encodeEmbeddedVisual, MAX_EMBEDDED_VISUAL_LENGTH, parseEmbeddedVisual } from "@/lib/materials/embedded-visuals";
import { splitVisualMarkdown } from "@/lib/materials/interactive-document-display";
import { buildOfflineReadingSections } from "@/lib/offline/reading-sections";

describe("Diktat learner projection", () => {
  test("ordered units become admitted UI SDK markers while authored content and provenance stay intact", () => {
    const before = JSON.stringify(LEARNING_UI_DIKTAT_SOURCE);
    const body = projectDiktatWebMarkdown(LEARNING_UI_DIKTAT_CANONICAL, LEARNING_UI_DIKTAT_SOURCE);
    const visuals = splitVisualMarkdown(body, parseEmbeddedVisual).filter(part => typeof part !== "string");
    expect(visuals.map(visual => visual.id)).toEqual(["diktat-beam-reactions", "diktat-revolution-volume"]);
    expect(body).toContain("Reaksi tumpuan memenuhi");
    expect(body).toContain("Luas penampang pada posisi");
    expect(JSON.stringify(LEARNING_UI_DIKTAT_SOURCE)).toBe(before);
    expect(LEARNING_UI_DIKTAT_CANONICAL.contentMarkdown).not.toContain("zyx-visual");
    expect(body).not.toContain("generationHash");
  });

  test("missing, stale and legacy products keep exact canonical text", () => {
    const canonical = LEARNING_UI_DIKTAT_CANONICAL;
    for (const product of [undefined,
      { ...LEARNING_UI_DIKTAT_SOURCE, schemaVersion: "diktat.v3" },
      { ...LEARNING_UI_DIKTAT_SOURCE, version: 2 },
      { ...LEARNING_UI_DIKTAT_SOURCE, generationHash: "changed" },
      { ...LEARNING_UI_DIKTAT_SOURCE, sourceHash: "changed" },
      { ...LEARNING_UI_DIKTAT_SOURCE, contentMarkdown: "Changed text" },
      { ...LEARNING_UI_DIKTAT_SOURCE, units: [] },
    ]) expect(projectDiktatWebMarkdown(canonical, product)).toBe(canonical.contentMarkdown);
  });

  test("linked Diktats require exact Article lineage and use only its registry", () => {
    const product = { ...LEARNING_UI_DIKTAT_SOURCE, sourceArticleId: "article", sourceArticleVersion: 3, sourceArticleHash: "article-hash" };
    const article = { productType: "article", id: "article", version: 3, generationHash: "article-hash", visuals: [LEARNING_UI_DIKTAT_SOURCE.visuals[0]] };
    expect(projectDiktatWebMarkdown(LEARNING_UI_DIKTAT_CANONICAL, product)).toBe(product.contentMarkdown);
    expect(projectDiktatWebMarkdown(LEARNING_UI_DIKTAT_CANONICAL, product, { ...article, version: 2 })).toBe(product.contentMarkdown);
    const body = projectDiktatWebMarkdown(LEARNING_UI_DIKTAT_CANONICAL, product, article);
    expect(body).toContain('"id":"diktat-beam-reactions"');
    expect(body).not.toContain('"id":"diktat-revolution-volume"');
  });

  test("nested worked-example references retain their place in the explanation", () => {
    const units: AuthoredDiktatUnits = [{ id: "worked-unit", ideaIds: ["idea"], parts: [{
      id: "example", kind: "worked_example", title: "Periksa gaya", problemMarkdown: "Tentukan reaksi tumpuan.",
      steps: [{ id: "step", translations: { en: { operationMarkdown: "Draw the load." } }, sourceElementRefs: ["source"], operationMarkdown: "Gambar beban.", reasonMarkdown: "Gunakan keseimbangan gaya.", parts: [{ id: "nested-ref", kind: "visual_ref", visualId: LEARNING_UI_STATICS.id }] }],
      verificationMarkdown: "Jumlah gaya vertikal nol.",
    }] }];
    const contentMarkdown = materializeAuthoredDiktat(units);
    const body = projectDiktatWebMarkdown({ ...LEARNING_UI_DIKTAT_CANONICAL, contentMarkdown }, { ...LEARNING_UI_DIKTAT_SOURCE, units, contentMarkdown, visuals: [LEARNING_UI_STATICS] });
    expect(body.indexOf("Gambar beban.")).toBeLessThan(body.indexOf("```zyx-visual"));
    expect(body.indexOf("```zyx-visual")).toBeLessThan(body.indexOf("Jumlah gaya vertikal nol."));
    expect(body).not.toContain("<!-- visual:");
    const english = projectDiktatWebMarkdown({ ...LEARNING_UI_DIKTAT_CANONICAL, contentMarkdown },
      { ...LEARNING_UI_DIKTAT_SOURCE, units, contentMarkdown, visuals: [LEARNING_UI_STATICS] }, undefined, "en");
    expect(english.indexOf("Draw the load.")).toBeLessThan(english.indexOf("```zyx-visual"));
    expect(english).toContain("Jumlah gaya vertikal nol.");
    expect(contentMarkdown).toContain("Gambar beban.");
  });

  test("marker admission rejects unsafe, oversized and deeply nested data and preserves code fences as text", () => {
    const withCode: typeof LEARNING_UI_STATICS = { ...LEARNING_UI_STATICS, ui: { version: 1, blocks: [{ type: "markdown", content: "Gunakan contoh ini:\n```python\nprint(1)\n```" }] } };
    const encoded = encodeEmbeddedVisual(withCode)!;
    expect(encoded.match(/```/g)).toHaveLength(2);
    expect(splitVisualMarkdown(encoded, parseEmbeddedVisual)[0]).toEqual(withCode);
    expect(encodeEmbeddedVisual({ ...LEARNING_UI_STATICS, ui: { version: 1, blocks: [{ type: "markdown", content: "<script>alert(1)</script>" }] } })).toBeNull();
    const huge = { ...LEARNING_UI_STATICS, staticFallback: { type: "text", summary: "Large", content: "界".repeat(50000) } };
    expect(JSON.stringify(huge).length).toBeLessThan(MAX_EMBEDDED_VISUAL_LENGTH);
    expect(encodeEmbeddedVisual(huge)).toBeNull();
    expect(parseEmbeddedVisual(JSON.stringify(huge))).toBeNull();
    let deep: unknown = { text: "end" };
    for (let index = 0; index < 100; index++) deep = { child: deep };
    expect(encodeEmbeddedVisual(deep)).toBeNull();
    expect(parseEmbeddedVisual(JSON.stringify(deep))).toBeNull();
  });

  test("portable Diktat reading renders marker geometry and formulas instead of raw JSON", () => {
    const body = projectDiktatWebMarkdown(LEARNING_UI_DIKTAT_CANONICAL, LEARNING_UI_DIKTAT_SOURCE);
    const sections = buildOfflineReadingSections({ kind: "course_material", material: { body } });
    const html = sections[0].bodyHtml!;
    expect(html).toContain('data-learning-ui-block="beam-formula"');
    expect(html).toContain('data-learning-ui-block="area-formula"');
    expect(html).toContain("<svg");
    expect(html).toContain("katex");
    expect(html).not.toContain("&quot;kind&quot;");
    expect(html).not.toMatch(/<script|<iframe|NaN|Infinity/);
  });
});
