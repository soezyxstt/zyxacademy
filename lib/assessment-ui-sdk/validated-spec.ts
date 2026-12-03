import { z } from "zod";
import { scene3dSpecSchema } from "./scene-3d-schema";
export { diskTeachingOptionsSchema, scene3dSpecSchema, type Scene3dSpec } from "./scene-3d-schema";
import { CanvasSpecSchema } from "@/lib/zyra/canvas/contracts";
import { validateCanvasSpec } from "@/lib/zyra/canvas/validator";
import { inspectPayloadSecurity } from "@/lib/materials/visual-payload-security";
import { barAttachmentDamperSchema, barAttachmentSpringSchema, kinematicsBodySchema, kinematicsJointSchema, kinematicsSimSpecSchema, staticsLoadSchema, staticsSupportSchema, staticsSimSpecSchema, thermoProcessSchema, thermoStatePointSchema, thermoSimSpecSchema, vibrationSimSpecSchema } from "./engineering-sim-schema";
import { parseAssessmentUiSpec, type AssessmentUiBlock, type AssessmentUiSpec, type AssessmentUiBlockInput } from "./schema";

const label = z.string().trim().min(1).max(400);
const coordinate = z.number().finite().min(-1e6).max(1e6);
export const chartSpecSchema = z.object({
  chartType: z.enum(["bar", "line", "area", "scatter", "pie"]),
  xLabel: label.optional(), yLabel: label.optional(),
  data: z.array(z.tuple([z.union([label, coordinate]), coordinate])).min(1).max(100),
  summary: label,
}).strict();
const flowchartSpecSchema = z.object({
  nodes: z.array(z.object({ id: z.string().min(1).max(80), label, kind: z.enum(["start", "end", "process", "decision", "input_output", "connector", "predefined_process"]).optional() }).strict()).min(1).max(32),
  edges: z.array(z.object({ source: z.string().min(1).max(80), target: z.string().min(1).max(80), label: label.optional() }).strict()).min(1).max(64),
  direction: z.enum(["DOWN", "RIGHT"]).optional(), altText: label, summary: label,
}).strict().superRefine((value, ctx) => {
  const ids = new Set(value.nodes.map((node) => node.id));
  if (ids.size !== value.nodes.length || value.edges.some((edge) => !ids.has(edge.source) || !ids.has(edge.target))) ctx.addIssue({ code: "custom", message: "Diagram node IDs and edge references must match" });
});
const canvasSchema = CanvasSpecSchema.superRefine((value, ctx) => {
  const validation = validateCanvasSpec(value);
  if (!validation.isValid) ctx.addIssue({ code: "custom", message: validation.reasonCodes.join(", ") });
});
function boundedSimulationNumbers(value: unknown, ctx: z.RefinementCtx) {
  const stack = [value];
  while (stack.length) {
    const item = stack.pop();
    if (typeof item === "number" && (!Number.isFinite(item) || Math.abs(item) > 1e6)) {
      ctx.addIssue({ code: "custom", message: "Simulation numbers must be finite and no larger than 1000000 in magnitude" });
      return;
    }
    if (item && typeof item === "object") stack.push(...Object.values(item));
  }
}
const vibrationSchema = vibrationSimSpecSchema.extend({
  springs: z.array(barAttachmentSpringSchema.strict()).max(8).optional(),
  dampers: z.array(barAttachmentDamperSchema.strict()).max(8).optional(),
}).strict().superRefine((value, ctx) => {
  boundedSimulationNumbers(value, ctx);
  const mass = Math.min(value.mass, value.mass2 ?? value.mass);
  const stiffness = value.stiffness + (value.stiffness2 ?? 0) + (value.stiffness3 ?? 0) + (value.springs ?? []).reduce((sum, spring) => sum + spring.k, 0);
  const damping = value.damping + (value.damping2 ?? 0) + (value.damping3 ?? 0) + (value.dampers ?? []).reduce((sum, damper) => sum + damper.c, 0);
  if (mass < 0.05 || value.length < 0.2 || value.duration < 1 || Math.sqrt(12 * stiffness / mass) * value.duration > 5000 || 12 * damping / mass * value.duration > 10000 || value.forcingFrequency * value.duration > 5000) ctx.addIssue({ code: "custom", message: "Simulation parameters must fit the supported mass, length, duration, and temporal resolution" });
  if ((value.model === "sdof_mass" && value.stiffness < 1e-4) || (value.model === "two_dof_mass" && (value.stiffness2 ?? value.stiffness) < 0.01)) ctx.addIssue({ code: "custom", message: "Stiffness must fit the selected vibration model" });
  if (value.model === "swinging_bar" && [value.pivotPosition, ...(value.springs ?? []).map((spring) => spring.position), ...(value.dampers ?? []).map((damper) => damper.position)].some((position) => position > 1 && position > value.length)) ctx.addIssue({ code: "custom", message: "Attachments and pivot must lie on the bar" });
});
const kinematicsSchema = kinematicsSimSpecSchema.extend({
  bodies: z.array(kinematicsBodySchema.strict()).min(1).max(12),
  joints: z.array(kinematicsJointSchema.strict()).max(12).optional(),
}).strict().superRefine((value, ctx) => {
  boundedSimulationNumbers(value, ctx);
  if (value.bodies.some((body) => body.radius < 1e-4 || (body.width !== undefined && body.width < 1e-4) || (body.height !== undefined && body.height < 1e-4) || (body.mass > 0 && body.mass < 1e-4))) ctx.addIssue({ code: "custom", message: "Body dimensions and positive masses must be at least 0.0001" });
  const ids = new Set(value.bodies.map((body) => body.id));
  if (ids.size !== value.bodies.length || value.joints?.some((joint) => !ids.has(joint.bodyA) || !ids.has(joint.bodyB) || joint.bodyA === joint.bodyB)) ctx.addIssue({ code: "custom", message: "Joint endpoints must reference distinct bodies" });
});
const staticsSchema = staticsSimSpecSchema.extend({
  supports: z.array(staticsSupportSchema.strict()).min(1).max(2),
  loads: z.array(staticsLoadSchema.strict()).min(1).max(10),
}).strict().superRefine((value, ctx) => {
  boundedSimulationNumbers(value, ctx);
  const stable = value.supports.length === 1
    ? value.supports[0].type === "fixed"
    : value.supports.some((support) => support.type === "pin") && value.supports.some((support) => support.type === "roller") && Math.abs(value.supports[0].x - value.supports[1].x) >= 1e-4;
  if (!stable || value.beamLength < 0.5) ctx.addIssue({ code: "custom", message: "Use a supported statically determinate beam of length at least 0.5" });
  if (value.supports.some((support) => support.x > value.beamLength) || value.loads.some((load) => load.x > value.beamLength || (load.type === "distributed" && (load.xEnd === undefined || load.xEnd <= load.x || load.xEnd > value.beamLength)))) ctx.addIssue({ code: "custom", message: "Supports and loads must lie on the beam" });
});
const thermoSchema = thermoSimSpecSchema.extend({
  states: z.array(thermoStatePointSchema.strict()).min(2).max(8),
  processes: z.array(thermoProcessSchema.strict()).min(1).max(8),
}).strict().superRefine((value, ctx) => {
  boundedSimulationNumbers(value, ctx);
  const ids = new Set(value.states.map((state) => state.id));
  if (value.diagram !== "pv") ctx.addIssue({ code: "custom", message: "Only pressure-volume diagrams are supported" });
  if (value.states.some((state) => state.P < 1e-4 || state.V < 1e-4)) ctx.addIssue({ code: "custom", message: "State pressure and volume must fit the supported numeric resolution" });
  const states = new Map(value.states.map((state) => [state.id, state]));
  const close = (a: number, b: number) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 1e-5 * Math.max(Math.abs(a), Math.abs(b), 1e-12);
  for (const process of value.processes) {
    const from = states.get(process.from), to = states.get(process.to);
    if (!from || !to) continue;
    const valid = process.type === "isobaric" ? close(from.P, to.P)
      : process.type === "isochoric" ? close(from.V, to.V)
      : process.type === "isothermal" ? close(from.P * from.V, to.P * to.V) && (from.T === undefined || to.T === undefined || close(from.T, to.T))
      : close(from.P * from.V ** process.gamma, to.P * to.V ** process.gamma);
    if (!valid) ctx.addIssue({ code: "custom", message: "Thermodynamic state endpoints must agree with the process model" });
  }
  if (ids.size !== value.states.length || value.processes.some((process) => !ids.has(process.from) || !ids.has(process.to) || process.from === process.to)) ctx.addIssue({ code: "custom", message: "Processes must connect distinct known states" });
});
const blockBase = { id: z.string().trim().min(1).max(120).optional() };
const visualBase = { ...blockBase, title: label.optional(), caption: z.string().trim().min(1).max(1200).optional() };
const prose = z.string().max(12000);
const visualVariants = [
  z.object({ ...visualBase, type: z.literal("interactive_visual"), kind: z.literal("canvas"), spec: canvasSchema }).strict(),
  z.object({ ...visualBase, type: z.literal("interactive_visual"), kind: z.literal("chart"), spec: chartSpecSchema }).strict(),
  z.object({ ...visualBase, type: z.literal("interactive_visual"), kind: z.literal("flowchart"), spec: flowchartSpecSchema }).strict(),
  z.object({ ...visualBase, type: z.literal("interactive_visual"), kind: z.literal("vibration"), spec: vibrationSchema }).strict(),
  z.object({ ...visualBase, type: z.literal("interactive_visual"), kind: z.literal("kinematics"), spec: kinematicsSchema }).strict(),
  z.object({ ...visualBase, type: z.literal("interactive_visual"), kind: z.literal("statics"), spec: staticsSchema }).strict(),
  z.object({ ...visualBase, type: z.literal("interactive_visual"), kind: z.literal("thermo"), spec: thermoSchema }).strict(),
] as const;
const safeBlock: z.ZodType<AssessmentUiBlockInput> = z.lazy(() => z.discriminatedUnion("type", [
  z.object({ ...blockBase, type: z.literal("markdown"), content: prose }).strict(),
  z.object({ ...blockBase, type: z.literal("formula_card"), title: label.optional(), latex: z.string().trim().min(1).max(2000), note: prose.trim().min(1).optional() }).strict(),
  z.object({ ...blockBase, type: z.literal("callout"), title: label.optional(), tone: z.enum(["info", "tip", "warning", "formula", "mistake"]), content: prose }).strict(),
  z.object({ ...blockBase, type: z.literal("collapsible"), title: label, defaultOpen: z.boolean().optional(), variant: z.enum(["hint", "derivation", "detail", "note"]).optional(), blocks: z.array(safeBlock).min(1).max(32) }).strict(),
  z.object({ ...blockBase, type: z.literal("steps"), title: label.optional(), collapsible: z.boolean().optional(), steps: z.array(z.object({ ...blockBase, title: label, summary: label.optional(), blocks: z.array(safeBlock).min(1).max(16) }).strict()).min(1).max(16) }).strict(),
  z.object({ ...visualBase, type: z.literal("graph"), spec: canvasSchema }).strict(),
  z.object({ ...visualBase, type: z.literal("scene_3d"), spec: scene3dSpecSchema }).strict(),
  z.discriminatedUnion("kind", visualVariants),
]));

/** The authoring and AI surfaces share a data-only subset of the assessment renderer. */
export const safeLearningUiSpecSchema = z.object({
  version: z.literal(1).default(1), layout: z.enum(["standard", "compact"]).optional(), blocks: z.array(safeBlock).min(1).max(32),
}).strict().superRefine((value, ctx) => {
  const security = inspectPayloadSecurity(value);
  if (!security.safe) ctx.addIssue({ code: "custom", message: "UI must not contain executable markup or actions" });
  const textStack: unknown[] = [value];
  while (textStack.length) {
    const item = textStack.pop();
    if (typeof item === "string" && (/!\[[^\]]*\]\s*\(/.test(item) || /(?:^|\n)\s*:::\w+/.test(item) || /```\s*(?:zyx-visual|mermaid|desmos|graph|chart|flowchart|canvas)\b/i.test(item) || /<!--\s*__ZYX_/i.test(item))) {
      ctx.addIssue({ code: "custom", message: "Use typed UI blocks instead of embedded media, article payloads, or visual directives" });
      break;
    }
    if (item && typeof item === "object") textStack.push(...Object.values(item));
  }
  let count = 0;
  const ids = new Set<string>();
  const walk = (blocks: AssessmentUiBlockInput[], depth: number) => {
    if (depth > 5) { ctx.addIssue({ code: "custom", message: "UI nesting exceeds five levels" }); return; }
    for (const block of blocks) {
      count++;
      if (block.id) { if (ids.has(block.id)) ctx.addIssue({ code: "custom", message: "UI IDs must be unique" }); ids.add(block.id); }
      if (block.type === "collapsible") walk(block.blocks, depth + 1);
      if (block.type === "steps") for (const step of block.steps) {
        count++;
        if (step.id) { if (ids.has(step.id)) ctx.addIssue({ code: "custom", message: "UI IDs must be unique" }); ids.add(step.id); }
        walk(step.blocks, depth + 1);
      }
    }
  };
  walk(value.blocks, 0);
  if (count > 96 || JSON.stringify(value).length > 65536) ctx.addIssue({ code: "custom", message: "UI exceeds the bounded response size" });
});

export function parseSafeLearningUiSpec(input: unknown): AssessmentUiSpec | null {
  if (!input || typeof input !== "object") return null;
  try {
    if (JSON.stringify(input).length > 65536) return null;
    // Guard deep untrusted trees before invoking the recursive schema.
    const stack: Array<{ value: unknown; depth: number }> = [{ value: input, depth: 0 }];
    let count = 0;
    while (stack.length) {
      const { value, depth } = stack.pop()!;
      if (++count > 10000 || depth > 30) return null;
      if (value && typeof value === "object") for (const child of Object.values(value)) stack.push({ value: child, depth: depth + 1 });
    }
    const parsed = safeLearningUiSpecSchema.safeParse(input);
    return parsed.success ? parseAssessmentUiSpec(parsed.data) : null;
  } catch { return null; }
}

/** Every visible string, including hidden steps and visual labels, participates in safety checks. */
export function learningUiVisibleText(spec: AssessmentUiSpec): string {
  const strings: string[] = [];
  const walk = (value: unknown, key?: string) => {
    if (typeof value === "number" && Number.isFinite(value)) strings.push(String(value));
    else if (typeof value === "string" && !["id", "type", "kind", "version", "color", "source", "target", "variableId", "seriesId"].includes(key ?? "")) strings.push(value);
    else if (Array.isArray(value)) value.forEach((child) => walk(child, key));
    else if (value && typeof value === "object") Object.entries(value).forEach(([name, child]) => walk(child, name));
  };
  walk(spec.blocks);
  return strings.join("\n");
}

export function mapLearningUiText(spec: AssessmentUiSpec, map: (text: string) => string): AssessmentUiSpec {
  const visibleKeys = new Set(["label", "summary", "altText", "title", "purpose", "caption", "content", "text", "note", "xLabel", "yLabel", "unit", "unitP", "unitV", "unitForce", "unitLength", "rows", "data"]);
  const mapVisual = (value: unknown, key = ""): unknown => {
    if (typeof value === "string") return visibleKeys.has(key) ? map(value) : value;
    if (Array.isArray(value)) return value.map((child) => mapVisual(child, key));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([name, child]) => [name, mapVisual(child, name)]));
    return value;
  };
  const walk = (block: AssessmentUiBlock): AssessmentUiBlock => {
    const title = "title" in block && block.title ? { title: map(block.title) } : {};
    if (block.type === "markdown" || block.type === "callout") return { ...block, ...title, content: map(block.content) };
    if (block.type === "formula_card") return { ...block, ...title, ...(block.note ? { note: map(block.note) } : {}) };
    if (block.type === "collapsible") return { ...block, title: map(block.title), blocks: block.blocks.map(walk) };
    if (block.type === "steps") return { ...block, ...title, steps: block.steps.map((step) => ({ ...step, title: map(step.title), ...(step.summary ? { summary: map(step.summary) } : {}), blocks: step.blocks.map(walk) })) };
    if (block.type === "graph" || block.type === "scene_3d" || block.type === "interactive_visual") return { ...block, ...title, ...(block.caption ? { caption: map(block.caption) } : {}), spec: mapVisual(block.spec) as Record<string, unknown> };
    return { ...block, ...title, ...("caption" in block && block.caption ? { caption: map(block.caption) } : {}) };
  };
  return { ...spec, blocks: spec.blocks.map(walk) };
}
