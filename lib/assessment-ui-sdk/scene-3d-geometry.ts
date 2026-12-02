import { buildCollisionTimeline, sampleCollision, type CollisionTimeline } from "./scene-3d-collision";
import {
  add, axisPoint, clamp, cross, formatSceneValue, lerp, mul, norm, revolutionSlices, sceneReadouts, shellRadialInterval, sub, unit,
  type Revolution, type SceneColor, type SceneModel, type Thermal, type Vec3,
} from "./scene-3d-model";
import type { Scene3dSpec, scenePlanes } from "./scene-3d-schema";
import type { DiskSampleRule } from "./revolution-disk-teaching";

export type ScenePlane = typeof scenePlanes[number];
export type SceneView = "3d" | "2d";
export type Paint = SceneColor | "foreground" | { temperature: number };
type Face = { kind: "face"; points: Vec3[]; paint: Paint; opacity?: number; wire?: boolean };
type Line = { kind: "line"; points: Vec3[]; paint: Paint; width?: number; arrow?: boolean; dashed?: boolean; opacity?: number; strokes?: number };
type Ball = { kind: "ball"; center: Vec3; radius: number; paint: Paint; opacity?: number; dot?: boolean };
type Text = { kind: "text"; position: Vec3; label: string; paint: Paint; lift?: number };
export type Mark = Face | Line | Ball | Text;
export type SceneFrame = { marks: Mark[]; fit: Vec3[]; axes: [string, string, string]; verticalAxis?: "z" };
export type RevolutionDisplay = "sliced" | "smooth";

const palette = ["primary", "secondary", "success", "warning", "error"] as const;
const zero: Vec3 = [0, 0, 0];
const face = (points: Vec3[], paint: Paint, opacity?: number, wire?: boolean): Face => ({ kind: "face", points, paint, opacity, wire });
const line = (points: Vec3[], paint: Paint, options: Omit<Line, "kind" | "points" | "paint"> = {}): Line =>
  ({ kind: "line", points, paint, ...options });
const ball = (center: Vec3, radius: number, paint: Paint, opacity?: number, dot?: boolean): Ball => ({ kind: "ball", center, radius, paint, opacity, dot });
const text = (position: Vec3, label: string, paint: Paint = "foreground", lift?: number): Text => ({ kind: "text", position, label, paint, lift });
export const sceneCollisionTimeline = (spec: Scene3dSpec, model: SceneModel): CollisionTimeline | null =>
  model.collision ? buildCollisionTimeline(model.collision.bodies, model.collision.restitution,
    spec.animation ? spec.animation.max - spec.animation.min : 0) : null;

export function effectiveScenePlane(model: SceneModel, plane?: ScenePlane): ScenePlane {
  const hasProfile = model.revolutions.length > 0 || model.thermalFields.length > 0;
  return plane === "profile" && !hasProfile ? "xy" : plane ?? (hasProfile ? "profile" : "xy");
}

export function revolutionPoint(rev: Revolution, u: number, v: number, theta = 0): Vec3 {
  const [axial, radial] = rev.method === "shell" ? [v, Math.abs(u)] : [u, v];
  return axisPoint(rev.axis, axial, radial * Math.cos(theta), radial * Math.sin(theta));
}

function band(a: (theta: number) => Vec3, b: (theta: number) => Vec3, paint: Paint, sides: number, opacity?: number) {
  return Array.from({ length: sides }, (_, i) => {
    const t0 = 2 * Math.PI * i / sides, t1 = 2 * Math.PI * (i + 1) / sides;
    return face([a(t0), a(t1), b(t1), b(t0)], paint, opacity);
  });
}

function revolutionMesh(rev: Revolution, slices: ReturnType<typeof revolutionSlices>, display: RevolutionDisplay, selected: number, isolated: boolean): Mark[] {
  const color = rev.color ?? "primary";
  const mark: Mark[] = [];
  if (display === "sliced") {
    const isShell = rev.method === "shell";
    for (const [i, slice] of slices.entries()) {
      if (isolated && i !== selected) continue;
      const { from, to, inner, outer } = slice;
      const [start, end] = isShell ? shellRadialInterval(from, to) : [from, to];
      const reachesAxis = isShell && start === 0;
      const u0 = reachesAxis ? 0 : lerp(start, end, 0.055);
      const u1 = lerp(start, end, 0.945);
      const paint = i === selected ? "secondary" : color;
      const opacity = isShell && i !== selected ? 0.47 : 0.94;
      const at = (u: number, v: number) => (angle: number) => revolutionPoint(rev, u, v, angle);
      if (outer > inner) {
        mark.push(...band(at(u0, outer), at(u1, outer), paint, 16, opacity));
        if (isShell || inner > 0) mark.push(...band(at(u1, inner), at(u0, inner), paint, 16, opacity));
        if (!reachesAxis) mark.push(...band(at(u0, inner), at(u0, outer), paint, 16, opacity));
        mark.push(...band(at(u1, outer), at(u1, inner), paint, 16, opacity));
      }
      if (i === selected) {
        const point = (v: number) => revolutionPoint(rev, slice.sample, v);
        mark.push(line([point(inner), point(outer)], "foreground", { dashed: true, width: 2 }));
      }
    }
  } else {
    const profile = Array.from({ length: 41 }, (_, i) => {
      const u = lerp(...rev.range, i / 40);
      const [inner, outer] = rev.evaluate(u);
      return { u, inner, outer };
    });
    const at = (p: typeof profile[number], key: "inner" | "outer") => (angle: number) => revolutionPoint(rev, p.u, p[key], angle);
    for (let i = 1; i < profile.length; i++) {
      const a = profile[i - 1], b = profile[i];
      mark.push(...band(at(a, "outer"), at(b, "outer"), color, 20));
      if (rev.method === "shell" || a.inner || b.inner) mark.push(...band(at(b, "inner"), at(a, "inner"), color, 20));
    }
    for (const p of [profile[0], profile[profile.length - 1]]) mark.push(...band(at(p, "inner"), at(p, "outer"), color, 20));
    const active = slices[selected];
    if (active) mark.push(line([revolutionPoint(rev, active.sample, active.inner), revolutionPoint(rev, active.sample, active.outer)], "secondary", { width: 2, dashed: true }));
  }
  // The generating curve remains visible as a spatial guide.
  if (!isolated) mark.push(line(Array.from({ length: 41 }, (_, i) => {
    const u = lerp(...rev.range, i / 40);
    return revolutionPoint(rev, u, rev.evaluate(u)[1]);
  }), color, { width: 2, opacity: 0.8 }));
  if (rev.label) mark.push(text(revolutionPoint(rev, rev.range[1], rev.evaluate(rev.range[1])[1]), rev.label, color));
  return mark;
}

function revolutionProfile(rev: Revolution, slices: ReturnType<typeof revolutionSlices>, selected: number, isolated: boolean): Mark[] {
  const color = rev.color ?? "primary";
  const samples = Array.from({ length: 41 }, (_, i) => {
    const u = lerp(...rev.range, i / 40);
    const [inner, outer] = rev.evaluate(u);
    return { u, inner, outer };
  });
  const at = (u: number, height: number) =>
    rev.method === "shell" ? axisPoint(rev.axis, height, u) : revolutionPoint(rev, u, height);
  const outer = samples.map(p => at(p.u, p.outer));
  const inner = samples.map(p => at(p.u, p.inner));
  const marks: Mark[] = [face([...outer, ...inner.toReversed()], color, 0.16), line(outer, color, { width: 2.5 }), line(inner, color, { width: 1.5 })];
  for (const [i, slice] of slices.entries()) {
    const [lower, upper] = rev.evaluate(slice.from);
    marks.push(line([at(slice.from, rev.method === "shell" ? lower : 0), at(slice.from, upper)], "muted", { opacity: 0.38, dashed: true }));
    if ((i === selected || !isolated) && (i === selected || i % 2 === 0)) {
      marks.push(face([at(slice.from, slice.inner), at(slice.from, slice.outer), at(slice.to, slice.outer), at(slice.to, slice.inner)], i === selected ? "secondary" : color, i === selected ? 0.32 : 0.07, false));
    }
    if (i === selected) marks.push(line([at(slice.sample, slice.inner), at(slice.sample, slice.outer)], "secondary", { dashed: true, width: 2.4 }));
  }
  for (const bound of rev.range) marks.push(text(at(bound, 0), formatSceneValue(bound), "muted"));
  if (rev.label) marks.push(text(outer[outer.length - 1], rev.label, color));
  return marks;
}

function boxFaces(center: Vec3, size: Vec3, color: Paint): Face[] {
  const corners: Vec3[] = Array.from({ length: 8 }, (_, i) => [
    center[0] + (i & 1 ? 1 : -1) * size[0] / 2,
    center[1] + (i & 2 ? 1 : -1) * size[1] / 2,
    center[2] + (i & 4 ? 1 : -1) * size[2] / 2,
  ]);
  return [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]].map(side =>
    face(side.map(i => corners[i]), color, 1, true));
}

function thermalMesh(field: Thermal, seconds: number, animated: boolean): Mark[] {
  const { center, axis, thickness, area, hot, cold, flux, shape, mode } = field;
  const radius = Math.sqrt(area / Math.PI), width = Math.sqrt(area), half = thickness / 2;
  const at = (axial: number, u = 0, v = 0) => add(center, axisPoint(axis, axial, u, v));
  const ring = (axial: number) => (theta: number) => at(axial, radius * Math.cos(theta), radius * Math.sin(theta));
  const marks: Mark[] = [];
  const steps = 20;
  const hotColor = { temperature: hot === cold ? 0.5 : hot > cold ? 1 : 0 };
  const coldColor = { temperature: 1 - hotColor.temperature };
  if (mode !== "conduction" || shape === "surface") {
    for (const [axial, paint] of [[-half, hotColor], [half, coldColor]] as const) {
      const boundary = shape === "rod" ? Array.from({ length: 24 }, (_, i) => ring(axial)(i * Math.PI / 12))
        : [at(axial, -width / 2, -width / 2), at(axial, width / 2, -width / 2), at(axial, width / 2, width / 2), at(axial, -width / 2, width / 2)];
      marks.push(face(boundary, paint, 0.88, true));
    }
    if (mode === "conduction") {
      for (let i = 0; i < steps; i++) {
        const a = lerp(-half, half, i / steps), b = lerp(-half, half, (i + 1) / steps);
        marks.push(face([at(a, -width / 2), at(b, -width / 2), at(b, width / 2), at(a, width / 2)],
          { temperature: lerp(hotColor.temperature, coldColor.temperature, (i + 0.5) / steps) }));
      }
    }
  } else {
    for (let i = 0; i < steps; i++) {
      const a = lerp(-half, half, i / steps), b = lerp(-half, half, (i + 1) / steps);
      const color = { temperature: lerp(hotColor.temperature, coldColor.temperature, (i + 0.5) / steps) };
      if (shape === "rod") marks.push(...band(ring(a), ring(b), color, 16));
      else {
        const size = axisPoint(axis, b - a, width, width);
        const faces = boxFaces(at((a + b) / 2), size, color);
        const caps = axis === "x" ? [4, 5] : axis === "y" ? [2, 3] : [0, 1];
        marks.push(...faces.filter((_, side) => !caps.includes(side)));
      }
    }
    if (shape === "rod") for (const [axial, color] of [[-half, hotColor], [half, coldColor]] as const) {
      marks.push(face(Array.from({ length: 24 }, (_, i) => ring(axial)(i * Math.PI / 12)), color));
    }
    else for (const [axial, color] of [[-half, hotColor], [half, coldColor]] as const) {
      marks.push(face([at(axial, -width / 2, -width / 2), at(axial, width / 2, -width / 2),
        at(axial, width / 2, width / 2), at(axial, -width / 2, width / 2)], color));
    }
  }
  if (flux !== 0) {
    const direction = Math.sign(flux);
    const phase = animated ? ((seconds * 0.65) % 1 + 1) % 1 : 0;
    const side = (shape === "rod" ? radius : width / 2) * 1.19;
    for (let i = 0; i < 3; i++) {
      const f = ((i + phase) % 3) / 3;
      const start = direction * lerp(-half, half, 0.04 + f * 0.76);
      marks.push(line([at(start, side), at(start + direction * thickness * 0.16, side)], "foreground", { width: 2.2, arrow: true }));
    }
  }
  const tick = (temperature: number) => `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(temperature)} ${field.temperatureUnit}`;
  marks.push(text(at(-half, -width / 2), tick(hot)), text(at(half, -width / 2), tick(cold)));
  if (field.label) marks.push(text(at(0, width * 0.72), field.label));
  return marks;
}

export function thermalProfile(field: Thermal): SceneFrame {
  const { hot, cold, thickness, mode, temperatureUnit } = field;
  const paint: Paint = "secondary";
  const min = Math.min(hot, cold), max = Math.max(hot, cold);
  const range = Math.max(max - min, 1);
  const points: Vec3[] = [[0, (hot - min) / range + 0.18, 0], [1, (cold - min) / range + 0.18, 0]];
  const marks: Mark[] = [
    ...points.map(point => line([[0, point[1], 0], point], "muted", { opacity: 0.4, dashed: true, width: 1 })),
    line([[1, 0, 0], points[1]], "muted", { opacity: 0.4, dashed: true, width: 1 }),
  ];
  if (mode === "conduction") marks.push(line(points, paint, { width: 3 }));
  points.forEach((point, i) => {
    const labelPosition: Vec3 = i === 0 ? point : [point[0] - 0.06, point[1] + 0.04, 0];
    marks.push(ball(point, 0, paint, 1, true),
      text(labelPosition, `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(i ? cold : hot)} ${temperatureUnit}`, paint));
  });
  marks.push(text([0.94, -0.11, 0], mode === "conduction" ? formatSceneValue(thickness) + " m" : "Lingkungan"));
  return { marks, fit: [...points, zero, [1, 0, 0]], axes: [mode === "conduction" ? "Posisi" : "Permukaan", `Suhu (${temperatureUnit})`, "z"] };
}

function addBond(marks: Mark[], bond: SceneModel["bonds"][number]) {
  const delta = sub(bond.to, bond.from), length = norm(delta);
  if (length < 1e-10) return;
  const paint = bond.color ?? "muted";
  // Store the centerline in world space. Multiple strokes are separated in the viewport.
  const number = bond.style === "triple" ? 3 : bond.style === "double" ? 2 : 1;
  if (bond.style === "spring") {
    const direction = unit(delta);
    const side = unit(cross(direction, Math.abs(direction[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]));
    const points = Array.from({ length: 33 }, (_, i) => add(add(bond.from, mul(delta, i / 32)), mul(side, Math.sin(i * Math.PI / 2) * length * 0.055)));
    marks.push(line(points, paint, { width: 2.8 }));
  } else {
    marks.push(line([bond.from, bond.to], paint, { width: bond.style === "rod" ? 6 : 3.2, strokes: number }));
  }
  if (bond.label) marks.push(text(mul(add(bond.from, bond.to), 0.5), bond.label, paint));
}

export function buildSceneFrame(spec: Scene3dSpec, model: SceneModel, parameters: Record<string, number>, time: number, options: {
  view: SceneView; plane?: ScenePlane; display?: RevolutionDisplay; sliceCount?: number; selectedSlice?: number;
  sampleRule?: DiskSampleRule; isolated?: boolean; thermalIndex?: number; timeline?: CollisionTimeline | null;
}) {
  const plane = effectiveScenePlane(model, options.plane);
  const profile = options.view === "2d" && plane === "profile";
  const marks: Mark[] = [];
  const fit: Vec3[] = [];
  let axes: SceneFrame["axes"] = ["x", "y", "z"];
  let invalidProfile = false;
  const slices = model.revolutions.map((rev, i) => {
    try {
      return revolutionSlices(rev, i === 0 ? options.sliceCount ?? rev.slices : rev.slices, i === 0 ? options.sampleRule : undefined);
    } catch {
      return [];
    }
  });
  const invalidPartition = slices.some(partition => partition.length === 0);
  const seconds = time - (spec.animation?.min ?? 0);
  const collision = model.collision;
  const timeline = options.timeline === undefined ? sceneCollisionTimeline(spec, model) : options.timeline;
  const sample = timeline ? sampleCollision(timeline, seconds) : null;
  const readouts = sceneReadouts(spec, model, parameters, time, slices, sample?.bodies);
  if (profile && !model.revolutions.length && model.thermalFields.length) {
    const thermal = thermalProfile(model.thermalFields[options.thermalIndex ?? 0] ?? model.thermalFields[0]);
    thermal.marks.push(...model.annotations.flatMap(annotation => annotation.label ? [text(annotation.position, annotation.label, annotation.color)] : []));
    return { ...thermal, readouts, invalidPartition, invalidProfile, limited: timeline?.limited && seconds >= timeline.end };
  }
  model.revolutions.forEach((rev, i) => {
    const partition = slices[i], selected = i === 0 && options.selectedSlice !== undefined ? clamp(options.selectedSlice - 1, 0, partition.length - 1) : -1;
    const isolated = Boolean(i === 0 && options.isolated);
    if (profile) {
      try {
        marks.push(...revolutionProfile(rev, partition, selected, isolated));
      } catch {
        // Slice boundaries can hit a singularity between valid curve and midpoint samples.
        invalidProfile = true;
      }
      return;
    }
    marks.push(...revolutionMesh(rev, partition, invalidPartition ? "smooth" : options.display ?? "sliced", selected, isolated));
    // Fitting stays stable when a single slice is isolated or the sample rule changes.
    for (let j = 0; j <= 20; j++) {
      const u = lerp(...rev.range, j / 20);
      const [inner, outer] = rev.evaluate(u);
      for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        fit.push(revolutionPoint(rev, u, outer, angle));
        if (rev.method === "shell") fit.push(revolutionPoint(rev, u, inner, angle));
      }
    }
  });
  if (!profile) {
    model.surfaces.forEach((surface, i) => {
      const paint = surface.color ?? palette[i % palette.length];
      const p = surface.vertices;
      if (options.view === "2d" && plane !== "xy") {
        const traces = plane === "xz" ? p[0].map((_, j) => p.map(row => row[j])) : p;
        for (let i = 0; i < traces.length; i++) {
          if (i % Math.max(1, Math.floor(surface.steps / 5)) === 0 || i === Math.floor(surface.steps / 2) || i === surface.steps) {
            const center = i === Math.floor(surface.steps / 2);
            marks.push(line(traces[i], paint, { opacity: center ? 1 : 0.32, width: center ? 2.6 : 1.3 }));
          }
        }
        if (surface.label) marks.push(text(p.at(-1)!.at(-1)!, surface.label, paint));
        return;
      }
      for (let x = 0; x < surface.steps; x++) for (let y = 0; y < surface.steps; y++) {
        marks.push(face([p[x][y], p[x + 1][y], p[x + 1][y + 1], p[x][y + 1]], paint, options.view === "2d" ? 0.3 : 0.86, true));
      }
      if (surface.label) marks.push(text(p.at(-1)!.at(-1)!, surface.label, paint));
    });
    for (const box of model.boxes) {
      marks.push(...boxFaces(box.center, box.size, box.color ?? "primary"));
      if (box.label) marks.push(text(add(box.center, [0, box.size[1] / 2, 0]), box.label));
    }
    for (const cyl of model.cylinders) {
      const paint = cyl.color ?? "primary";
      const at = (a: number, r: number) => (angle: number) => add(cyl.center, axisPoint(cyl.axis, a, r * Math.cos(angle), r * Math.sin(angle)));
      const bottom = at(-cyl.height / 2, cyl.radius), top = at(cyl.height / 2, cyl.topRadius);
      marks.push(...band(bottom, top, paint, 24), ...[bottom, top].map(ring => face(Array.from({ length: 24 }, (_, i) => ring(i * Math.PI / 12)), paint, 1, true)));
      if (cyl.label) marks.push(text(top(0), cyl.label, paint));
    }
    for (const body of model.spheres) {
      const paint = body.color ?? "primary";
      if (body.motionFit) fit.push(...body.motionFit);
      if (body.trail) marks.push(line(body.trail, paint, { dashed: true, width: 2, opacity: 0.6 }));
      marks.push(ball(body.position, body.radius, paint, body.opacity));
      if (body.label) marks.push(text(body.position, body.label, paint, body.radius));
      if (body.velocity) marks.push(line([body.position, add(body.position, body.velocity)], paint, { arrow: true, width: 2.3 }));
    }
    model.bonds.forEach(bond => addBond(marks, bond));
    model.thermalFields.forEach(field => marks.push(...thermalMesh(field, seconds, Boolean(spec.animation))));
    if (collision && sample) {
      const size = Math.max(...collision.bodies.map(body => body.radius)) * 3.5;
      const allBodies = timeline?.events.flatMap(event => event.bodies) ?? collision.bodies;
      const maxSpeed = Math.max(1e-12, ...allBodies.map(body => norm(body.velocity)));
      const maxMomentum = Math.max(1e-12, ...allBodies.map(body => body.mass * norm(body.velocity)));
      if (timeline) {
        // Include contact points and end positions so the camera stays put during a collision.
        for (const body of [...allBodies, ...sampleCollision(timeline, timeline.end).bodies]) {
          fit.push(sub(body.position, [body.radius, body.radius, body.radius]), add(body.position, [body.radius, body.radius, body.radius]));
          if (collision.vectors === "both" || collision.vectors === "velocity") fit.push(add(body.position, mul(body.velocity, size / maxSpeed)));
          if (collision.vectors === "both" || collision.vectors === "momentum") {
            const offset: Vec3 = collision.vectors === "both" ? [0, body.radius * 0.6, body.radius * 0.6] : zero;
            fit.push(add(add(body.position, offset), mul(body.velocity, size * body.mass / maxMomentum)));
          }
        }
      }
      sample.bodies.forEach((body, i) => {
        const paint = body.color ?? palette[i % palette.length];
        if (collision.trails) marks.push(line(sample.trails[i], paint, { opacity: 0.6, dashed: true, width: 2 }));
        marks.push(ball(body.position, body.radius, paint));
        if (body.label) marks.push(text(body.position, body.label, paint, body.radius));
        if (norm(body.velocity) < 1e-12 || collision.vectors === "none") return;
        // Shared scales within each vector type let viewers compare arrows across bodies.
        if (collision.vectors === "both" || collision.vectors === "velocity") {
          const end = add(body.position, mul(body.velocity, size / maxSpeed));
          marks.push(line([body.position, end], paint, { arrow: true, width: 2.6 }), text(end, `$v_{${i + 1}}$`, paint));
        }
        if (collision.vectors === "both" || collision.vectors === "momentum") {
          const offset = collision.vectors === "both" ? [0, body.radius * 0.6, body.radius * 0.6] as Vec3 : zero;
          const start = add(body.position, offset), end = add(start, mul(body.velocity, size * body.mass / maxMomentum));
          marks.push(line([start, end], paint, { arrow: true, width: 2, dashed: true }), text(end, `$p_{${i + 1}}$`, paint));
        }
      });
    }
  }
  for (const segment of model.lines) {
    const paint = segment.color ?? "primary";
    marks.push(line([segment.from, segment.to], paint, { arrow: segment.arrow, width: 2.25 }));
    if (segment.label) marks.push(text(segment.to, segment.label, paint));
  }
  for (const point of model.points) {
    const paint = point.color ?? "primary";
    marks.push(ball(point.position, 0, paint, 1, true));
    if (point.label) marks.push(text(point.position, point.label, paint));
  }
  if (options.view === "2d") model.annotations.forEach(annotation => {
    if (annotation.label) marks.push(text(annotation.position, annotation.label, annotation.color));
  });
  return { marks, fit, axes, verticalAxis: model.surfaces.length && !model.revolutions.length ? "z" as const : undefined,
    readouts, invalidPartition, invalidProfile, limited: timeline?.limited && seconds >= timeline.end };
}
