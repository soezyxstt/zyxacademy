import { z } from "zod";
import { DISK_SAMPLE_RULES } from "./revolution-disk-teaching";
import { defaultSceneParameters, resolveScene, SCENE_METRIC_NAMES } from "./scene-3d-model";

const label = z.string().trim().min(1).max(400);
const shortText = label.max(80);
const coordinate = z.number().finite().min(-1e6).max(1e6);
const expression = z.string().min(1).max(180);
const scalar = z.union([coordinate, expression]);
const positive = z.union([coordinate.positive(), expression]);
const nonnegative = z.union([coordinate.nonnegative(), expression]);
const vec3 = z.tuple([scalar, scalar, scalar]);
const range = z.tuple([scalar, scalar]);
const axis = z.enum(["x", "y", "z"]);
const color = z.enum(["primary", "secondary", "success", "warning", "error", "muted"]);
const annotation = { label: label.optional(), color: color.optional() };
const identifier = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,31}$/);
const opacity = z.number().min(0.05).max(1);
export const scenePlanes = ["xy", "xz", "yz", "profile"] as const;

export const diskTeachingOptionsSchema = z.object({
  sampleRule: z.enum(DISK_SAMPLE_RULES),
  activeSlice: z.number().int().min(1).max(24),
}).strict();

const revolution = z.object({
  fn: expression,
  innerFn: expression.optional(),
  range: range.optional(),
  from: scalar.optional(),
  to: scalar.optional(),
  axis: z.enum(["x", "y"]),
  method: z.enum(["disk", "washer", "shell"]),
  slices: z.union([z.number().int().min(3).max(24), expression]).optional(),
  diskTeaching: diskTeachingOptionsSchema.optional(),
  sampleRule: z.enum(DISK_SAMPLE_RULES).optional(),
  ...annotation,
}).strict();

const surface = z.object({
  fn: expression,
  xRange: range,
  yRange: range,
  steps: z.number().int().min(4).max(18).optional(),
  ...annotation,
}).strict();

const parameter = z.object({
  id: identifier,
  label,
  symbol: shortText.optional(),
  unit: shortText.optional(),
  min: coordinate,
  max: coordinate,
  step: coordinate.min(0.000001),
  defaultValue: coordinate,
}).strict();

const sphere = z.object({
  id: identifier.optional(),
  position: vec3,
  radius: positive,
  opacity: opacity.optional(),
  velocity: vec3.optional(),
  trail: z.boolean().optional(),
  ...annotation,
}).strict();

const bond = z.object({
  from: z.union([vec3, identifier]),
  to: z.union([vec3, identifier]),
  style: z.enum(["single", "double", "triple", "spring", "rod"]).optional(),
  ...annotation,
}).strict();

const thermalField = z.object({
  mode: z.enum(["conduction", "convection", "radiation"]).optional(),
  shape: z.enum(["slab", "rod", "surface"]).optional(),
  center: vec3.optional(),
  axis: axis.optional(),
  hot: scalar,
  cold: scalar,
  thickness: positive,
  conductivity: nonnegative.optional(),
  coefficient: nonnegative.optional(),
  emissivity: z.union([coordinate.min(0).max(1), expression]).optional(),
  area: positive.optional(),
  temperatureUnit: z.enum(["K", "°C"]).optional(),
  ...annotation,
}).strict();

const collision = z.object({
  bodies: z.array(z.object({
    position: vec3,
    velocity: vec3,
    radius: positive,
    mass: positive,
    ...annotation,
  }).strict()).min(2).max(6),
  restitution: z.union([coordinate.min(0).max(1), expression]),
  vectors: z.enum(["velocity", "momentum", "both", "none"]).optional(),
  trails: z.boolean().optional(),
}).strict();

const reserved = new Set(["x", "y", "z", "t", "time", "pi", "e", "constructor", "prototype", "__proto__", ...SCENE_METRIC_NAMES]);
export const scene3dSpecSchema = z.object({
  points: z.array(z.object({ position: vec3, ...annotation }).strict()).max(32).optional(),
  vectors: z.array(z.object({ from: vec3, to: vec3, ...annotation }).strict()).max(24).optional(),
  segments: z.array(z.object({ from: vec3, to: vec3, arrow: z.boolean().optional(), ...annotation }).strict()).max(48).optional(),
  objects: z.array(z.discriminatedUnion("type", [
    z.object({ type: z.literal("box"), center: vec3, size: z.tuple([positive, positive, positive]), ...annotation }).strict(),
    z.object({ type: z.literal("cylinder"), center: vec3, radius: positive, topRadius: nonnegative.optional(), height: positive, axis: axis.optional(), ...annotation }).strict(),
    revolution.extend({ type: z.literal("revolution") }),
    surface.extend({ type: z.literal("surface") }),
  ])).max(12).optional(),
  revolution: revolution.optional(),
  surface: surface.optional(),
  spheres: z.array(sphere).max(48).optional(),
  bonds: z.array(bond).max(64).optional(),
  thermalFields: z.array(thermalField).min(1).max(3).optional(),
  collision: collision.optional(),
  parameters: z.array(parameter).max(12).optional(),
  readouts: z.array(z.object({
    label,
    expression,
    unit: shortText.optional(),
    format: z.enum(["decimal", "integer", "scientific"]).optional(),
    digits: z.number().int().min(0).max(6).optional(),
  }).strict()).max(12).optional(),
  animation: z.object({
    min: coordinate,
    max: coordinate,
    durationSec: z.number().min(0.25).max(120),
    loop: z.boolean().optional(),
  }).strict().optional(),
  defaultView: z.enum(["3d", "2d"]).optional(),
  view2d: z.object({
    plane: z.enum(scenePlanes).optional(),
    title: label.optional(),
    caption: label.optional(),
    showSliceControl: z.boolean().optional(),
    annotations: z.array(z.object({ position: vec3, label, color: color.optional() }).strict()).max(16).optional(),
  }).strict().optional(),
  showAxes: z.boolean().optional(),
  summary: label,
}).strict().superRefine((spec, ctx) => {
  const issue = (path: (string | number)[], message: string) => ctx.addIssue({ code: "custom", path, message });
  if (!(spec.points?.length || spec.vectors?.length || spec.segments?.length || spec.objects?.length || spec.revolution || spec.surface || spec.spheres?.length || spec.thermalFields?.length || spec.collision || spec.bonds?.length)) {
    issue([], "At least one 3D primitive is required");
  }
  const ids = new Set<string>();
  spec.parameters?.forEach((p, index) => {
    if (reserved.has(p.id) || ids.has(p.id)) issue(["parameters", index, "id"], "Use a unique, nonreserved parameter ID");
    ids.add(p.id);
    if (p.min >= p.max || p.step > p.max - p.min || p.defaultValue < p.min || p.defaultValue > p.max) {
      issue(["parameters", index], "Step and default value must fit the increasing parameter range");
    }
  });
  if (spec.animation && spec.animation.max - spec.animation.min < 1e-6) issue(["animation"], "Animation bounds must increase by at least 0.000001");
  const sphereIds = spec.spheres?.flatMap(s => s.id ? [s.id] : []) ?? [];
  if (new Set(sphereIds).size !== sphereIds.length) issue(["spheres"], "Sphere IDs must be unique");
  for (const [index, bond] of (spec.bonds ?? []).entries()) {
    if ([bond.from, bond.to].some(end => typeof end === "string" && !sphereIds.includes(end))) {
      issue(["bonds", index], "Bond endpoint IDs must name spheres in this scene");
    }
  }
  if (spec.objects?.some(object => object.type === "revolution" && object.diskTeaching) ||
      (spec.revolution?.diskTeaching && spec.objects?.some(object => object.type === "revolution"))) {
    issue(["revolution", "diskTeaching"], "Disk teaching applies to a single top-level revolution");
  }
  const initial = resolveScene(spec, defaultSceneParameters(spec), spec.animation?.min ?? 0, true);
  for (const error of initial.errors) issue(error.path, error.message);
});

export type Scene3dSpec = z.infer<typeof scene3dSpecSchema>;
