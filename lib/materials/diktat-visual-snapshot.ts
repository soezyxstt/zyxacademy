import { createHash } from "node:crypto";
import { visualSpecSchema, type VisualSpec } from "./visual-contract";
import { initialSceneState } from "./interactive-scene";
import { parseSafeLearningUiSpec } from "@/lib/assessment-ui-sdk/validated-spec";
import type { AssessmentUiBlock } from "@/lib/assessment-ui-sdk/schema";
import { CanvasSpecSchema, type CanvasSpec } from "@/lib/zyra/canvas/contracts";
import { canonicalContentPresentation } from "./content-translations";

export const DIKTAT_STATIC_VISUAL_RENDERER = "zyx-static-visual-v1";
const SCENE_PRINT_RENDERER = "zyx-learning-ui-static-v4";
const HISTORICAL_SCENE_RENDERERS = new Set(["zyx-learning-ui-static-v1", "zyx-learning-ui-static-v2", "zyx-learning-ui-static-v3"]);
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const hasStyledFunctionPlot = (canvas: CanvasSpec) => canvas.type === "function_plot"
  && canvas.series.some(series => series.lineStyle === "dashed" || series.lineStyle === "dotted");
function hasStyledFunctionPlotBlock(block: AssessmentUiBlock): boolean {
  if (block.type === "collapsible") return block.blocks.some(hasStyledFunctionPlotBlock);
  if (block.type === "steps") return block.steps.some(step => step.blocks.some(hasStyledFunctionPlotBlock));
  if (block.type === "graph" || (block.type === "interactive_visual" && block.kind === "canvas")) {
    return hasStyledFunctionPlot(CanvasSpecSchema.parse(block.spec));
  }
  return false;
}
function hasScene3d(block: AssessmentUiBlock): boolean {
  if (block.type === "scene_3d") return true;
  if (block.type === "collapsible") return block.blocks.some(hasScene3d);
  return block.type === "steps" && block.steps.some(step => step.blocks.some(hasScene3d));
}
export function buildDiktatVisualSnapshot(input: VisualSpec) {
  const visual = canonicalContentPresentation(visualSpecSchema.parse(input));
  if (visual.kind === "learning_ui") {
    const ui = parseSafeLearningUiSpec(visual.ui);
    if (!ui) throw new Error("LEARNING_UI_PRINT_SPEC_INVALID");
    const rendererVersion = ui.blocks.some(hasScene3d) ? SCENE_PRINT_RENDERER
      : ui.blocks.some(hasStyledFunctionPlotBlock) ? "zyx-learning-ui-static-v2" : "zyx-learning-ui-static-v1";
    return { rendererVersion, visualHash: digest(visual), stateHash: digest({ ui, playback: "initial", disclosures: "expanded" }) };
  }
  const state = visual.kind === "epsilon_delta_graph" ? { epsilon: visual.defaultEpsilon, probe: visual.limitPoint }
    : visual.kind === "learning_canvas" ? Object.fromEntries(visual.canvas.variables.map(variable => [variable.id, variable.defaultValue])) : visual.kind === "interactive_scene" ? initialSceneState(visual) : visual.kind === "interactive_document" ? { printSha256: visual.printSha256, defaultState: visual.staticFallback.content, printCaption: visual.printCaption } : {};
  // Only non-solid function plots changed output; retain valid pins for other visuals.
  const rendererVersion = visual.kind === "learning_canvas" && hasStyledFunctionPlot(visual.canvas) ? "zyx-static-visual-v2" : DIKTAT_STATIC_VISUAL_RENDERER;
  return { rendererVersion, visualHash: digest(visual), stateHash: digest(state) };
}

type VisualSnapshot = ReturnType<typeof buildDiktatVisualSnapshot>;

export function matchesDiktatVisualSnapshot(
  stored: VisualSnapshot, current: VisualSnapshot, allowHistoricalRenderer = false,
): boolean {
  return stored.visualHash === current.visualHash && stored.stateHash === current.stateHash &&
    (stored.rendererVersion === current.rendererVersion ||
      (allowHistoricalRenderer && current.rendererVersion === SCENE_PRINT_RENDERER && HISTORICAL_SCENE_RENDERERS.has(stored.rendererVersion)));
}
