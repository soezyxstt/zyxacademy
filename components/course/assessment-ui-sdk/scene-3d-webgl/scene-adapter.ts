import {
  getDiskTeachingInitialSlice, buildDiskPartition,
} from "@/lib/assessment-ui-sdk/revolution-disk-teaching";
import { revolutionPoint, type Paint, type SceneFrame } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import {
  add, axisPoint, clamp, cross, lerp, mul, norm, revolutionSlices, shellRadialInterval, sub, unit,
  type Revolution, type SceneModel, type Vec3,
} from "@/lib/assessment-ui-sdk/scene-3d-model";
import type { ProductionScene, ProductionSceneOptions, SceneMesh, SceneProjectionFrame } from "./types";

const palette = ["primary", "secondary", "success", "warning", "error"] as const;
const axes = [0, 1, 2] as const;
const tau = 2 * Math.PI;

export function buildSceneProjectionFrame(frame: SceneFrame): SceneProjectionFrame {
  const points = [...frame.fit];
  const spheres: SceneProjectionFrame["spheres"] = [];
  for (const mark of frame.marks) {
    if (mark.kind === "text") continue;
    if (mark.kind === "ball") {
      const radius: Vec3 = [mark.radius, mark.radius, mark.radius];
      points.push(sub(mark.center, radius), add(mark.center, radius));
      if (!mark.dot) spheres.push(mark);
      continue;
    }
    for (const point of mark.points) points.push(point);
  }
  const origin = points[0] ?? [-1, -1, -1];
  const min: Vec3 = [...origin], max: Vec3 = points.length ? [...origin] : [1, 1, 1];
  for (const position of points) for (const axis of axes) {
    min[axis] = Math.min(min[axis], position[axis]);
    max[axis] = Math.max(max[axis], position[axis]);
  }
  for (const axis of axes) {
    const padding = (max[axis] - min[axis]) * 0.22;
    if (min[axis] > 0 && min[axis] <= padding) min[axis] = 0;
    if (max[axis] < 0 && -max[axis] <= padding) max[axis] = 0;
  }
  return {
    points, spheres, min, max,
    center: axes.map(axis => (min[axis] + max[axis]) / 2) as Vec3,
    extent: Math.max(...sub(max, min), 1e-4),
    verticalAxis: frame.verticalAxis ?? "y",
  };
}

function addAxes(scene: ProductionScene, frame: SceneFrame) {
  const { min, max, extent, verticalAxis } = scene.projection;
  const origin = axes.map(axis => clamp(0, min[axis], max[axis])) as Vec3;
  const other = verticalAxis === "z" ? 1 : 2;
  function gridPoint(x: number, y: number): Vec3 {
    const point: Vec3 = [...origin];
    point[0] = lerp(min[0], max[0], x);
    point[other] = lerp(min[other], max[other], y);
    return point;
  }
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    scene.grid.push(gridPoint(t, 0), gridPoint(t, 1), gridPoint(0, t), gridPoint(1, t));
  }
  for (const axis of axes) {
    const from: Vec3 = [...origin], to: Vec3 = [...origin];
    from[axis] = min[axis];
    to[axis] = max[axis] + Math.max((max[axis] - min[axis]) * 0.075, extent * 0.07);
    scene.arrows.push({ id: `axis:${axis}`, from, to, paint: "muted", opacity: 0.85, radius: extent * 0.002 });
    scene.labels.push({ id: `axis:${axis}`, position: to, label: frame.axes[axis], paint: "foreground", axis: true });
  }
}

function surfaceMesh(surface: SceneModel["surfaces"][number], index: number, wire: boolean): SceneMesh {
  const positions = surface.vertices.flat();
  const rows = surface.vertices.length;
  const columns = surface.vertices[0].length;
  const indices: number[] = [];
  const grid: number[] = [];
  let low = Infinity, high = -Infinity;
  for (const [i, point] of positions.entries()) {
    low = Math.min(low, point[2]);
    high = Math.max(high, point[2]);
    const hasNextRow = i < (rows - 1) * columns;
    const hasNextColumn = i % columns < columns - 1;
    if (hasNextRow && hasNextColumn) indices.push(i, i + columns, i + columns + 1, i, i + columns + 1, i + 1);
    if (!wire) continue;
    if (hasNextRow) grid.push(i, i + columns);
    if (hasNextColumn) grid.push(i, i + 1);
  }
  const elevation = positions.map(point => high === low ? 0.5 : (point[2] - low) / (high - low));
  return { kind: "surface", id: `surface:${index}`, positions, indices, elevation, grid,
    paint: surface.color ?? palette[index % palette.length] };
}

type Ring = { axial: number; radius: number };

function ringMesh(rev: Revolution, id: string, rings: Ring[], reverse: boolean, opacity = 1): SceneMesh {
  const sides = 48;
  const positions = rings.flatMap(({ axial, radius }) =>
    Array.from({ length: sides }, (_, i) => axisPoint(rev.axis, axial,
      radius * Math.cos(tau * i / sides), radius * Math.sin(tau * i / sides))));
  const indices: number[] = [];
  const triangle = (a: number, b: number, c: number) => {
    if (reverse) indices.push(a, c, b);
    else indices.push(a, b, c);
  };
  for (let row = 1; row < rings.length; row++) {
    for (let col = 0; col < sides; col++) {
      const next = (col + 1) % sides;
      const a = (row - 1) * sides + col, b = (row - 1) * sides + next;
      const c = row * sides + col, d = row * sides + next;
      if (rings[row - 1].radius !== 0) triangle(a, b, c);
      if (rings[row].radius !== 0) triangle(b, d, c);
    }
  }
  return { id, kind: "revolution", positions, indices, paint: rev.color ?? "primary", opacity };
}

function addRevolution(scene: ProductionScene, rev: Revolution, index: number, options: ProductionSceneOptions, invalid: boolean) {
  const id = `revolution:${index}`;
  const paint = rev.color ?? "primary";
  const count = index === 0 ? options.sliceCount ?? rev.slices : rev.slices;
  const rule = index === 0 ? options.sampleRule ?? rev.sampleRule : rev.sampleRule;
  const requested = index === 0 ? options.selectedSlice ?? rev.diskTeaching?.activeSlice : undefined;
  const isolated = index === 0 && Boolean(options.isolated);
  const isShell = rev.method === "shell";
  let partition: ReturnType<typeof revolutionSlices> = [];
  try {
    if (rev.diskTeaching) {
      const disk = buildDiskPartition(rev.range, count, rule, x => rev.evaluate(x)[1]);
      partition = disk?.slices.map(slice => ({ ...slice, inner: 0, outer: slice.radius })) ?? [];
    } else {
      partition = revolutionSlices(rev, count, rule);
    }
  } catch {
    invalid = true;
  }
  const active = requested === undefined ? -1 : clamp(requested - 1, 0, partition.length - 1);
  // A bad sample can leave the continuous profile valid, as in the SVG renderer.
  const sliced = !invalid && partition.length > 0 && options.display !== "smooth";
  if (sliced) {
    for (const [i, slice] of partition.entries()) {
      if ((isolated && i !== active) || slice.inner === slice.outer) continue;
      const [from, to] = isShell ? shellRadialInterval(slice.from, slice.to) : [slice.from, slice.to];
      const [inner, outer] = isShell ? [from, to] : [slice.inner, slice.outer];
      scene.solids.push({ kind: "slice", id: `${id}:${i}`, method: rev.method, axis: rev.axis,
        from: isShell ? slice.inner : from, to: isShell ? slice.outer : to, inner, outer,
        paint: i === active ? "secondary" : paint, active: i === active, sample: slice.sample,
        opacity: isShell && i !== active ? 0.47 : 1 });
    }
  }
  if (isolated && sliced) return;
  try {
    const samples = Array.from({ length: 41 }, (_, i) => lerp(...rev.range, i / 40));
    if (isShell && rev.range[0] < 0 && rev.range[1] > 0 && !samples.includes(0)) {
      samples.push(0);
      samples.sort((a, b) => a - b);
    }
    const profile = samples.map(u => ({ u, radii: rev.evaluate(u) }));
    if (!sliced) {
      const zero = isShell ? samples.indexOf(0) : -1;
      const spans = zero > 0 && zero < samples.length - 1 ? [profile.slice(0, zero + 1), profile.slice(zero)] : [profile];
      for (const [spanIndex, span] of spans.entries()) {
        const ring = (u: number, v: number): Ring => isShell ? { axial: v, radius: Math.abs(u) } : { axial: u, radius: v };
        const outer = span.map(({ u, radii }) => ring(u, radii[1]));
        const inner = span.map(({ u, radii }) => ring(u, radii[0]));
        const cavity = isShell || inner.some(point => point.radius > 0);
        const reverse = isShell ? (rev.axis === "x") !== (span[0].u < 0) : rev.axis === "y";
        const prefix = `${id}:smooth:${spanIndex}`;
        scene.meshes.push(ringMesh(rev, `${prefix}:outer`, outer, reverse, cavity ? 0.38 : 1));
        if (cavity) scene.meshes.push(ringMesh(rev, `${prefix}:inner`, inner, !reverse, 0.85));
        for (const [end, at] of [[0, "start"], [span.length - 1, "end"]] as const) {
          const cap = at === "start" ? [inner[end], outer[end]] : [outer[end], inner[end]];
          scene.meshes.push(ringMesh(rev, `${prefix}:${at}`, cap, reverse, cavity ? 0.72 : 1));
        }
      }
    }
    scene.curves.push({ id: `${id}:profile`, paint, points: profile.map(({ u, radii }) => revolutionPoint(rev, u, radii[1])),
      radius: scene.projection.extent * 0.0035, opacity: 0.8, smooth: true });
  } catch {
    // Keep the other resolved shapes when a profile sample cannot be evaluated.
  }
}

function addBonds(scene: ProductionScene, bonds: SceneModel["bonds"]) {
  for (const [index, bond] of bonds.entries()) {
    const delta = sub(bond.to, bond.from), length = norm(delta);
    if (length < 1e-10) continue;
    const direction = unit(delta);
    const side = unit(cross(direction, Math.abs(direction[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]));
    const paint = bond.color ?? "muted";
    const radius = Math.min(length * 0.08, scene.projection.extent * (bond.style === "rod" ? 0.01 : 0.005));
    if (bond.style === "spring") {
      const binormal = cross(direction, side);
      const points = Array.from({ length: 97 }, (_, i) => {
        const t = i / 96, theta = t * tau * 8;
        const amplitude = length * 0.055 * Math.min(1, t * 32, (1 - t) * 32);
        const radial = add(mul(side, Math.cos(theta)), mul(binormal, Math.sin(theta)));
        return add(add(bond.from, mul(delta, t)), mul(radial, amplitude));
      });
      scene.curves.push({ id: `bond:${index}:spring`, points, paint, radius: radius * 0.8, metalness: 0.46, smooth: true });
      continue;
    }
    const count = bond.style === "double" ? 2 : bond.style === "triple" ? 3 : 1;
    for (let i = 0; i < count; i++) {
      const offset = mul(side, (i - (count - 1) / 2) * radius * 3.1);
      scene.curves.push({ id: `bond:${index}:${i}`, points: [add(bond.from, offset), add(bond.to, offset)],
        paint, radius: count === 1 ? radius : radius * 0.73, metalness: bond.style === "rod" ? 0.68 : 0.25 });
    }
  }
}

/** Adapt the canonical 3D frame. Pass the same revolution controls used to build it. */
export function adaptProductionScene(model: SceneModel, frame: SceneFrame & { invalidPartition?: boolean }, options: ProductionSceneOptions = {}): ProductionScene {
  const projection = buildSceneProjectionFrame(frame);
  const scene: ProductionScene = { solids: [], meshes: [], curves: [], arrows: [], grid: [], labels: [], projection };
  if (options.showAxes !== false) addAxes(scene, frame);
  model.boxes.forEach((box, i) => scene.solids.push({ ...box, id: `box:${i}`, kind: "box", paint: box.color ?? "primary" }));
  model.cylinders.forEach((cylinder, i) => scene.solids.push({ ...cylinder, id: `cylinder:${i}`, kind: "cylinder", paint: cylinder.color ?? "primary" }));
  model.surfaces.forEach((surface, i) => scene.meshes.push(surfaceMesh(surface, i, options.surfaceGrid !== false)));
  model.revolutions.forEach((rev, i) => addRevolution(scene, rev, i, options, Boolean(frame.invalidPartition)));
  model.thermalFields.forEach((field, i) => scene.solids.push({ ...field, id: `thermal:${i}`, kind: "thermal", paint: field.color ?? "primary" }));
  addBonds(scene, model.bonds);

  for (const [i, segment] of model.lines.entries()) {
    if (segment.arrow || norm(sub(segment.to, segment.from)) === 0) continue;
    scene.curves.push({ id: `segment:${i}`, points: [segment.from, segment.to], paint: segment.color ?? "primary", radius: projection.extent * 0.0038 });
  }

  const labelsSeen = new Map<string, number>();
  const smoothTrails = new Set(model.spheres.map(sphere => sphere.trail).filter(trail => trail !== undefined));
  let ballIndex = 0, arrowIndex = 0, trailIndex = 0;
  for (const mark of frame.marks) {
    if (mark.kind === "text") {
      const occurrence = labelsSeen.get(mark.label) ?? 0;
      labelsSeen.set(mark.label, occurrence + 1);
      scene.labels.push({ ...mark, id: `label:${occurrence}:${mark.label}` });
    } else if (mark.kind === "ball") {
      scene.solids.push({ ...mark, id: `ball:${ballIndex++}`, kind: "sphere",
        radius: mark.dot ? projection.extent * 0.012 : mark.radius });
    } else if (mark.kind === "line" && mark.points.length >= 2) {
      const { points, paint, opacity, dashed } = mark;
      if (mark.arrow) {
        const from = points[0], to = points[points.length - 1];
        if (norm(sub(to, from)) > 0) {
          scene.arrows.push({ id: `arrow:${arrowIndex++}`, from, to, paint, opacity, dashed,
            radius: projection.extent * 0.0017 * (mark.width ?? 2) });
        }
      } else if (dashed && points.some(point => norm(sub(point, points[0])) > 0)) {
        // Collision trails include actual contact vertices, so retain the sampled path.
        scene.curves.push({ id: `trail:${trailIndex++}`, points, paint, opacity, dashed,
          smooth: smoothTrails.has(points), radius: projection.extent * 0.0033 });
      }
    }
  }
  return scene;
}
