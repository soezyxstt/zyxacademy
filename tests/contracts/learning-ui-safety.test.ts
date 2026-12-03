import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { safeLearningUiSpecSchema, parseSafeLearningUiSpec, learningUiVisibleText } from "@/lib/assessment-ui-sdk/validated-spec";
import { aiResponseUiInputSchema, parseAiResponseUiSpec } from "@/lib/ai-ui/schema";
import { deserializeTutorMessageSources, serializeTutorMessageSources } from "@/lib/zyra/canvas/chat";
import { consumeZyraStream } from "@/lib/zyra/stream-consumer";
import { consumeOpsAiStream } from "@/lib/admin-ops-ai/chat-client";
import { appendAiUiContext } from "@/lib/ai-ui/context";

const ui = (block: unknown) => ({ version: 1, blocks: [block] });
const visual = (kind: string, spec: unknown) => ui({ type: "interactive_visual", kind, spec });

describe("Shared bounded learning UI", () => {
  test("normalizes missing IDs and retains useful nested typed content", () => {
    const parsed = parseSafeLearningUiSpec(ui({ type: "steps", title: "Hitung energi", steps: [{ title: "Substitusi", blocks: [{ type: "formula_card", latex: "E=mc^2", note: "Gunakan satuan SI." }] }] }));
    expect(parsed?.blocks[0].id).toBeTruthy();
    expect(learningUiVisibleText(parsed!)).toContain("E=mc^2");
    expect(aiResponseUiInputSchema.safeParse(parsed).success).toBe(true);
  });

  test("rejects URLs, arbitrary actions, malformed visuals, and unknown rendering fields", () => {
    const unsafe = [
      ui({ type: "image", src: "https://example.test/image", alt: "Image" }),
      visual("document", { url: "https://example.test/document" }),
      ui({ type: "markdown", content: "Text", onClick: { action: "publish" } }),
      ui({ type: "markdown", content: "![Image](https://example.test/private)" }),
      ui({ type: "markdown", content: ":::media src=\"https://example.test/private\"\n:::" }),
      ui({ type: "markdown", content: "```zyx-visual\n{}\n```" }),
      ui({ type: "markdown", content: "```desmos-graph\nx^2\n```" }),
      ui({ type: "formula_card", latex: "x", note: "<script>alert(1)</script>" }),
      ui({ type: "graph", spec: { expression: "x^2" } }),
      ui({ type: "scene_3d", spec: { summary: "Graph", surface: { fn: "fetch(x)", xRange: [0, 1], yRange: [0, 1] } } }),
      visual("flowchart", { nodes: [{ id: "a", label: "A" }], edges: [{ source: "a", target: "missing" }], altText: "Diagram", summary: "Steps" }),
    ];
    for (const value of unsafe) expect(parseSafeLearningUiSpec(value)).toBeNull();
  });

  test("bounds IDs, nesting, payload size, and renderer sampling", () => {
    expect(parseSafeLearningUiSpec({ version: 1, blocks: [{ type: "markdown", id: "same", content: "A" }, { type: "markdown", id: "same", content: "B" }] })).toBeNull();
    let block: unknown = { type: "markdown", content: "Detail" };
    for (let i = 0; i < 7; i++) block = { type: "collapsible", title: "Detail", blocks: [block] };
    expect(parseSafeLearningUiSpec(ui(block))).toBeNull();
    expect(parseSafeLearningUiSpec(ui({ type: "markdown", content: "a".repeat(70000) }))).toBeNull();
    expect(parseSafeLearningUiSpec(ui({ type: "scene_3d", spec: { summary: "Benda putar", revolution: { fn: "sqrt(x)", range: [0, 4], axis: "x", method: "disk", slices: 24 } } }))).not.toBeNull();
    expect(parseSafeLearningUiSpec(ui({ type: "scene_3d", spec: { summary: "Benda putar", revolution: { fn: "sqrt(x)", range: [0, 4], axis: "x", method: "disk", slices: 25 } } }))).toBeNull();
  });

  test("rejects unsupported statics and inconsistent thermodynamic endpoints", () => {
    const beam = { beamLength: 6, loads: [{ type: "point", x: 3, magnitude: 10 }] };
    expect(parseSafeLearningUiSpec(visual("statics", { ...beam, supports: [{ type: "pin", x: 0 }] }))).toBeNull();
    expect(parseSafeLearningUiSpec(visual("statics", { ...beam, supports: [{ type: "pin", x: 0 }, { type: "roller", x: 0 }] }))).toBeNull();
    expect(parseSafeLearningUiSpec(visual("statics", { ...beam, supports: [{ type: "fixed", x: 0 }] }))).not.toBeNull();
    expect(parseSafeLearningUiSpec(visual("statics", { ...beam, supports: [{ type: "pin", x: 0 }, { type: "roller", x: 6 }] }))).not.toBeNull();
    const thermo = { states: [{ id: "A", P: 100, V: 1 }, { id: "B", P: 200, V: 2 }], processes: [{ type: "isothermal", from: "A", to: "B" }] };
    expect(parseSafeLearningUiSpec(visual("thermo", thermo))).toBeNull();
    const validThermo = { ...thermo, states: [{ id: "A", P: 100, V: 1 }, { id: "B", P: 50, V: 2 }] };
    expect(parseSafeLearningUiSpec(visual("thermo", validThermo))).not.toBeNull();
    expect(parseSafeLearningUiSpec(visual("thermo", { ...validThermo, diagram: "ts" }))).toBeNull();
    expect(parseSafeLearningUiSpec(visual("vibration", { mass: 1e300 }))).toBeNull();
    expect(parseSafeLearningUiSpec(visual("kinematics", { bodies: [{ id: "a", x: 1e300 }] }))).toBeNull();
    expect(parseSafeLearningUiSpec(visual("vibration", {}))).not.toBeNull();
  });

  test("rejects nonfinite 3D domains and inverted washer radii", () => {
    expect(parseSafeLearningUiSpec(ui({ type: "scene_3d", spec: { summary: "Benda putar", revolution: { fn: "sqrt(x)", range: [-1, 1], axis: "x", method: "disk" } } }))).toBeNull();
    expect(parseSafeLearningUiSpec(ui({ type: "scene_3d", spec: { summary: "Cincin", revolution: { fn: "1", innerFn: "2", range: [0, 1], axis: "x", method: "washer" } } }))).toBeNull();
    expect(parseSafeLearningUiSpec(ui({ type: "scene_3d", spec: { summary: "Permukaan", surface: { fn: "1/x", xRange: [-1, 1], yRange: [0, 1], steps: 10 } } }))).toBeNull();
  });

  test("shares a JSON schema with authoring and keeps the provider schema bounded", () => {
    expect(() => z.toJSONSchema(safeLearningUiSpecSchema)).not.toThrow();
    expect(JSON.stringify(z.toJSONSchema(aiResponseUiInputSchema)).length).toBeLessThan(1500);
  });

  test("rejects unsafe content in chart labels at tool and history boundaries", () => {
    const sources = [{ type: "ko", id: "source", label: "Momentum", href: "/courses/course/concept/source" }];
    for (const label of ["news:*", "NEWS:*", "geo:0,0", "mailto:person@example.test", "javascript:alert(1)", "custom-app:open", "custom:*", "http://example.test", "https://example.test", "//example.test", "www.example.test", "<i\n title='a < b > c'>", "[Open] \n(/admin)", "[$](/admin)$", "[[kecepatan]]", ":::chart\n[]"]) {
      const spec = visual("chart", { chartType: "bar", data: [[label, 0]], summary: "Observed values" });
      expect(aiResponseUiInputSchema.safeParse(spec).success).toBe(false);
      expect(serializeTutorMessageSources(sources, undefined, spec)).toEqual(sources);
      expect(deserializeTutorMessageSources({ version: "zyra-chat-sources-v3", sources, uiSpec: spec })).toEqual({ sources });
    }
    const math = ui({ type: "markdown", content: "Compare: $a < b$. The ratio is $3:4$. Use $\\text{total}$." });
    expect(aiResponseUiInputSchema.safeParse(math).success).toBe(true);
    expect(deserializeTutorMessageSources(serializeTutorMessageSources(sources, undefined, math)).uiSpec).toEqual(parseAiResponseUiSpec(math) ?? undefined);
  });

  test("keeps segment ratios and function notation alongside sibling UI blocks", () => {
    const sources = [{ type: "ko", id: "source", label: "Geometry", href: "/courses/course/concept/source" }];
    const blocks = [
      { type: "formula_card", latex: "AB:CD=2:3" },
      { type: "markdown", content: "The ratio is AB:CD. Evaluate $[f+g](x)$." },
      { type: "markdown", content: String.raw`Evaluate $$[f+g](x)$$, \([f+g](x)\), and \[[f+g](x)\].` },
    ];
    const spec = { version: 1, blocks };
    const parsed = parseAiResponseUiSpec(spec);
    expect(parsed?.blocks).toMatchObject(blocks);
    expect(deserializeTutorMessageSources(serializeTutorMessageSources(sources, undefined, spec)).uiSpec).toEqual(parsed ?? undefined);
    for (const unsafe of ["$news:*$", "$geo:0,0$", String.raw`\(mailto:person@example.test\)`, "$$custom-app:open$$"]) {
      expect(parseAiResponseUiSpec({ version: 1, blocks: [...blocks, { type: "markdown", content: unsafe }] })).toBeNull();
      expect(parseAiResponseUiSpec(ui({ type: "formula_card", latex: unsafe }))).toBeNull();
    }
  });

  test("rejects Markdown link destinations in formula cards and accepts math notation", () => {
    for (const destination of ["/notes", "//example.com", "https://example.com", "mailto:reader@example.com", "#section", "x:notes"]) {
      expect(parseAiResponseUiSpec(ui({ type: "formula_card", latex: `[Read notes](${destination})` }))).toBeNull();
    }
    expect(parseAiResponseUiSpec(ui({ type: "formula_card", latex: "[Read\nnotes](/notes)" }))).toBeNull();
    for (const latex of ["[f+g](x)", "AB:CD=2:3"]) {
      expect(parseAiResponseUiSpec(ui({ type: "formula_card", latex }))?.blocks).toMatchObject([{ type: "formula_card", latex }]);
    }
  });

  test("keeps UI details in follow-up context within the original character budget", () => {
    const context = appendAiUiContext("Uraian utama. ".repeat(100), ui({ type: "formula_card", latex: "E=mc^2", note: "Gunakan satuan SI." }), 800);
    expect(context.length).toBeLessThanOrEqual(800);
    expect(context).toStartWith("Uraian utama.");
    expect(context).toContain("E=mc^2");
    expect(appendAiUiContext("Jawaban lama.", undefined, 800)).toBe("Jawaban lama.");
  });

  test("Zyra and Ops stream consumers emit only validated UI while preserving text", async () => {
    for (const consume of [consumeZyraStream, consumeOpsAiStream]) {
      const events = [
        { type: "text-delta", textDelta: "Jawaban utama." },
        { type: "data-ui", uiSpec: ui({ type: "markdown", content: "Detail sah." }) },
        { type: "data-ui", uiSpec: ui({ type: "action", name: "execute" }) },
        { type: "data-ui", uiSpec: ui({ type: "markdown", content: "news:*" }) },
      ];
      const stream = new ReadableStream<Uint8Array>({ start(controller) {
        for (const event of events) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
        controller.enqueue(new TextEncoder().encode("data: [DONE]\n\n"));
        controller.close();
      } });
      const parts = [];
      for await (const part of consume(stream)) parts.push(part);
      expect(parts.map((part) => part.type)).toEqual(["text-delta", "data-ui", "done"]);
    }
  });
});
