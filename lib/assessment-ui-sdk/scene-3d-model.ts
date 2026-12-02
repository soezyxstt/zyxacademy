import { compileSafeExpression } from "@/lib/zyra/canvas/expression";
import { DISK_SAMPLE_RULES, type DiskSampleRule } from "./revolution-disk-teaching";
import type { Scene3dSpec } from "./scene-3d-schema";

export type Vec3 = [number, number, number];
export type Axis3 = "x" | "y" | "z";
export type SceneColor = NonNullable<NonNullable<Scene3dSpec["points"]>[number]["color"]>;
type Scalar = number | string;
type Scope = Record<string, number>;
type Annotation = { label?: string; color?: SceneColor };
type Range = [number, number];
type SceneError = { path: (string | number)[]; message: string };
type Sphere = Annotation & { position: Vec3; radius: number; opacity?: number; velocity?: Vec3; trail?: Vec3[]; motionFit?: Vec3[] };
export type CollisionBody = Annotation & { position: Vec3; velocity: Vec3; radius: number; mass: number };
export type SceneReadout = { label: string; value: number | null; unit?: string; format?: "decimal" | "integer" | "scientific"; digits?: number };

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const norm = (a: Vec3) => Math.hypot(...a);
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: Vec3): Vec3 => mul(a, 1 / (norm(a) || 1));
export const lerp = (a: number, b: number, fraction: number) => a + (b - a) * fraction;
export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
export const axisPoint = (axis: Axis3, axial: number, u = 0, v = 0): Vec3 =>
  axis === "x" ? [axial, u, v] : axis === "y" ? [u, axial, v] : [u, v, axial];
export const SCENE_METRIC_NAMES = ["volume", "heatRate", "heatFlux", "momentum", "px", "py", "pz", "kineticEnergy", "initialKineticEnergy", "energyLost"] as const;

export const defaultSceneParameters = (spec: Scene3dSpec): Scope =>
  Object.fromEntries((spec.parameters ?? []).map(p => [p.id, p.defaultValue]));

const compiled = new Map<string, ReturnType<typeof compileSafeExpression>>();
export function sceneNumber(input: Scalar, scope: Scope, max = 1e6): number {
  let value: number;
  if (typeof input === "number") value = input;
  else {
    const variables = Object.keys(scope);
    const key = `${variables.join(",")}:${input}`;
    let expression = compiled.get(key);
    if (!expression) {
      expression = compileSafeExpression(input, { variables });
      if (compiled.size >= 512) compiled.clear();
      compiled.set(key, expression);
    }
    value = expression.evaluate(scope);
  }
  if (!Number.isFinite(value) || Math.abs(value) > max) throw new Error("Value must be finite and within the supported range");
  return value;
}

const requireValue = (valid: boolean, message: string) => {
  if (!valid) throw new Error(message);
};

export type Revolution = Annotation & {
  axis: "x" | "y";
  method: "disk" | "washer" | "shell";
  range: Range;
  slices: number;
  dynamicSlices: boolean;
  sampleRule: DiskSampleRule;
  diskTeaching?: { sampleRule: DiskSampleRule; activeSlice: number };
  evaluate: (u: number) => [inner: number, outer: number];
};

export function revolutionSlices(rev: Revolution, count = rev.slices, rule = rev.sampleRule) {
  const [a, b] = rev.range;
  const width = (b - a) / count;
  return Array.from({ length: count }, (_, i) => {
    const from = lerp(a, b, i / count), to = lerp(a, b, (i + 1) / count);
    const sample = rule === "left" ? from : rule === "right" ? to : (from + to) / 2;
    const [inner, outer] = rev.evaluate(sample);
    const volume = rev.method === "shell"
      ? 2 * Math.PI * Math.abs(sample) * (outer - inner) * width
      : Math.PI * (outer ** 2 - inner ** 2) * width;
    return { from, to, sample, inner, outer, volume };
  });
}

export function shellRadialInterval(from: number, to: number): Range {
  const fromRadius = Math.abs(from), toRadius = Math.abs(to);
  const low = from <= 0 && to >= 0 ? 0 : Math.min(fromRadius, toRadius);
  return [low, Math.max(fromRadius, toRadius)];
}

/** For a signed shell domain, opposite sides can sweep the same axial interval. */
function revolutionVolume(rev: Revolution, partition: ReturnType<typeof revolutionSlices>) {
  if (rev.method !== "shell" || rev.range[0] >= 0 || rev.range[1] <= 0) {
    return partition.reduce((sum, slice) => sum + slice.volume, 0);
  }
  const shells = partition.map(slice => {
    const [low, high] = shellRadialInterval(slice.from, slice.to);
    return { ...slice, low, high };
  });
  const edges = [...new Set(shells.flatMap(shell => [shell.low, shell.high]))].sort((a, b) => a - b);
  let volume = 0;
  for (let i = 1; i < edges.length; i++) {
    const a = edges[i - 1], b = edges[i];
    const heights = shells.filter(shell => shell.low <= a && shell.high >= b).sort((a, b) => a.inner - b.inner);
    let top = -Infinity, coveredHeight = 0;
    for (const shell of heights) {
      coveredHeight += Math.max(0, shell.outer - Math.max(top, shell.inner));
      top = Math.max(top, shell.outer);
    }
    volume += Math.PI * (b ** 2 - a ** 2) * coveredHeight;
  }
  return volume;
}

export type Surface = Annotation & { xRange: Range; yRange: Range; steps: number; vertices: Vec3[][] };
export type Thermal = Annotation & {
  mode: "conduction" | "convection" | "radiation";
  shape: "slab" | "rod" | "surface";
  center: Vec3;
  axis: Axis3;
  hot: number;
  cold: number;
  thickness: number;
  area: number;
  flux: number;
  rate: number;
  temperatureUnit: "K" | "°C";
};
type Collision = { bodies: CollisionBody[]; restitution: number; vectors: "velocity" | "momentum" | "both" | "none"; trails: boolean };
export type SceneModel = {
  points: (Annotation & { position: Vec3 })[];
  lines: (Annotation & { from: Vec3; to: Vec3; arrow?: boolean })[];
  boxes: (Annotation & { center: Vec3; size: Vec3 })[];
  cylinders: (Annotation & { center: Vec3; radius: number; topRadius: number; height: number; axis: Axis3 })[];
  revolutions: Revolution[];
  surfaces: Surface[];
  spheres: Sphere[];
  bonds: (Annotation & { from: Vec3; to: Vec3; style?: "single" | "double" | "triple" | "spring" | "rod" })[];
  thermalFields: Thermal[];
  collision: Collision | null;
  annotations: (Annotation & { position: Vec3 })[];
  errors: SceneError[];
};

export function resolveScene(spec: Scene3dSpec, parameters: Scope, time: number, validate = false): SceneModel {
  const errors: SceneError[] = [];
  const attempt = <T>(path: SceneError["path"], run: () => T): T | null => {
    try { return run(); } catch (error) {
      errors.push({ path, message: error instanceof Error ? error.message : "Invalid scene value" });
      return null;
    }
  };
  const collect = <T, U>(items: readonly T[] | undefined, key: string, map: (item: T) => U | null): U[] =>
    (items ?? []).flatMap((item, index) => {
      const result = attempt([key, index], () => map(item));
      return result === null ? [] : [result];
    });
  const scope = { ...parameters, t: time, time };
  const value = (input: Scalar) => sceneNumber(input, scope);
  const dimension = (input: Scalar, zero = false) => {
    const result = value(input);
    requireValue(zero ? result >= 0 : result > 0, "Dimensions must be positive (zero is allowed for a top radius)");
    return result;
  };
  const vector = ([x, y, z]: [Scalar, Scalar, Scalar], at: Scope = scope): Vec3 =>
    [sceneNumber(x, at), sceneNumber(y, at), sceneNumber(z, at)];
  const bounds = ([from, to]: [Scalar, Scalar]): Range => {
    const a = value(from), b = value(to);
    requireValue(a < b, "Scene bounds must increase");
    return [a, b];
  };
  const objects = spec.objects ?? [];
  const revolutions: Revolution[] = [];
  const surfaces: Surface[] = [];
  const revolution = (raw: NonNullable<Scene3dSpec["revolution"]>, path: SceneError["path"]) => {
    const resolved = attempt(path, () => {
      if (raw.range ? raw.from !== undefined || raw.to !== undefined : raw.from === undefined || raw.to === undefined) {
        throw new Error("Supply either range or both from and to");
      }
      const range = bounds(raw.range ?? [raw.from!, raw.to!]);
      const slices = Math.round(value(raw.slices ?? 8));
      requireValue(slices >= 3 && slices <= 24, "Slice count must be between 3 and 24");
      if (raw.diskTeaching) {
        requireValue(raw.axis === "x" && raw.method === "disk" && !raw.innerFn &&
          (!validate || raw.diskTeaching.activeSlice <= slices) &&
          (!raw.sampleRule || raw.sampleRule === raw.diskTeaching.sampleRule), "Disk teaching requires a single x-axis disk, matching sample rules and an active slice inside the initial partition");
      }
      const evaluate = (u: number): [number, number] => {
        // Legacy revolution expressions use t for the curve coordinate.
        const variables = { ...scope, x: u, y: u, t: spec.animation ? time : u };
        const outer = sceneNumber(raw.fn, variables);
        const inner = raw.innerFn ? sceneNumber(raw.innerFn, variables) : 0;
        if (raw.method === "shell") {
          return [Math.min(inner, outer), Math.max(inner, outer)];
        }
        requireValue((!raw.diskTeaching || outer >= 0) && Math.abs(inner) <= Math.abs(outer),
          "Revolution samples must be bounded, with the inner profile no larger than the outer profile");
        return [Math.abs(inner), Math.abs(outer)];
      };
      // The same function defines every mesh, profile and partition.
      for (let i = 0; i <= 40; i++) evaluate(lerp(...range, i / 40));
      const result = { ...raw, range, slices, dynamicSlices: typeof raw.slices === "string", evaluate, sampleRule: raw.diskTeaching?.sampleRule ?? raw.sampleRule ?? "midpoint" };
      if (validate) {
        for (let count = 3; count <= 24; count++) {
          for (const rule of DISK_SAMPLE_RULES) revolutionSlices(result, count, rule);
        }
      }
      return result;
    });
    if (resolved) revolutions.push(resolved);
  };
  const surface = (raw: NonNullable<Scene3dSpec["surface"]>, path: SceneError["path"]) => {
    const resolved = attempt(path, () => {
      const xRange = bounds(raw.xRange), yRange = bounds(raw.yRange), steps = raw.steps ?? 10;
      const vertices = Array.from({ length: steps + 1 }, (_, i) => Array.from({ length: steps + 1 }, (_, j): Vec3 => {
        const x = lerp(...xRange, i / steps), y = lerp(...yRange, j / steps);
        return [x, y, sceneNumber(raw.fn, { ...scope, x, y })];
      }));
      return { ...raw, xRange, yRange, steps, vertices };
    });
    if (resolved) surfaces.push(resolved);
  };
  if (spec.revolution) revolution(spec.revolution, ["revolution"]);
  objects.forEach((object, i) => {
    if (object.type === "revolution") revolution(object, ["objects", i]);
    if (object.type === "surface") surface(object, ["objects", i]);
  });
  if (spec.surface) surface(spec.surface, ["surface"]);

  const spherePositions = new Map<string, Vec3>();
  const spheres = collect(spec.spheres, "spheres", (item): Sphere => {
    const position = vector(item.position);
    const velocity = item.velocity ? vector(item.velocity) : undefined;
    const radius = dimension(item.radius);
    const animation = spec.animation;
    const samples = (end: number) => Array.from({ length: 25 }, (_, i) => {
      const t = lerp(animation!.min, end, i / 24);
      try { return vector(item.position, { ...scope, t, time: t }); }
      catch { return null; }
    });
    const moves = animation && item.position.some(coordinate => typeof coordinate === "string" && /\b(?:t|time)\b/.test(coordinate));
    const trailPoints = moves && item.trail && !validate && time > animation.min ? samples(time) : undefined;
    const trail = trailPoints?.every(point => point !== null) ? trailPoints : undefined;
    const radiusVec: Vec3 = [radius, radius, radius];
    const motionFit = moves && !validate ? samples(animation.max).flatMap(point => point
      ? [sub(point, radiusVec), add(point, radiusVec)] : []) : undefined;
    if (item.id) spherePositions.set(item.id, position);
    return { ...item, position, velocity, radius, trail, motionFit };
  });
  const end = (point: string | [Scalar, Scalar, Scalar]) => {
    if (typeof point !== "string") return vector(point);
    const position = spherePositions.get(point);
    if (!position) throw new Error("Sphere endpoint is unavailable");
    return position;
  };
  const thermalFields = collect(spec.thermalFields, "thermalFields", (item): Thermal => {
    const mode = item.mode ?? "conduction", shape = item.shape ?? "slab";
    const thickness = dimension(item.thickness), area = dimension(item.area ?? 1);
    const hot = value(item.hot), cold = value(item.cold), temperatureUnit = item.temperatureUnit ?? "K";
    const offset = temperatureUnit === "°C" ? 273.15 : 0;
    requireValue(hot + offset >= 0 && cold + offset >= 0, "Temperatures must be at or above absolute zero");
    const conductivity = item.conductivity === undefined ? undefined : value(item.conductivity);
    const coefficient = item.coefficient === undefined ? undefined : value(item.coefficient);
    const emissivity = value(item.emissivity ?? 1);
    requireValue(conductivity === undefined || conductivity >= 0, "Conductivity must be nonnegative");
    requireValue(coefficient === undefined || coefficient >= 0, "The heat transfer coefficient must be nonnegative");
    requireValue(emissivity >= 0 && emissivity <= 1, "Emissivity must be between zero and one");
    let flux: number;
    if (mode === "radiation") {
      flux = emissivity * 5.670374419e-8 * ((hot + offset) ** 4 - (cold + offset) ** 4);
    } else if (mode === "convection") {
      requireValue(coefficient !== undefined, "Convection requires a heat transfer coefficient");
      flux = coefficient! * (hot - cold);
    } else {
      requireValue(conductivity !== undefined, "Conduction requires conductivity");
      flux = conductivity! * (hot - cold) / thickness;
    }
    requireValue(Number.isFinite(flux * area), "Heat rate must be finite");
    return { ...item, mode, shape, center: vector(item.center ?? [0, 0, 0]), axis: item.axis ?? "x", thickness, area, hot, cold, temperatureUnit, flux, rate: flux * area };
  });
  const collision = spec.collision ? attempt(["collision"], (): Collision => {
    // The initial conditions are held constant throughout a trajectory.
    const input = spec.collision!;
    const restitution = sceneNumber(input.restitution, parameters);
    requireValue(restitution >= 0 && restitution <= 1, "Restitution must be between zero and one");
    const bodies = input.bodies.map(body => {
      const radius = sceneNumber(body.radius, parameters), mass = sceneNumber(body.mass, parameters);
      requireValue(radius >= 1e-6 && mass >= 1e-6, "Collision radius and mass must be at least 0.000001");
      return { ...body, position: vector(body.position, parameters), velocity: vector(body.velocity, parameters), radius, mass };
    });
    for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) {
      requireValue(norm(sub(bodies[i].position, bodies[j].position)) >= bodies[i].radius + bodies[j].radius - 1e-10, "Collision bodies must start without overlap");
    }
    return { bodies, restitution, vectors: input.vectors ?? "both", trails: input.trails ?? true };
  }) : null;

  const result = {
    revolutions, surfaces, spheres, thermalFields, collision, errors,
    points: collect(spec.points, "points", item => ({ ...item, position: vector(item.position) })),
    lines: [
      ...collect(spec.vectors, "vectors", item => ({ ...item, from: vector(item.from), to: vector(item.to), arrow: true })),
      ...collect(spec.segments, "segments", item => ({ ...item, from: vector(item.from), to: vector(item.to) })),
    ],
    boxes: collect(objects, "objects", item => item.type === "box" ? {
      ...item, center: vector(item.center), size: item.size.map(s => dimension(s)) as Vec3,
    } : null),
    cylinders: collect(objects, "objects", item => item.type === "cylinder" ? {
      ...item, center: vector(item.center), radius: dimension(item.radius), topRadius: dimension(item.topRadius ?? item.radius, true),
      height: dimension(item.height), axis: item.axis ?? "y",
    } : null),
    bonds: collect(spec.bonds, "bonds", item => ({ ...item, from: end(item.from), to: end(item.to) })),
    annotations: collect(spec.view2d?.annotations, "view2d", item => ({ ...item, position: vector(item.position) })),
  };
  if (validate) {
    const slices = revolutions.map(rev => revolutionSlices(rev));
    attempt(["readouts"], () => sceneReadouts(spec, result, parameters, time, slices, collision?.bodies, true));
  }
  return result;
}

export function kineticEnergy(bodies: CollisionBody[]) {
  return bodies.reduce((sum, body) => sum + body.mass * dot(body.velocity, body.velocity) / 2, 0);
}

export function sceneReadouts(spec: Scene3dSpec, model: SceneModel, parameters: Scope, time: number,
  slices: ReturnType<typeof revolutionSlices>[], bodies?: CollisionBody[], validate = false): SceneReadout[] {
  const metrics: Scope = {};
  const readouts: SceneReadout[] = [];
  if (slices[0]?.length) {
    metrics.volume = revolutionVolume(model.revolutions[0], slices[0]);
    readouts.push({ label: "Taksiran volume", value: metrics.volume });
  }
  model.thermalFields.forEach((field, index) => {
    if (index === 0) Object.assign(metrics, { heatRate: field.rate, heatFlux: field.flux });
    const suffix = field.label ? ` (${field.label})` : model.thermalFields.length > 1 ? ` ${index + 1}` : "";
    readouts.push({ label: `Laju kalor${suffix}`, value: field.rate, unit: "W" }, { label: `Fluks kalor${suffix}`, value: field.flux, unit: "W/m²" });
  });
  if (bodies && model.collision) {
    const [px, py, pz] = bodies.reduce<Vec3>((sum, body) => add(sum, mul(body.velocity, body.mass)), [0, 0, 0]);
    const initialKineticEnergy = kineticEnergy(model.collision.bodies);
    const energy = kineticEnergy(bodies);
    Object.assign(metrics, { px, py, pz, momentum: Math.hypot(px, py, pz), kineticEnergy: energy, initialKineticEnergy,
      energyLost: Math.max(0, initialKineticEnergy - energy) });
    readouts.push({ label: "Momentum total", value: metrics.momentum, unit: "kg m/s" },
      { label: "Energi kinetik", value: energy, unit: "J" }, { label: "Energi hilang", value: metrics.energyLost, unit: "J" });
  }
  const scope = { ...parameters, t: time, time, ...metrics };
  return [...readouts, ...(spec.readouts ?? []).map(readout => {
    try { return { ...readout, value: sceneNumber(readout.expression, scope, Number.MAX_VALUE) }; }
    catch (error) {
      if (validate) throw error;
      return { ...readout, value: null };
    }
  })];
}

export function formatSceneValue(value: number, format?: SceneReadout["format"], digits?: number) {
  const abs = Math.abs(value);
  if (format === "scientific" || (!format && (abs >= 1e7 || (abs > 0 && abs < 0.001)))) return value.toExponential(digits ?? 2);
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: format === "integer" ? 0 : digits ?? 3,
    minimumFractionDigits: format === "decimal" ? digits ?? 0 : 0 }).format(Object.is(value, -0) ? 0 : value);
}
