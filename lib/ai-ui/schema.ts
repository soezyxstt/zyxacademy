import { z } from "zod";
import { parseSafeLearningUiSpec } from "@/lib/assessment-ui-sdk/validated-spec";

/** Keep the provider-facing catalog small; the complete shared validator remains authoritative. */
export const aiResponseUiInputSchema = z.object({
  version: z.literal(1),
  layout: z.enum(["standard", "compact"]).optional(),
  blocks: z.array(z.record(z.string(), z.unknown())).min(1).max(32)
    .describe("Shared typed blocks: markdown, steps, collapsible, formula_card, callout, graph, scene_3d, interactive_visual. Follow the system UI format; no arbitrary actions or executable content."),
}).strict().superRefine((value, ctx) => {
  if (!parseSafeLearningUiSpec(value)) ctx.addIssue({ code: "custom", message: "The UI does not match the shared bounded presentation contract." });
});
