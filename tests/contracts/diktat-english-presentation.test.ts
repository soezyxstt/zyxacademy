import { expect, test } from "bun:test";
import { sanitizeVisualSpec } from "@/lib/articles/structured-read-model";
import { compileProductDiktatHtml } from "@/lib/bundle/product-diktat-pdf";
import { authoredDiktatUnitsSchema, prepareAuthoredDiktatVisuals } from "@/lib/materials/diktat-v4";
import { buildDiktatVisualSnapshot } from "@/lib/materials/diktat-visual-snapshot";
import { visualSpecSchema } from "@/lib/materials/visual-contract";
import { LIMIT_EPSILON_DELTA_GRAPH } from "../fixtures/product-learning/limit-epsilon-delta";

const canonicalGraph = { ...LIMIT_EPSILON_DELTA_GRAPH, label: "Grafik fungsi $f(x)$" };
const localizedGraph = { ...canonicalGraph, translations: { en: { label: "Plot of $f(x)$" } } };

test("projects only approved labels and keeps the canonical math and snapshot", () => {
  expect(sanitizeVisualSpec(localizedGraph, "en")).toMatchObject({
    id: canonicalGraph.id, label: "Plot of $f(x)$", description: canonicalGraph.description,
    functionModel: canonicalGraph.functionModel, bounds: canonicalGraph.bounds,
  });
  expect(sanitizeVisualSpec(localizedGraph)).toEqual(canonicalGraph);
  expect(buildDiktatVisualSnapshot(visualSpecSchema.parse(localizedGraph))).toEqual(buildDiktatVisualSnapshot(canonicalGraph));
  for (const en of [{ functionModel: "Injected" }, { label: "Plot of $g(x)$" }, { label: "[Plot](https://example.com)" }]) {
    expect(visualSpecSchema.safeParse({ ...canonicalGraph, translations: { en } }).success).toBe(false);
  }
});

test("compiles two presentations of the same authored Diktat and visual pin", () => {
  const visual = visualSpecSchema.parse(localizedGraph);
  const units = authoredDiktatUnitsSchema.parse([{
    id: "unit", ideaIds: ["limits"],
    parts: [
      { id: "prose", kind: "markdown", markdown: "Amati $f(x)$.", translations: { en: { markdown: "Observe $f(x)$." } } },
      { id: "visual", kind: "visual_ref", visualId: visual.id, staticMarkdown: "Lihat kedua sisi.", translations: { en: { staticMarkdown: "Look at both sides." } } },
    ],
  }]);
  const diktat = {
    title: "Limit fungsi", contentMarkdown: "Amati $f(x)$.\n\nLihat kedua sisi.",
    translations: { en: { title: "Limits of functions" } },
    ideaLinks: [{ id: "limits" }], visuals: [visual], units: prepareAuthoredDiktatVisuals(units, [visual]),
  };
  const canonical = compileProductDiktatHtml({ diktat });
  const english = compileProductDiktatHtml({ diktat }, "en");
  expect(canonical).toContain('<html lang="id">');
  expect(canonical).toContain("Amati ");
  expect(canonical).toContain("Lihat kedua sisi.");
  expect(english).toContain('<html lang="en">');
  expect(english).toContain("Observe ");
  expect(english).toContain("Look at both sides.");
  expect(english).toContain("Plot of ");
  expect(english).toContain('<annotation encoding="application/x-tex">f(x)</annotation>');
  expect(() => compileProductDiktatHtml({ diktat: {
    ...diktat, units: [{ ...units[0], parts: [{ id: "prose", kind: "markdown", markdown: "Amati $f(x)$.", translations: { en: { markdown: "Observe $g(x)$." } } }] }],
  } }, "en")).toThrow("DIKTAT_UNITS_INVALID");
});
