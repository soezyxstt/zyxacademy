import { z } from "zod";
import { CanvasSpecSchema, type CanvasSpec } from "./contracts";
import { parseSafeLearningUiSpec } from "@/lib/assessment-ui-sdk/validated-spec";
import type { AssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";

const TutorMessageSourceSchema = z.object({
  type: z.string().min(1).max(80), id: z.string().min(1).max(240),
  label: z.string().min(1).max(400), href: z.string().min(1).max(800),
}).strict();
const sourcesSchema = z.array(TutorMessageSourceSchema).max(64);
const envelopeSchema = z.object({
  version: z.enum(["zyra-chat-sources-v2", "zyra-chat-sources-v3"]),
  sources: sourcesSchema,
  canvasSpec: z.unknown().optional(), uiSpec: z.unknown().optional(),
}).strict();
export type TutorMessageSource = z.infer<typeof TutorMessageSourceSchema>;
export interface DecodedTutorMessageSources {
  sources: TutorMessageSource[];
  canvasSpec?: CanvasSpec;
  uiSpec?: AssessmentUiSpec;
}

/** Old arrays and v2 canvas envelopes remain readable without a database migration. */
export function serializeTutorMessageSources(sources: unknown, canvasSpec?: unknown, uiSpec?: unknown): unknown {
  const canvas = CanvasSpecSchema.safeParse(canvasSpec);
  const ui = parseSafeLearningUiSpec(uiSpec);
  if (!canvas.success && !ui) return sources ?? null;
  const parsedSources = sourcesSchema.safeParse(sources ?? []);
  return {
    version: ui ? "zyra-chat-sources-v3" : "zyra-chat-sources-v2",
    sources: parsedSources.success ? parsedSources.data : [],
    ...(canvas.success ? { canvasSpec: canvas.data } : {}),
    ...(ui ? { uiSpec: ui } : {}),
  };
}

export function deserializeTutorMessageSources(value: unknown): DecodedTutorMessageSources {
  if (Array.isArray(value)) {
    const parsed = sourcesSchema.safeParse(value);
    return { sources: parsed.success ? parsed.data : [] };
  }
  const parsed = envelopeSchema.safeParse(value);
  if (!parsed.success) return { sources: [] };
  const canvas = CanvasSpecSchema.safeParse(parsed.data.canvasSpec);
  const ui = parseSafeLearningUiSpec(parsed.data.uiSpec);
  return { sources: parsed.data.sources, ...(canvas.success ? { canvasSpec: canvas.data } : {}), ...(ui ? { uiSpec: ui } : {}) };
}
