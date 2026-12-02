import { describe, expect, it } from "bun:test";
import { parseSafeLearningUiSpec } from "@/lib/assessment-ui-sdk/validated-spec";
import { deserializeTutorMessageSources, serializeTutorMessageSources } from "@/lib/zyra/canvas/chat";
import { buildPedagogyContext } from "@/lib/zyra/pedagogy/context";
import { composeSafeTeachingResponse, teachingResponseToTutorAnswer } from "@/lib/zyra/pedagogy/composer";
import { buildPedagogyPromptInput } from "@/lib/zyra/pedagogy/prompt-input";
import { selectTeachingPlan } from "@/lib/zyra/pedagogy/state-machine";
import { validateTeachingResponse } from "@/lib/zyra/pedagogy/validators";
import { consumeZyraStream } from "@/lib/zyra/stream-consumer";
import { ZYRA_PEDAGOGY_V3_CONTRACT } from "@/prompts/zyra/pedagogy-v3";
import { zyraSceneExamples } from "@/prompts/zyra/scene-3d";

const evidence = {
  id: "intro-stem",
  version: 2,
  kind: "article",
  title: "Pengantar STEM",
  content: "Bandingkan perubahan bentuk dan gerak sistem saat parameternya berubah.",
  href: "/courses/stem/material",
};

function context(protectedAttempt = false) {
  return buildPedagogyContext({
    courseId: "stem",
    question: "Buat visualisasi 3D",
    action: "follow_up",
    activityKind: protectedAttempt ? "quiz" : "study",
    attemptState: protectedAttempt ? "in_progress" : "none",
    answerReleaseState: protectedAttempt ? "hidden" : "released",
    matchState: "none",
    allowDirectAnswerReveal: !protectedAttempt,
    assessmentReasonCode: protectedAttempt ? "ACTIVE_ASSESSMENT_SOCRATIC_ONLY" : "STUDY_PRACTICE_ALLOWED",
    evidenceSufficiency: "sufficient",
    responseModifiers: ["graph"],
  });
}

describe("Zyra interactive 3D through the chat response contract", () => {
  for (const [id, spec] of Object.entries(zyraSceneExamples)) {
    it(`validates, streams and reloads the complete ${id} scene`, async () => {
      const ctx = context();
      const plan = selectTeachingPlan(ctx);
      const input = buildPedagogyPromptInput(ctx, plan, ctx.explicitTopic, [evidence]);
      expect(input.outputRules.join(" ")).toContain("For a spatial relationship, use an interactive scene_3d block");
      const block = { id, type: "scene_3d", spec };
      expect(ZYRA_PEDAGOGY_V3_CONTRACT.systemInstruction).toContain(JSON.stringify({ type: "scene_3d", id, spec }));
      const uiSpec = { version: 1, layout: "compact", blocks: [block] };
      const candidate = { ...composeSafeTeachingResponse(ctx, plan, [evidence], "TEST"), uiSpec };
      const result = validateTeachingResponse(candidate, ctx, plan, new Map([[evidence.id, evidence.version]]));
      expect(result.violations).toEqual([]);
      const answer = teachingResponseToTutorAnswer(result.response!, [evidence]);
      expect(answer.uiSpec).toEqual(uiSpec);

      const invalid = { ...uiSpec, blocks: [{ ...block, spec: { ...spec, summary: undefined } }] };
      const wire = [
        { type: "data-ui", uiSpec: invalid },
        { type: "data-ui", uiSpec: answer.uiSpec },
      ].map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + "data: [DONE]\n\n";
      const bytes = new TextEncoder().encode(wire);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const split = Math.floor(bytes.length * 0.75);
          controller.enqueue(bytes.slice(0, split));
          controller.enqueue(bytes.slice(split));
          controller.close();
        },
      });
      expect(await Array.fromAsync(consumeZyraStream(body))).toEqual([
        { type: "data-ui", uiSpec }, { type: "done" },
      ]);
      const history = serializeTutorMessageSources([], undefined, answer.uiSpec);
      expect(deserializeTutorMessageSources(JSON.parse(JSON.stringify(history))).uiSpec).toEqual(uiSpec);
    });
  }

  it("rejects even a valid scene inside a collapsed step in active or unreleased reviews", () => {
    for (const ctx of [context(true), { ...context(true), assessmentReasonCode: "COMPLETED_ATTEMPT_HIDDEN" }]) {
      const plan = selectTeachingPlan(ctx);
      const response = composeSafeTeachingResponse(ctx, plan, [evidence], "TEST");
      const uiSpec = { version: 1, blocks: [{
        type: "collapsible", title: "Petunjuk", blocks: [{
          type: "steps", steps: [{
            title: "Ubah parameter",
            blocks: [{ type: "scene_3d", spec: zyraSceneExamples.heat }],
          }],
        }],
      }] };
      expect(parseSafeLearningUiSpec(uiSpec)).not.toBeNull();
      const result = validateTeachingResponse({ ...response, uiSpec }, ctx, plan, new Map([[evidence.id, evidence.version]]));
      expect(result.violations).toContainEqual(expect.objectContaining({ code: "PROTECTED_ASSESSMENT_VISUAL", path: "uiSpec" }));
    }
  });
});
