import { describe, expect, test } from "bun:test";
import { parseCanonicalDiktatMarkdownToHtml } from "@/lib/bundle/product-diktat-pdf";
import { z } from "zod";
import * as planck from "planck";
import { learningUiVisualSpecSchema, visualSpecSchema } from "@/lib/materials/visual-contract";
import { sanitizeVisualSpec } from "@/lib/articles/structured-read-model";
import { buildDiktatVisualSnapshot, renderDiktatStaticVisual } from "@/lib/materials/diktat-static-visual";
import { prepareAuthoredDiktatVisuals } from "@/lib/materials/diktat-v4";
import { renderLearningUiStatic } from "@/lib/materials/learning-ui-static";
import { kinematicsSimSpecSchema } from "@/lib/assessment-ui-sdk/engineering-sim-schema";
import { kinematicsBodyDensity } from "@/lib/assessment-ui-sdk/kinematics-physics";
import { parseAssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import { FunctionPlotCanvasSchema, type CanvasSpec } from "@/lib/zyra/canvas/contracts";
import { validateCanvasSpec } from "@/lib/zyra/canvas/validator";
import { LEARNING_UI_STATICS, LEARNING_UI_3D } from "@/app/visual-fixtures/learning-ui/fixture-data";

const motionCanvas = FunctionPlotCanvasSchema.parse({
  version: "zyra-learning-canvas-v1", type: "function_plot", title: "Perpindahan",
  purpose: "Bandingkan fungsi dan garis acuan.", altText: "Perpindahan terhadap waktu.",
  domain: { min: 0, max: 2, sampleCount: 40, unit: "s" },
  series: [{ id: "distance", label: "Jarak", expression: "x", unit: "m", lineStyle: "dashed", role: "reference" }],
  fallback: {
    summary: "Perpindahan sebanding dengan waktu.",
    columns: [{ id: "time", label: "Waktu", unit: "s" }, { id: "distance", label: "Jarak", unit: "m" }],
    rows: [["0", "0"], ["2", "2"]],
  },
});

describe("Persistent learning UI visuals", () => {
  test("publishes the exact bounded schema and keeps accepted visuals in the public article", () => {
    const schema = JSON.stringify(z.toJSONSchema(visualSpecSchema));
    expect(schema).toContain('"learning_ui"');
    expect(schema).toContain('"learningObjective"');
    expect(schema).toContain('"scene_3d"');
    expect(sanitizeVisualSpec(LEARNING_UI_STATICS)).toEqual(LEARNING_UI_STATICS);
    expect(visualSpecSchema.parse(LEARNING_UI_3D)).toEqual(LEARNING_UI_3D);
  });

  test("rejects unbound media, executable content, malformed simulations and missing print fallback", () => {
    for (const block of [
      { type: "image", src: "https://example.com/image.png", alt: "image" },
      { type: "interactive_visual", kind: "document", spec: {} },
      { type: "markdown", content: "<img src=x onerror=alert(1)>" },
      { type: "scene_3d", spec: { surface: { fn: "import(x)", xRange: [-1, 1], yRange: [-1, 1] }, summary: "invalid" } },
      { type: "interactive_visual", kind: "kinematics", spec: { bodies: [{ id: "a" }], joints: [{ type: "distance", bodyA: "a", bodyB: "missing" }] } },
    ]) expect(learningUiVisualSpecSchema.safeParse({ ...LEARNING_UI_STATICS, ui: { version: 1, blocks: [block] } }).success).toBe(false);
    expect(learningUiVisualSpecSchema.safeParse({ ...LEARNING_UI_STATICS, staticFallback: undefined }).success).toBe(false);
  });

  test("keeps admitted graph units and reference styling identical in live and print models", () => {
    const visual = learningUiVisualSpecSchema.parse({ ...LEARNING_UI_STATICS, ui: { version: 1, blocks: [
      { type: "graph", spec: motionCanvas },
      { type: "interactive_visual", kind: "canvas", spec: motionCanvas },
    ] } });
    const reader = parseAssessmentUiSpec(visual.ui)!;
    const printed: CanvasSpec[] = [];
    renderLearningUiStatic(visual.ui, { renderCanvas: canvas => { printed.push(canvas); return "<svg/>"; } });
    expect(printed).toHaveLength(2);
    reader.blocks.forEach((block, index) => {
      if (block.type !== "graph" && block.type !== "interactive_visual") throw new Error("Expected graph block");
      const live = validateCanvasSpec(block.spec);
      expect(live.isValid).toBe(true);
      expect(live.spec).toEqual(motionCanvas);
      expect(live.spec).toEqual(printed[index]);
    });
  });

  test("rejects malformed graph units and styles instead of replacing them with defaults", () => {
    for (const canvas of [
      { ...motionCanvas, domain: { ...motionCanvas.domain, unit: "invalid!" } },
      ...["unit", "lineStyle", "role"].map(field => ({ ...motionCanvas, series: [{ ...motionCanvas.series[0], [field]: "invalid!" }] })),
    ]) expect(validateCanvasSpec(canvas).isValid).toBe(false);
  });

  test("rejects blank reader text before admitting an otherwise valid learning visual", () => {
    for (const blank of ["", " \n\t "]) {
      for (const block of [
        { type: "formula_card", latex: blank },
        { type: "formula_card", latex: "E=mv^2/2", note: blank },
        { type: "graph", spec: motionCanvas, caption: blank },
        { type: "scene_3d", spec: { points: [{ position: [1, 0, 0] }], summary: "Titik pada sumbu x." }, caption: blank },
        { type: "interactive_visual", kind: "vibration", spec: {}, caption: blank },
        { type: "steps", steps: [{ title: "Periksa", summary: blank, blocks: [{ type: "markdown", content: "Isi" }] }] },
        { type: "collapsible", title: blank, blocks: [{ type: "markdown", content: "Isi" }] },
      ]) {
        expect(learningUiVisualSpecSchema.safeParse({ ...LEARNING_UI_STATICS, ui: { version: 1, blocks: [block] } }).success).toBe(false);
      }
    }
  });

  test("admitted text remains readable and printable with omitted notes or padded prose", () => {
    const visual = learningUiVisualSpecSchema.parse({ ...LEARNING_UI_STATICS, ui: { version: 1, blocks: [
      { type: "markdown", content: "" },
      { type: "callout", tone: "info", content: " \n " },
      { type: "steps", steps: [{ title: "  Hitung energi  ", blocks: [
        { type: "formula_card", latex: "  E=mv^2/2  " },
        { type: "formula_card", latex: "E=mv^2/2", note: "  Gunakan satuan SI.  " },
      ] }] },
      { type: "graph", spec: motionCanvas, caption: "  Perpindahan terhadap waktu.  " },
    ] } });
    expect(parseAssessmentUiSpec(visual.ui)?.blocks).toHaveLength(4);
    const html = renderDiktatStaticVisual(visual);
    expect(html).toContain("Gunakan satuan SI.");
    expect(html).toContain("Perpindahan terhadap waktu.");
    expect(html).toContain("katex");
  });

  test("prints calculated beam reactions, equations and closed disclosure content without scripts", () => {
    const html = renderDiktatStaticVisual(LEARNING_UI_STATICS);
    expect(html).toContain("data-learning-ui-block=\"beam-check\"");
    expect(html).toContain("data-learning-ui-block=\"beam-formula\"");
    expect(html).toContain("<svg");
    expect(html).toContain("<table");
    expect(html).toContain("katex");
    expect(html).not.toMatch(/<script|<iframe|(?:src|href)="https?:|NaN|Infinity/);
  });

  test("3D print retains the authored geometry and expands all learning steps", () => {
    const html = renderDiktatStaticVisual(LEARNING_UI_3D);
    expect(html).toContain("data-learning-ui-block=\"area-formula\"");
    expect(html).toContain("Tentukan jari-jari penampang");
    expect(html.match(/<polygon /g)!.length).toBeGreaterThan(50);
    expect(html).toContain("Taksiran volume");
    expect(html).not.toContain("<canvas");
    expect(html).not.toContain("NaN");
  });

  test("print keeps one matching heading and only unique fallback and pin prose", () => {
    const visual = learningUiVisualSpecSchema.parse({
      ...LEARNING_UI_3D, label: "Diagram vektor", description: "Arah panah menunjukkan komponen.",
      ui: { blocks: [{ type: "scene_3d", title: " Diagram  vektor ", spec: {
        points: [{ position: [1, 1, 0] }], defaultView: "2d", view2d: { title: "Diagram vektor" },
        summary: "Arah panah menunjukkan komponen.",
      } }] },
      staticFallback: { type: "text", summary: "Arah panah menunjukkan komponen.", content: "Komponen berubah saat arah berubah." },
    });
    const html = renderDiktatStaticVisual(visual, {}, text => parseCanonicalDiktatMarkdownToHtml(text, "Diktat"), {
      staticMarkdown: "## Diagram vektor\n\nKomponen berubah saat arah berubah. Panjang panah menunjukkan besar komponen.\n\n- Baca kedua sumbu.",
    });
    expect(html.match(/diagram vektor/gi)).toHaveLength(1);
    expect(html.match(/>Arah panah menunjukkan komponen\.<\/p>/g)).toHaveLength(1);
    expect(html.match(/Komponen berubah saat arah berubah\./g)).toHaveLength(1);
    expect(html).toContain("Panjang panah menunjukkan besar komponen.");
    expect(html).toContain("<li>Baca kedua sumbu.</li>");
    const withMath = renderDiktatStaticVisual({
      ...visual, staticFallback: { type: "text", summary: "Model", content: "Besarnya mengikuti $v_x$." },
    }, {}, text => parseCanonicalDiktatMarkdownToHtml(text, "Diktat"), {
      staticMarkdown: "Besarnya mengikuti $v_x$. Komponen vertikal mengikuti $v_y$.",
    });
    expect(withMath.match(/Besarnya mengikuti/g)).toHaveLength(1);
    expect(withMath).toContain("Komponen vertikal mengikuti");
  });

  test("keeps repeated answers in an authored Diktat passage and removes its duplicate pin", () => {
    const passage = "Apakah A benar? Ya. Apakah B benar? Ya.";
    const visual = {
      ...LEARNING_UI_3D,
      staticFallback: { type: "text" as const, summary: "Ya.", content: passage },
    };
    const html = renderDiktatStaticVisual(visual, {}, text => parseCanonicalDiktatMarkdownToHtml(text, "Diktat"), {
      staticMarkdown: `${passage}\n\nBandingkan alasannya.`,
    });
    expect(html.match(/Ya\./g)).toHaveLength(3);
    expect(html).toContain(`<p>${passage}</p>`);
    expect(html).toContain("Bandingkan alasannya.");
  });

  test("keeps repeated answers across Diktat fallback paragraphs", () => {
    const passage = "Apakah A benar? Ya.\n\nApakah B benar? Ya.";
    const visual = {
      ...LEARNING_UI_3D,
      staticFallback: { type: "text" as const, summary: "Ya.", content: passage },
    };
    const html = renderDiktatStaticVisual(visual, {}, text => parseCanonicalDiktatMarkdownToHtml(text, "Diktat"), {
      staticMarkdown: `${passage}\n\nBandingkan alasannya.`,
    });
    expect(html).toContain("<p>Apakah A benar? Ya.</p><p>Apakah B benar? Ya.</p>");
    expect(html.match(/Ya\./g)).toHaveLength(3);
    expect(html).toContain("Bandingkan alasannya.");
  });

  test("prints a structured summary with display math once when the pin repeats it", () => {
    const summary = "- **Data awal**\n\n$$x=1$$";
    const visual = learningUiVisualSpecSchema.parse({
      ...LEARNING_UI_3D,
      ui: { version: 1, blocks: [
        { type: "interactive_visual", kind: "chart", spec: { chartType: "line", data: [[0, 3], [2, 7]], summary } },
      ] },
    });
    const html = renderDiktatStaticVisual(visual, {}, text => parseCanonicalDiktatMarkdownToHtml(text, "Diktat", { preserveText: true }), {
      staticMarkdown: summary,
    });
    expect(html).toContain("<li><strong>Data awal</strong></li>");
    expect(html.match(/Data awal/g)).toHaveLength(1);
    expect(html.match(/<annotation encoding="application\/x-tex">x=1<\/annotation>/g)).toHaveLength(1);
    expect(html.endsWith("</figure>")).toBe(true);
  });

  test("prints formatted chart and flowchart summaries once across Diktat fields", () => {
    const chartSummary = "- **Data awal**\n- Titik acuan";
    const flowSummary = "- *Langkah awal*\n- Periksa hasil";
    const visual = learningUiVisualSpecSchema.parse({
      ...LEARNING_UI_3D,
      ui: { version: 1, blocks: [
        { type: "interactive_visual", kind: "chart", spec: { chartType: "line", data: [[0, 3], [2, 7]], summary: chartSummary } },
        { type: "interactive_visual", kind: "flowchart", spec: {
          nodes: [{ id: "a", label: "Awal" }, { id: "b", label: "Akhir" }], edges: [{ source: "a", target: "b" }],
          altText: "Urutan proses.", summary: flowSummary,
        } },
      ] },
      staticFallback: { type: "text", summary: chartSummary, content: "Bandingkan data dan urutan proses." },
    });
    const html = renderDiktatStaticVisual(visual, {}, text => parseCanonicalDiktatMarkdownToHtml(text, "Diktat"), {
      staticMarkdown: `${flowSummary}\n\nCatatan tambahan.`,
    });
    expect(html).toContain("<li><strong>Data awal</strong></li>");
    expect(html).toContain("<li><em>Langkah awal</em></li>");
    expect(html.match(/Data awal/g)).toHaveLength(1);
    expect(html.match(/Langkah awal/g)).toHaveLength(1);
    expect(html).toContain("Catatan tambahan.");
  });

  test("default-state changes invalidate exact Diktat snapshot pins", () => {
    const units = [{ id: "unit", ideaIds: ["idea"], parts: [{ id: "ref", kind: "visual_ref" as const, visualId: LEARNING_UI_STATICS.id, staticMarkdown: "Reaksi mengikuti keseimbangan gaya dan momen." }] }];
    const pinned = prepareAuthoredDiktatVisuals(units, [LEARNING_UI_STATICS]);
    const changed = structuredClone(LEARNING_UI_STATICS);
    const first = changed.ui.blocks[0];
    if (first.type !== "interactive_visual") throw new Error("Fixture changed");
    first.spec = { ...first.spec, beamLength: 8 };
    expect(buildDiktatVisualSnapshot(changed).stateHash).not.toBe(buildDiktatVisualSnapshot(LEARNING_UI_STATICS).stateHash);
    expect(() => prepareAuthoredDiktatVisuals(pinned, [changed])).toThrow("DIKTAT_VISUAL_SNAPSHOT_STALE");
  });

  test("canonical print uses the supplied Markdown renderer and rejects unknown visual kinds", () => {
    const html = renderLearningUiStatic({ version: 1, blocks: [{ type: "markdown", content: "**Periksa**" }] }, { renderCanvas: () => "unused", renderMarkdown: text => `<p data-markdown>${text}</p>` });
    expect(html).toContain("<p data-markdown>**Periksa**</p>");
    expect(() => renderLearningUiStatic({ version: 1, blocks: [{ type: "image", src: "x", alt: "x" }] }, { renderCanvas: () => "" })).toThrow("LEARNING_UI_PRINT_SPEC_INVALID");
  });

  test("print preserves graph data and disconnected flowchart nodes", () => {
    const html = renderLearningUiStatic({ version: 1, blocks: [
      { type: "interactive_visual", kind: "chart", spec: { chartType: "line", data: [[0, 3], [2, 7]], xLabel: "$t$", yLabel: "$x$", summary: "Dua titik acuan." } },
      { type: "interactive_visual", kind: "flowchart", spec: { nodes: [{ id: "a", label: "Awal" }, { id: "b", label: "Akhir" }, { id: "note", label: "Kasus terpisah" }], edges: [{ source: "a", target: "b", label: "Lanjut" }], altText: "Urutan dan kasus terpisah.", summary: "Satu hubungan antar tahap." } },
    ] }, { renderCanvas: () => "unused" });
    expect(html).toContain("Kasus terpisah");
    expect(html).toContain("Lanjut");
    expect(html).toContain('<annotation encoding="application/x-tex">7</annotation>');
  });

  test("print retains simulation initial conditions, attachments and process endpoints", () => {
    const html = renderLearningUiStatic({ version: 1, blocks: [
      { type: "interactive_visual", kind: "kinematics", spec: { bodies: [{ id: "box", shape: "box", width: 0.2, height: 0.4, mass: 3, vx: 2 }, { id: "circle", radius: 0.1, mass: 1, x: 2 }], joints: [{ type: "distance", bodyA: "box", bodyB: "circle", frequencyHz: 2, dampingRatio: 0.4 }] } },
      { type: "interactive_visual", kind: "vibration", spec: { model: "swinging_bar", length: 2, pivotPosition: 0.25, springs: [{ position: 1, k: 170, label: "Pegas ujung" }], dampers: [{ position: 0.5, c: 13, label: "Peredam tengah" }], forcingAmplitude: 8, forcingFrequency: 3 } },
      { type: "interactive_visual", kind: "vibration", spec: { model: "two_dof_mass", mass: 2, mass2: 3, stiffness: 200, stiffness2: 100, stiffness3: 300, damping2: 6, damping3: 2 } },
      { type: "interactive_visual", kind: "thermo", spec: { states: [{ id: "a", P: 100, V: 1 }, { id: "b", P: 100, V: 2 }], processes: [{ from: "a", to: "b", type: "isobaric", label: "Pemuaian", qDirection: "in" }] } },
    ] }, { renderCanvas: () => "unused" });
    expect(html).toContain("Pegas ujung");
    expect(html).toContain("Peredam tengah");
    expect(html).toContain("Posisi poros");
    expect(html).toContain("Pemuaian");
    expect(html).toContain('<annotation encoding="application/x-tex">c_3</annotation>');
    expect(html).toContain('<annotation encoding="application/x-tex">170</annotation>');
    expect(html).not.toMatch(/NaN|Infinity|undefined/);
  });

  test("the physics engine preserves authored mass for boxes and small circles", () => {
    const spec = kinematicsSimSpecSchema.parse({ bodies: [{ id: "box", shape: "box", mass: 3, width: 0.2, height: 0.4 }, { id: "circle", mass: 2, radius: 0.1 }] });
    const world = new planck.World();
    for (const bodySpec of spec.bodies) {
      const body = world.createDynamicBody();
      const shape = bodySpec.shape === "box" ? planck.Box(bodySpec.width! / 2, bodySpec.height! / 2) : planck.Circle(bodySpec.radius);
      body.createFixture(shape, { density: kinematicsBodyDensity(bodySpec) });
      expect(body.getMass()).toBeCloseTo(bodySpec.mass, 10);
    }
  });
});
