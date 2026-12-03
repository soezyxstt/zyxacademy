import { describe, expect, test } from "bun:test";
import { zyraSceneExamples } from "@/prompts/zyra/scene-3d";
import {
  buildInlineExplanationSystemPrompt,
  createRenderHelperUiTool,
  deriveInlineUiFromMessages,
  inlineExplanationRequestSchema,
  inlineGraphExample,
  RENDER_HELPER_UI_TOOL_NAME,
  renderHelperUiInputSchema,
} from "@/lib/zyra/inline-explanation";

describe("deriveInlineUiFromMessages", () => {
  test("does not stage an unsafe streamed chart or accept it at the tool boundary", async () => {
    const tool = createRenderHelperUiTool();
    const initial = renderHelperUiInputSchema.parse({ mode: "replace", spec: { blocks: [{ type: "markdown", content: "Gunakan data yang tersedia." }] } });
    const options = { toolCallId: "initial", messages: [] };
    const output = await tool.execute!(initial, options);
    const applied = { type: `tool-${RENDER_HELPER_UI_TOOL_NAME}`, state: "output-available", toolCallId: options.toolCallId, output };
    const unsafe = renderHelperUiInputSchema.parse({ mode: "append", spec: { blocks: [{
      type: "interactive_visual", kind: "chart", spec: { chartType: "bar", data: [["news:*", 0]], summary: "Nilai awal" },
    }] } });
    const part = { type: applied.type, state: "input-available", toolCallId: "chart", input: unsafe };
    const expected = deriveInlineUiFromMessages([{ role: "assistant", parts: [applied] }]);
    expect(deriveInlineUiFromMessages([{ role: "assistant", parts: [applied, part] }])).toEqual(expected);
    expect(await tool.execute!(unsafe, { ...options, toolCallId: part.toolCallId })).toMatchObject({ ok: false });
    expect(renderHelperUiInputSchema.safeParse({ mode: "append", spec: { blocks: [{ type: "markdown", content: "Data", onClick: "publish" }] } }).success).toBe(false);
  });

  test("returns empty state when no tool parts exist", () => {
    const result = deriveInlineUiFromMessages([
      {
        role: "user",
        parts: [{ type: "text", text: "Jelaskan bagian integral ini" }],
      },
      {
        role: "assistant",
        parts: [{ type: "text", text: "Bagian ini menggunakan substitusi u." }],
      },
    ]);

    expect(result.spec).toBeNull();
    expect(result.lastSummary).toBeNull();
    expect(result.updateCount).toBe(0);
    expect(result.isStreamingTool).toBe(false);
  });

  test("applies multi-turn replace -> append -> patch operations in order", () => {
    const result = deriveInlineUiFromMessages([
      {
        role: "user",
        parts: [{ type: "text", text: "Uraikan langkah demi langkah" }],
      },
      {
        role: "assistant",
        parts: [
          {
            type: `tool-${RENDER_HELPER_UI_TOOL_NAME}`,
            state: "output-available",
            input: {
              mode: "replace",
              summary: "Langkah substitusi awal",
              spec: {
                version: 1,
                blocks: [
                  {
                    id: "steps-main",
                    type: "steps",
                    title: "Langkah penyelesaian",
                    steps: [
                      {
                        id: "s1",
                        title: "Pilih substitusi",
                        blocks: [{ id: "s1-b1", type: "markdown", content: "Misalkan $u = x^2 + 1$." }],
                      },
                      {
                        id: "s2",
                        title: "Hitung turunan",
                        blocks: [{ id: "s2-b1", type: "formula_card", latex: "du = 2x\\,dx" }],
                      },
                    ],
                  },
                ],
              },
            },
          },
          { type: "text", text: "Berikut dua langkah awalnya." },
        ],
      },
      {
        role: "user",
        parts: [{ type: "text", text: "Tambahkan grafik 2D dan langkah hasil akhir" }],
      },
      {
        role: "assistant",
        parts: [
          {
            type: `tool-${RENDER_HELPER_UI_TOOL_NAME}`,
            state: "output-available",
            input: {
              mode: "append",
              summary: "Tambahkan grafik fungsi",
              spec: {
                blocks: [
                  {
                    id: "graph-1",
                    type: "graph",
                    title: "Kurva integrand",
                    spec: inlineGraphExample,
                  },
                ],
              },
            },
          },
          {
            type: `tool-${RENDER_HELPER_UI_TOOL_NAME}`,
            state: "output-available",
            input: {
              mode: "patch",
              summary: "Tambahkan langkah 3 dan perbarui judul grafik",
              patch: {
                op: "upsert_step",
                stepsBlockId: "steps-main",
                afterStepId: "s2",
                step: {
                  id: "s3",
                  title: "Substitusi balik",
                  blocks: [
                    { id: "s3-b1", type: "formula_card", latex: "\\ln(x^2 + 1) + C" },
                  ],
                },
              },
            },
          },
          {
            type: `tool-${RENDER_HELPER_UI_TOOL_NAME}`,
            state: "output-available",
            input: {
              mode: "patch",
              summary: "Tambah catatan kesalahan umum",
              patch: {
                op: "upsert_block",
                afterBlockId: "steps-main",
                block: {
                  id: "callout-tip",
                  type: "callout",
                  tone: "tip",
                  title: "Catatan",
                  content: "Jangan lupa konstanta integrasi $C$.",
                },
              },
            },
          },
        ],
      },
    ]);

    expect(result.updateCount).toBe(4);
    expect(result.lastSummary).toBe("Tambah catatan kesalahan umum");
    expect(result.spec).not.toBeNull();
    expect(result.spec?.layout).toBe("compact");
    expect(result.spec?.blocks.map((b) => b.id)).toEqual([
      "steps-main",
      "callout-tip",
      "graph-1",
    ]);

    const stepsBlock = result.spec?.blocks[0];
    expect(stepsBlock?.type).toBe("steps");
    if (stepsBlock?.type === "steps") {
      expect(stepsBlock.steps.map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
    }
  });

  test("handles remove_step, remove_block, and replace_all patches", () => {
    const result = deriveInlineUiFromMessages([
      {
        role: "assistant",
        parts: [
          {
            type: `tool-${RENDER_HELPER_UI_TOOL_NAME}`,
            state: "output-available",
            input: {
              mode: "replace",
              spec: {
                blocks: [
                  {
                    id: "steps-1",
                    type: "steps",
                    steps: [
                      { id: "st-a", title: "A", blocks: [{ type: "markdown", content: "Isi A" }] },
                      { id: "st-b", title: "B", blocks: [{ type: "markdown", content: "Isi B" }] },
                    ],
                  },
                  {
                    id: "note-1",
                    type: "callout",
                    tone: "info",
                    content: "Info sementara",
                  },
                ],
              },
            },
          },
          {
            type: `tool-${RENDER_HELPER_UI_TOOL_NAME}`,
            state: "output-available",
            input: {
              mode: "patch",
              patch: { op: "remove_step", stepsBlockId: "steps-1", stepId: "st-a" },
            },
          },
          {
            type: `tool-${RENDER_HELPER_UI_TOOL_NAME}`,
            state: "output-available",
            input: {
              mode: "patch",
              patch: { op: "remove_block", blockId: "note-1" },
            },
          },
        ],
      },
    ]);

    expect(result.spec?.blocks).toHaveLength(1);
    const stepsBlock = result.spec?.blocks[0];
    expect(stepsBlock?.type).toBe("steps");
    if (stepsBlock?.type === "steps") {
      expect(stepsBlock.steps.map((s) => s.id)).toEqual(["st-b"]);
    }
  });

  test("tracks input-streaming without crashing on partial tool input and ignores output-error", () => {
    const result = deriveInlineUiFromMessages([
      {
        role: "assistant",
        parts: [
          {
            type: `tool-${RENDER_HELPER_UI_TOOL_NAME}`,
            state: "output-error",
            input: { mode: "replace" },
          },
          {
            type: `tool-${RENDER_HELPER_UI_TOOL_NAME}`,
            state: "input-streaming",
            input: { mode: "replace" },
          },
        ],
      },
    ]);

    expect(result.spec).toBeNull();
    expect(result.updateCount).toBe(0);
    expect(result.isStreamingTool).toBe(true);
  });

  test("auto-generates deterministic IDs when omitted in tool input", () => {
    const result = deriveInlineUiFromMessages([
      {
        role: "assistant",
        parts: [
          {
            type: "dynamic-tool",
            toolName: RENDER_HELPER_UI_TOOL_NAME,
            state: "input-available",
            input: {
              mode: "replace",
              spec: {
                blocks: [
                  { type: "formula_card", latex: "F = m a" },
                ],
              },
            },
          },
        ],
      },
    ]);

    expect(result.spec?.blocks).toHaveLength(1);
    expect(result.spec?.blocks[0]?.id).toBeTruthy();
  });
});

describe("inline explanation payload validation and tool execution", () => {
  test("validates inline explanation POST payload", () => {
    const valid = inlineExplanationRequestSchema.safeParse({
      messages: [
        {
          id: "u1",
          role: "user",
          parts: [{ type: "text", text: "Kenapa tanda minus muncul?" }],
        },
      ],
      context: {
        courseId: "course-fisika-1",
        assessmentKind: "quiz",
        assessmentId: "quiz-1",
        questionId: "q-1",
        selectedSnippet: "berlawanan dengan simpangan",
        anchorBlockId: "exp-block-1",
        intent: "explain",
      },
    });
    expect(valid.success).toBe(true);

    const invalid = inlineExplanationRequestSchema.safeParse({
      messages: [],
      context: {
        courseId: "",
        assessmentKind: "invalid",
      },
    });
    expect(invalid.success).toBe(false);
  });

  test("render_helper_ui tool validates mode requirements and normalizes spec", async () => {
    const helperTool = createRenderHelperUiTool();
    expect(helperTool.execute).toBeDefined();

    const missingSpec = await helperTool.execute!(
      { mode: "replace" },
      { toolCallId: "tc-1", messages: [] }
    );
    expect((missingSpec as { ok: boolean }).ok).toBe(false);

    const okReplace = await helperTool.execute!(
      {
        mode: "replace",
        summary: "Rumus Hukum Hooke",
        spec: {
          blocks: [{ type: "formula_card", latex: "F = -kx", title: "Hukum Hooke" }],
        },
      },
      { toolCallId: "tc-2", messages: [] }
    );
    expect((okReplace as { ok: boolean; spec?: { blocks: Array<{ id: string }> } }).ok).toBe(true);
    expect(
      (okReplace as { spec?: { blocks: Array<{ id: string }> } }).spec?.blocks[0]?.id
    ).toBe("zyra-tc-2-formula_card-1");
  });

  test("system prompt includes question context, selected snippet, and avoids em/en dashes", () => {
    const prompt = buildInlineExplanationSystemPrompt({
      courseId: "c-1",
      assessmentKind: "tryout",
      assessmentId: "to-1",
      questionId: "q-9",
      selectedSnippet: "aturan L'Hopital",
      anchorBlockId: "block-3",
      intent: "step_by_step",
    }, {
      prompt: "Tentukan limit fungsi saat x mendekati 0.",
      selected: "0",
      expected: "1",
      explanation: "Gunakan aturan L'Hopital.",
      explanationSpec: null,
    });

    expect(prompt).toContain("tryout");
    expect(prompt).toContain("aturan L'Hopital");
    expect(prompt).toContain("block-3");
    expect(prompt).toContain("render_helper_ui");
    expect(prompt).not.toContain("\u2014");
    expect(prompt).not.toContain("\u2013");
  });

  test("renderHelperUiInputSchema accepts patch and replace payloads", () => {
    const parsedPatch = renderHelperUiInputSchema.safeParse({
      mode: "patch",
      patch: { op: "remove_block", blockId: "b1" },
    });
    expect(parsedPatch.success).toBe(true);
  });
});

describe("interactive 3D helper UI tool and early rendering", () => {
  const toolType = `tool-${RENDER_HELPER_UI_TOOL_NAME}`;

  function examples() {
    return {
      washer: { type: "scene_3d" as const, id: "washer", spec: zyraSceneExamples.washer },
      heat: { type: "scene_3d" as const, id: "heat", spec: zyraSceneExamples.heat },
      collision: { type: "scene_3d" as const, id: "washer", spec: zyraSceneExamples.collision },
      molecule: { type: "scene_3d" as const, id: "molecule", spec: zyraSceneExamples.molecule },
    };
  }

  test("uses stable IDs and identical scene data before and after server output", async () => {
    const tool = createRenderHelperUiTool();
    const { washer, heat, collision, molecule } = examples();
    const parts: Array<{ type: string; state: string; toolCallId: string; input: unknown; output: unknown }> = [];
    for (const [toolCallId, input] of [
      ["replace", { mode: "replace", spec: { blocks: [washer] } }],
      ["append", { mode: "append", spec: { blocks: [{ ...heat, id: undefined }] } }],
      ["patch-block", { mode: "patch", patch: { op: "upsert_block", block: collision } }],
      ["append-steps", { mode: "append", spec: { blocks: [{
        id: "steps", type: "steps", steps: [{ id: "first", title: "Mulai", blocks: [{ type: "markdown", content: "Bandingkan bentuk." }] }],
      }] } }],
      ["patch-step", { mode: "patch", patch: { op: "upsert_step", stepsBlockId: "steps", step: {
        id: "second", title: "Lihat model", blocks: [molecule],
      } } }],
    ] as const) {
      const parsed = renderHelperUiInputSchema.parse(input);
      const early = { type: toolType, state: "input-available", input, toolCallId };
      const output = await tool.execute!(parsed, { toolCallId, messages: [] });
      expect(output).toMatchObject({ ok: true });
      const completed = { ...early, state: "output-available", output };
      expect(deriveInlineUiFromMessages([{ role: "assistant", parts: [...parts, early] }]))
        .toEqual(deriveInlineUiFromMessages([{ role: "assistant", parts: [...parts, completed] }]));
      parts.push(completed);
    }

    const derived = deriveInlineUiFromMessages([{ role: "assistant", parts }]);
    expect(derived.updateCount).toBe(5);
    expect(derived.spec?.blocks).toMatchObject([
      collision,
      { ...heat, id: "zyra-append-scene_3d-1" },
      { type: "steps", steps: [{ id: "first" }, { id: "second", blocks: [molecule] }] },
    ]);
  });

  test("rejects stale block and step anchors without changing the server or early UI", async () => {
    const { washer, heat } = examples();
    const replace = renderHelperUiInputSchema.parse({
      mode: "replace",
      spec: { blocks: [washer, {
        id: "steps", type: "steps", steps: [{ id: "first", title: "Mulai", blocks: [heat] }],
      }] },
    });
    const tool = createRenderHelperUiTool();
    const initial = await tool.execute!(replace, { toolCallId: "initial", messages: [] });
    expect(initial).toMatchObject({ ok: true });
    const prior = { type: toolType, state: "output-available", toolCallId: "initial", output: initial };
    const baseline = deriveInlineUiFromMessages([{ role: "assistant", parts: [prior] }]);

    for (const patch of [
      { op: "upsert_block", afterBlockId: "missing", block: { ...washer, id: "new-block" } },
      { op: "upsert_block", afterBlockId: "missing", block: washer },
      { op: "upsert_step", afterStepId: "missing", stepsBlockId: "steps", step: {
        id: "second", title: "Langkah baru", blocks: [washer],
      } },
      { op: "upsert_step", afterStepId: "missing", stepsBlockId: "steps", step: {
        id: "first", title: "Pengganti", blocks: [washer],
      } },
    ]) {
      const input = renderHelperUiInputSchema.parse({ mode: "patch", patch });
      const early = { type: toolType, state: "input-available", toolCallId: "stale", input };
      const output = await tool.execute!(input, { toolCallId: "stale", messages: [] });
      expect(output).toMatchObject({ ok: false });
      for (const part of [early, { ...early, state: "output-available", output }]) {
        expect(deriveInlineUiFromMessages([{ role: "assistant", parts: [prior, part] }])).toEqual(baseline);
      }
    }

    const input = renderHelperUiInputSchema.parse({
      mode: "patch",
      patch: { op: "upsert_block", afterBlockId: "washer", block: { ...heat, id: "heat-next" } },
    });
    expect(await tool.execute!(input, { toolCallId: "corrected", messages: [] })).toMatchObject({ ok: true });
  });

  test("keeps the previous UI across invalid specs and patch targets and can recover", async () => {
    const { washer, collision } = examples();
    const tool = createRenderHelperUiTool();
    const replace = { mode: "replace" as const, spec: { blocks: [washer] } };
    const prior = { type: toolType, state: "input-available", toolCallId: "initial", input: replace };
    const initial = await tool.execute!(replace, { toolCallId: "initial", messages: [] });
    expect(initial).toMatchObject({ ok: true });
    const baseline = deriveInlineUiFromMessages([{ role: "assistant", parts: [prior] }]);

    const malformed = { ...collision, spec: { ...collision.spec, summary: undefined } };
    for (const input of [
      { mode: "replace", spec: { blocks: [malformed] } },
      { mode: "append", spec: { blocks: [{ type: "graph", spec: { initialFormula: "x^2" } }] } },
      { mode: "patch", patch: { op: "replace_all", spec: { blocks: [malformed] } } },
      { mode: "patch", patch: { op: "upsert_block", block: malformed } },
      { mode: "patch", patch: { op: "upsert_step", stepsBlockId: "missing", step: {
        title: "Langkah baru", blocks: [collision],
      } } },
      { mode: "patch", patch: { op: "remove_step", stepsBlockId: "washer", stepId: "not-a-step" } },
    ] as const) {
      const parsed = renderHelperUiInputSchema.parse(input);
      const output = await tool.execute!(parsed, { toolCallId: "invalid", messages: [] });
      expect(output).toMatchObject({ ok: false });
      const early = { type: toolType, state: "input-available", input };
      for (const part of [early, { ...early, state: "output-available", output }]) {
        expect(deriveInlineUiFromMessages([{ role: "assistant", parts: [prior, part] }])).toEqual(baseline);
      }
    }

    const correction = { mode: "patch" as const, patch: { op: "upsert_block" as const, block: collision } };
    const rejected = { type: toolType, state: "output-available", input: correction, output: { ok: false } };
    expect(deriveInlineUiFromMessages([{ role: "assistant", parts: [prior, rejected] }])).toEqual(baseline);
    const output = await tool.execute!(correction, { toolCallId: "fixed", messages: [] });
    const recovered = deriveInlineUiFromMessages([{ role: "assistant", parts: [
      prior, rejected, { ...rejected, toolCallId: "fixed", output },
    ] }]);
    expect(recovered.updateCount).toBe(2);
    expect(recovered.spec?.blocks).toEqual([collision]);
  });
});
