import { z } from "zod";
import { DISK_SAMPLE_RULES } from "./revolution-disk-teaching";
import { CanvasSpecSchema } from "@/lib/zyra/canvas/contracts";
import { compileSafeExpression } from "@/lib/zyra/canvas/expression";
import { validateCanvasSpec } from "@/lib/zyra/canvas/validator";
import { inspectPayloadSecurity } from "@/lib/materials/visual-payload-security";
import { barAttachmentDamperSchema, barAttachmentSpringSchema, kinematicsBodySchema, kinematicsJointSchema, kinematicsSimSpecSchema, staticsLoadSchema, staticsSupportSchema, staticsSimSpecSchema, thermoProcessSchema, thermoStatePointSchema, thermoSimSpecSchema, vibrationSimSpecSchema } from "./engineering-sim-schema";
import { parseAssessmentUiSpec, type AssessmentUiBlock, type AssessmentUiSpec, type AssessmentUiBlockInput } from "./schema";

const label = z.string().trim().min(1).max(400);
const coordinate = z.number().finite().min(-1e6).max(1e6);
const vec3 = z.tuple([coordinate, coordinate, coordinate]);
const range = z.tuple([coordinate, coordinate]).refine(([a, b]) => a < b, "Range must increase");
const color = z.enum(["primary", "secondary", "success", "warning", "error", "muted"]).optional();
const annotation = { label: label.optional(), color };
const expression = (variables: string[]) => z.string().min(1).max(180).refine((value) => {
  try { compileSafeExpression(value, { variables }); return true; } catch { return false; }
}, "Use safe arithmetic and declared variables only");
export const diskTeachingOptionsSchema = z.object({
  sampleRule: z.enum(DISK_SAMPLE_RULES),
  activeSlice: z.number().int().min(1).max(24),
}).strict();

const revolution = z.object({
  fn: expression(["x", "y", "t"]), innerFn: expression(["x", "y", "t"]).optional(),
  range, axis: z.enum(["x", "y"]), method: z.enum(["disk", "washer", "shell"]),
  slices: z.number().int().min(3).max(24).optional(),
  diskTeaching: diskTeachingOptionsSchema.optional(), ...annotation,
}).strict().superRefine((value, ctx) => {
  if (value.diskTeaching && (value.method !== "disk" || value.axis !== "x" || value.innerFn || value.diskTeaching.activeSlice > (value.slices ?? 8))) {
    ctx.addIssue({ code: "custom", path: ["diskTeaching"], message: "Disk teaching requires one hollow-free disk about x and an active slice inside the initial partition" });
  }
  try {
    const outer = compileSafeExpression(value.fn, { variables: ["x", "y", "t"] });
    const inner = value.innerFn ? compileSafeExpression(value.innerFn, { variables: ["x", "y", "t"] }) : null;
    // Match the profile and all supported slider partitions, including slice midpoints.
    for (const partitions of [40, ...Array.from({ length: 22 }, (_, index) => index + 3)]) {
      for (let i = 0; i <= partitions * 2; i++) {
        const t = value.range[0] + (value.range[1] - value.range[0]) * i / (partitions * 2);
        const scope = { x: t, y: t, t };
        const rawRadius = outer.evaluate(scope);
        const radius = Math.abs(rawRadius);
        if (value.diskTeaching && rawRadius < 0) throw new Error("Disk teaching needs a nonnegative generating profile");
        const innerRadius = Math.abs(inner?.evaluate(scope) ?? 0);
        if (!Number.isFinite(radius) || !Number.isFinite(innerRadius) || radius > 1e6 || innerRadius > radius) throw new Error("Unbounded radius");
      }
    }
  } catch { ctx.addIssue({ code: "custom", message: "Revolution radii must stay finite and bounded, with inner radius no larger than outer radius" }); }
});
const surface = z.object({
  fn: expression(["x", "y"]), xRange: range, yRange: range,
  steps: z.number().int().min(4).max(18).optional(), ...annotation,
}).strict().superRefine((value, ctx) => {
  try {
    const fn = compileSafeExpression(value.fn, { variables: ["x", "y"] });
    const steps = value.steps ?? 10;
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps; j++) {
      const result = fn.evaluate({ x: value.xRange[0] + (value.xRange[1] - value.xRange[0]) * i / steps, y: value.yRange[0] + (value.yRange[1] - value.yRange[0]) * j / steps });
      if (!Number.isFinite(result) || Math.abs(result) > 1e6) throw new Error("Unbounded surface");
    }
  } catch { ctx.addIssue({ code: "custom", message: "Surface samples must stay finite and bounded across the authored domain" }); }
});
const segment = z.object({ from: vec3, to: vec3, arrow: z.boolean().optional(), ...annotation }).strict();
export const scene3dSpecSchema = z.object({
  points: z.array(z.object({ position: vec3, ...annotation }).strict()).max(32).optional(),
  vectors: z.array(z.object({ from: vec3, to: vec3, ...annotation }).strict()).max(24).optional(),
  segments: z.array(segment).max(48).optional(),
  objects: z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("box"), center: vec3, size: z.tuple([coordinate.positive(), coordinate.positive(), coordinate.positive()]), ...annotation }).strict(),
    z.object({ type: z.literal("cylinder"), center: vec3, radius: coordinate.positive(), topRadius: coordinate.nonnegative().optional(), height: coordinate.positive(), axis: z.enum(["x", "y", "z"]).optional(), ...annotation }).strict(),
    revolution.safeExtend({ type: z.literal("revolution") }),
    surface.safeExtend({ type: z.literal("surface") }),
  ])).max(12).optional(),
  revolution: revolution.optional(), surface: surface.optional(), showAxes: z.boolean().optional(),
  summary: label,
}).strict().superRefine((value, ctx) => {
  if (value.objects?.some(object => object.type === "revolution" && object.diskTeaching) ||
      (value.revolution?.diskTeaching && value.objects?.some(object => object.type === "revolution"))) {
    ctx.addIssue({ code: "custom", path: ["revolution", "diskTeaching"], message: "Disk teaching applies to a single top-level revolution" });
  }
}).refine((value) => Boolean(value.points?.length || value.vectors?.length || value.segments?.length || value.objects?.length || value.revolution || value.surface), "At least one 3D primitive is required");
export type Scene3dSpec = z.infer<typeof scene3dSpecSchema>;

const chartSpecSchema = z.object({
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
const safeBlock: z.ZodType<AssessmentUiBlockInput> = z.lazy(() => z.union([
  z.object({ ...blockBase, type: z.literal("markdown"), content: prose }).strict(),
  z.object({ ...blockBase, type: z.literal("formula_card"), title: label.optional(), latex: z.string().trim().min(1).max(2000), note: prose.trim().min(1).optional() }).strict(),
  z.object({ ...blockBase, type: z.literal("callout"), title: label.optional(), tone: z.enum(["info", "tip", "warning", "formula", "mistake"]), content: prose }).strict(),
  z.object({ ...blockBase, type: z.literal("collapsible"), title: label, defaultOpen: z.boolean().optional(), variant: z.enum(["hint", "derivation", "detail", "note"]).optional(), blocks: z.array(safeBlock).min(1).max(32) }).strict(),
  z.object({ ...blockBase, type: z.literal("steps"), title: label.optional(), collapsible: z.boolean().optional(), steps: z.array(z.object({ ...blockBase, title: label, summary: label.optional(), blocks: z.array(safeBlock).min(1).max(16) }).strict()).min(1).max(16) }).strict(),
  z.object({ ...visualBase, type: z.literal("graph"), spec: canvasSchema }).strict(),
  z.object({ ...visualBase, type: z.literal("scene_3d"), spec: scene3dSpecSchema }).strict(),
  ...visualVariants,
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
    if (typeof item === "string" && (/!\[[^\]]*\]\s*\(/.test(item) || /(?:^|\n)\s*:::\w+/.test(item) || /```\s*(?:zyx-visual|mermaid|graph|chart|flowchart|canvas)\b/i.test(item) || /<!--\s*__ZYX_/i.test(item))) {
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
