import { expect, test } from "bun:test";
import { FunctionPlotCanvasSchema, type FunctionPlotCanvas } from "@/lib/zyra/canvas/contracts";
import { buildDiktatVisualSnapshot, renderDiktatStaticVisual } from "@/lib/materials/diktat-static-visual";
import { authoredDiktatUnitsSchema, prepareAuthoredDiktatVisuals } from "@/lib/materials/diktat-v4";
import { visualSpecSchema, type VisualSpec } from "@/lib/materials/visual-contract";
import { LIMIT_EPSILON_DELTA_GRAPH } from "../fixtures/product-learning/limit-epsilon-delta";

const canvas = FunctionPlotCanvasSchema.parse({
  version: "zyra-learning-canvas-v1",
  type: "function_plot",
  title: "Grafik gerak",
  purpose: "Bandingkan jarak dengan dua garis acuan.",
  altText: "Jarak memakai garis penuh, kedua acuan memakai garis putus-putus dan titik-titik.",
  domain: { min: 0, max: 2, sampleCount: 40, unit: "s" },
  series: [
    { id: "distance", label: "Jarak", expression: "x", unit: "m", role: "primary" },
    { id: "lower_reference", label: "Acuan bawah", expression: "0.5", unit: "m", lineStyle: "dashed", role: "reference" },
    { id: "upper_reference", label: "Acuan atas", expression: "1.5", unit: "m", lineStyle: "dotted", role: "reference" },
  ],
  fallback: {
    summary: "Jarak berubah selama dua detik.",
    columns: [{ id: "time", label: "Waktu", unit: "s" }, { id: "distance", label: "Jarak", unit: "m" }],
    rows: [["0", "0"], ["2", "2"]],
  },
});

type CanvasHost = "learning_canvas" | "graph" | "interactive_visual";
function visualFor(kind: CanvasHost, plot: FunctionPlotCanvas = canvas, nested = false) {
  const base = { id: "motion", label: "Grafik gerak", description: plot.altText };
  const block = kind === "graph" ? { type: kind, spec: plot } : { type: kind, kind: "canvas", spec: plot };
  return visualSpecSchema.parse(kind === "learning_canvas"
    ? { ...base, kind, interactive: false, canvas: plot }
    : {
        ...base, kind: "learning_ui", learningObjective: "Bandingkan jarak dengan garis acuan.",
        ui: { version: 1, blocks: nested
          ? [{ type: "steps", steps: [{ title: "Bandingkan jarak", blocks: [{ type: "collapsible", title: "Garis acuan", defaultOpen: false, blocks: [block] }] }] }]
          : [block] },
        staticFallback: { type: "text", summary: plot.fallback.summary, content: plot.altText },
      });
}

function unitsFor(visual: VisualSpec, staticSnapshot?: ReturnType<typeof buildDiktatVisualSnapshot>) {
  return authoredDiktatUnitsSchema.parse([{ id: "unit", ideaIds: ["idea"], parts: [{
    id: "part", kind: "visual_ref", visualId: visual.id, staticMarkdown: "Bandingkan tiap garis.",
    ...(staticSnapshot ? { staticSnapshot } : {}),
  }] }]);
}

test.each(["learning_canvas", "graph", "interactive_visual"] as const)("prints each authored series style through %s", kind => {
  const visual = visualFor(kind);

  const html = renderDiktatStaticVisual(visual);
  const paths = html.match(/<path\b[^>]*stroke-width="2"[^>]*>/g) ?? [];
  expect(paths).toHaveLength(3);
  expect(paths[0]).not.toContain("stroke-dasharray");
  expect(paths[1]).toContain('stroke-dasharray="8 6"');
  expect(paths[2]).toContain('stroke-dasharray="2 5"');
  expect(html).toContain("\\left[\\pu{s}\\right]");
  expect(html).toContain("\\left[\\pu{m}\\right]");
});

// Captured from v1 before the renderer identity fix. Its hashes did not bind the line-style change.
const priorSnapshots = [
  { kind: "learning_canvas", nested: false, visualHash: "d91c78329886d8a8a43e63e0e8d42ac6cccb359a0e15377b7f7efee264e3f341", stateHash: "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a" },
  { kind: "graph", nested: false, visualHash: "b83c75fccf6b1b90f088647a10fe6bf01a301699069fd9d4b98f9fe4c39b912e", stateHash: "0be22e773d9250a3a0f361b8e76936c7b6125303c87b8f7eff74f51290a58283" },
  { kind: "interactive_visual", nested: false, visualHash: "22f2bc60caee5b1313954e2bc8131835c2e69218ca9c3e9072555dfea001c4b0", stateHash: "4a4e18a39e0f01152d9749c44762d2ffb9813f120cb1873527a01ba1676ba963" },
  { kind: "graph", nested: true, visualHash: "fc3370489fe8062745572e4c5bc493ccd75f6ed83350535a407c31e08bda182a", stateHash: "a9279750ea605ad10b8a76c16beb5c47962bf61d579b2233ce4704b49e611586" },
  { kind: "interactive_visual", nested: true, visualHash: "512ce176b8c7779a146530a14fce84ae0fe80cfdd1deebacac2534be71d845a6", stateHash: "ae2758c7cb888203e6f8a6680f4b0869da995de799136ce819942685b13cd774" },
] as const;
for (const prior of priorSnapshots) {
  test(`rejects prior styled-graph evidence through ${prior.kind}${prior.nested ? " inside steps and a disclosure" : ""}`, () => {
    const visual = visualFor(prior.kind, canvas, prior.nested);
    const snapshot = buildDiktatVisualSnapshot(visual);
    const legacySnapshot = {
      rendererVersion: prior.kind === "learning_canvas" ? "zyx-static-visual-v1" : "zyx-learning-ui-static-v1",
      visualHash: prior.visualHash, stateHash: prior.stateHash,
    };
    expect(snapshot).toMatchObject({ visualHash: prior.visualHash, stateHash: prior.stateHash });
    expect(() => prepareAuthoredDiktatVisuals(unitsFor(visual, legacySnapshot), [visual])).toThrow("DIKTAT_VISUAL_SNAPSHOT_STALE");

    const prepared = prepareAuthoredDiktatVisuals(unitsFor(visual), [visual]);
    expect(prepared[0].parts[0]).toHaveProperty("staticSnapshot", snapshot);
    expect(prepareAuthoredDiktatVisuals(prepared, [visual])).toEqual(prepared);
    expect(renderDiktatStaticVisual(visual)).toContain(`data-renderer="${snapshot.rendererVersion}"`);
  });
}

test.each(["learning_canvas", "graph", "interactive_visual"] as const)("keeps existing solid-graph evidence through %s", kind => {
  const plot = FunctionPlotCanvasSchema.parse({ ...canvas, series: canvas.series.map(series => ({ ...series, lineStyle: "solid" })) });
  const visual = visualFor(kind, plot);
  const snapshot = buildDiktatVisualSnapshot(visual);
  expect(snapshot.rendererVersion).toBe(kind === "learning_canvas" ? "zyx-static-visual-v1" : "zyx-learning-ui-static-v1");
  const units = unitsFor(visual, snapshot);
  expect(prepareAuthoredDiktatVisuals(units, [visual])).toEqual(units);
});

test("keeps existing pins for unrelated visual families", () => {
  const learningUi = visualSpecSchema.parse({
    id: "formula", kind: "learning_ui", label: "Jarak", description: "Jarak pada kecepatan tetap.",
    learningObjective: "Hitung jarak.", ui: { version: 1, blocks: [{ type: "formula_card", latex: "s=vt" }] },
    staticFallback: { type: "text", summary: "Jarak", content: "Jarak sama dengan kecepatan dikali waktu." },
  });
  for (const visual of [LIMIT_EPSILON_DELTA_GRAPH, learningUi]) {
    const snapshot = buildDiktatVisualSnapshot(visual);
    expect(snapshot.rendererVersion).toBe(visual.kind === "learning_ui" ? "zyx-learning-ui-static-v1" : "zyx-static-visual-v1");
    const units = unitsFor(visual, snapshot);
    expect(prepareAuthoredDiktatVisuals(units, [visual])).toEqual(units);
  }
});
