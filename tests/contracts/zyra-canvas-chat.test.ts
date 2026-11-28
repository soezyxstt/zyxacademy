import { describe, expect, test } from "bun:test";
import type { AssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import {
  deserializeTutorMessageSources,
  isZyraCanvasFeatureEnabled,
  serializeTutorMessageSources,
} from "@/lib/zyra/canvas";

const source = {
  type: "ko",
  id: "v2:idea:limit:1",
  label: "Definisi limit",
  href: "/courses/kalkulus/material",
};

const canvas = {
  version: "zyra-learning-canvas-v1" as const,
  type: "table" as const,
  title: "Ringkasan limit",
  purpose: "Membandingkan nilai fungsi pada titik yang didekati.",
  variables: [],
  controls: [],
  claimRefs: [source.id],
  altText: "Tabel ringkasan nilai fungsi.",
  fallback: {
    summary: "Nilai fungsi pada beberapa titik.",
    columns: [{ id: "x", label: "x" }, { id: "f", label: "f(x)" }],
    rows: [["1", "2"]],
  },
  rows: [["1", "2"]],
};

describe("Zyra canvas chat persistence", () => {
  test("round-trips a validated canvas with its source citations", () => {
    const serialized = serializeTutorMessageSources([source], canvas);
    const decoded = deserializeTutorMessageSources(serialized);

    expect(decoded.sources).toEqual([source]);
    expect(decoded.canvasSpec).toEqual(canvas);
  });

  test("keeps legacy source arrays compatible", () => {
    const decoded = deserializeTutorMessageSources([source]);

    expect(decoded.sources).toEqual([source]);
    expect(decoded.canvasSpec).toBeUndefined();
  });

  test("does not persist an invalid canvas", () => {
    const serialized = serializeTutorMessageSources([source], {
      ...canvas,
      rows: [],
    });

    expect(serialized).toEqual([source]);
    expect(deserializeTutorMessageSources(serialized).canvasSpec).toBeUndefined();
  });

  test("round-trips advanced UI, legacy canvas, and citations in the v3 envelope", () => {
    const uiSpec: AssessmentUiSpec = { version: 1, blocks: [{ id: "derivation", type: "collapsible", title: "Langkah", blocks: [{ id: "formula", type: "formula_card", latex: "v = at" }] }] };
    const serialized = serializeTutorMessageSources([source], canvas, uiSpec);
    expect(serialized).toMatchObject({ version: "zyra-chat-sources-v3" });
    expect(deserializeTutorMessageSources(serialized)).toEqual({ sources: [source], canvasSpec: canvas, uiSpec });
  });

  test("discards unsupported stored UI while preserving its valid citations and canvas", () => {
    const decoded = deserializeTutorMessageSources({
      version: "zyra-chat-sources-v3", sources: [source], canvasSpec: canvas,
      uiSpec: { version: 1, blocks: [{ type: "interactive_visual", kind: "document", spec: { url: "https://example.test/private" } }] },
    });
    expect(decoded).toEqual({ sources: [source], canvasSpec: canvas });
    expect(serializeTutorMessageSources([source], null, { version: 1, blocks: [{ type: "action", name: "execute" }] })).toEqual([source]);
  });

  test("keeps the learning canvas feature enabled by default", () => {
    expect(isZyraCanvasFeatureEnabled()).toBe(true);
  });
});
