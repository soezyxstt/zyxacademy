import { describe, expect, test } from "bun:test";
import { Box3, Color, Vector3 } from "three";
import { coolwarm, normalizeTemperature } from "@/components/course/assessment-ui-sdk/scene-3d-webgl/colormaps";
import { ScenePrimitives } from "@/components/course/assessment-ui-sdk/scene-3d-webgl/primitives";
import { adaptProductionScene } from "@/components/course/assessment-ui-sdk/scene-3d-webgl/scene-adapter";
import type { ProductionSceneOptions } from "@/components/course/assessment-ui-sdk/scene-3d-webgl/types";
import { buildDiskPartition } from "@/lib/assessment-ui-sdk/revolution-disk-teaching";
import { buildSceneFrame } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { defaultSceneParameters, resolveScene, revolutionSlices, shellRadialInterval, type Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { DEFAULT_SCENE_CAMERA, projectScene, SCENE_HEIGHT, SCENE_WIDTH } from "@/lib/assessment-ui-sdk/scene-3d-projection";
import type { Scene3dSpec } from "@/lib/assessment-ui-sdk/scene-3d-schema";

function adapt(input: Omit<Scene3dSpec, "summary">, options: ProductionSceneOptions = {}, time = 0) {
  const spec = { ...input, summary: "3D test scene" };
  const parameters = defaultSceneParameters(spec);
  const model = resolveScene(spec, parameters, time);
  const frame = buildSceneFrame(spec, model, parameters, time, { ...options, view: "3d" });
  return { model, frame, scene: adaptProductionScene(model, frame, { showAxes: spec.showAxes, ...options }) };
}

const noAxes = { showAxes: false };

describe("production WebGL scene adapter", () => {
  test("builds a box, frustum, cone and transparent sphere with label anchors", () => {
    const { scene } = adapt({
      objects: [
        { type: "box", center: [1, 2, 3], size: [2, 4, 6], color: "success", label: "Box" },
        { type: "cylinder", center: [2, 0, 0], axis: "x", radius: 2, topRadius: 1, height: 4, label: "Frustum" },
        { type: "cylinder", center: [0, 0, 0], axis: "z", radius: 2, topRadius: 0, height: 4 },
      ],
      spheres: [{ position: [4, 5, 6], radius: 0.6, opacity: 0.35, velocity: [1, 2, 0], label: "$m$" }],
    }, noAxes);

    expect(scene.solids).toMatchObject([
      { kind: "box", center: [1, 2, 3], size: [2, 4, 6], paint: "success" },
      { kind: "cylinder", axis: "x", radius: 2, topRadius: 1, height: 4 },
      { kind: "cylinder", axis: "z", radius: 2, topRadius: 0, height: 4 },
      { kind: "sphere", center: [4, 5, 6], radius: 0.6, opacity: 0.35 },
    ]);
    expect(scene.arrows).toMatchObject([{ from: [4, 5, 6], to: [5, 7, 6] }]);
    expect(scene.labels).toMatchObject([
      { label: "Box", position: [1, 4, 3] },
      { label: "Frustum", position: [4, 1, 0] },
      { label: "$m$", position: [4, 5, 6], lift: 0.6 },
    ]);
  });

  test("gives each bond a world-space tube, winding springs through both transverse directions", () => {
    const { scene } = adapt({
      spheres: [{ id: "a", position: [0, 0, 0], radius: 0.1 }, { id: "b", position: [5, 0, 0], radius: 0.1 }],
      bonds: [
        { from: "a", to: "b", style: "single" },
        { from: "a", to: "b", style: "double" },
        { from: "a", to: "b", style: "triple" },
        { from: "a", to: "b", style: "spring", label: "Spring" },
        { from: "a", to: "b", style: "rod" },
        { from: "a", to: "a", style: "rod" },
      ],
    }, noAxes);
    expect(scene.curves).toHaveLength(8);
    const [single, left, right, ...rest] = scene.curves;
    expect(single.points).toEqual([[0, 0, 0], [5, 0, 0]]);
    expect(left.points[0][1]).toBeCloseTo(-right.points[0][1]);
    expect(left.points[0][1]).not.toBe(0);
    expect(rest[1].points[0]).toEqual([0, 0, 0]);
    const spring = rest[3], rod = rest[4];
    expect(spring.points[0]).toEqual([0, 0, 0]);
    expect(spring.points.at(-1)).toEqual([5, 0, 0]);
    for (const axis of [1, 2] as const) {
      expect(Math.min(...spring.points.map(point => point[axis]))).toBeLessThan(-0.1);
      expect(Math.max(...spring.points.map(point => point[axis]))).toBeGreaterThan(0.1);
    }
    expect(rod.metalness).toBeGreaterThan(0.5);
    expect(rod.radius).toBeGreaterThan(single.radius);
    expect(scene.labels).toMatchObject([{ label: "Spring" }]);
  });

  test("indexes both surface spellings with smooth shared vertices and optional grid edges", () => {
    const surface = { fn: "x*y", xRange: [-1, 1] as [number, number], yRange: [-1, 1] as [number, number], steps: 4 };
    const spec = { surface, objects: [{ ...surface, type: "surface" as const, label: "Grid" }] };
    const { scene } = adapt(spec, noAxes);
    expect(scene.projection.verticalAxis).toBe("z");
    expect(scene.meshes).toHaveLength(2);
    for (const mesh of scene.meshes) {
      expect(mesh.kind).toBe("surface");
      expect(mesh.positions).toHaveLength(25);
      expect(mesh.indices).toHaveLength(4 * 4 * 6);
      expect(mesh.indices.slice(0, 6)).toEqual([0, 5, 6, 0, 6, 1]);
      expect(mesh.grid).toHaveLength(80);
      expect(mesh.elevation?.[0]).toBe(1);
      expect(mesh.elevation?.[4]).toBe(0);
      expect(mesh.elevation?.[12]).toBe(0.5);
    }
    expect(adapt(spec, { ...noAxes, surfaceGrid: false }).scene.meshes[0].grid).toEqual([]);
    expect(scene.labels).toMatchObject([{ label: "Grid", position: [1, 1, 1] }]);
  });

  test("keeps exact disk and washer extents and the shell interval across zero", () => {
    const { scene, model } = adapt({
      revolution: { axis: "x", method: "disk", fn: "1+x", range: [0, 3], slices: 3 },
      objects: [
        { type: "revolution", axis: "y", method: "washer", fn: "2", innerFn: "1", range: [0, 3], slices: 3 },
        { type: "revolution", axis: "y", method: "shell", fn: "3", innerFn: "-1", range: [-3, 3], slices: 3 },
      ],
    }, { ...noAxes, selectedSlice: 2, sampleRule: "right" });
    const first = revolutionSlices(model.revolutions[0], 3, "right")[1];
    const shell = revolutionSlices(model.revolutions[2])[1];
    expect(scene.solids).toHaveLength(9);
    expect(scene.solids[1]).toMatchObject({ kind: "slice", method: "disk", from: first.from,
      to: first.to, sample: first.sample, inner: 0, outer: first.outer, paint: "secondary", active: true });
    expect(scene.solids[3]).toMatchObject({ kind: "slice", method: "washer", from: 0, to: 1, inner: 1, outer: 2, active: false });
    const [inner, outer] = shellRadialInterval(shell.from, shell.to);
    expect(scene.solids[7]).toMatchObject({ kind: "slice", method: "shell", from: -1, to: 3, inner, outer });
  });

  test("isolates the disk-teaching slice using its selected sampling rule", () => {
    const { scene, model } = adapt({
      revolution: { axis: "x", method: "disk", fn: "1+x", range: [0, 4], slices: 4,
        diskTeaching: { sampleRule: "left", activeSlice: 3 } },
    }, { ...noAxes, selectedSlice: 3, isolated: true, sampleRule: "right" });
    const rev = model.revolutions[0];
    const slice = buildDiskPartition(rev.range, 4, "right", u => rev.evaluate(u)[1])!.slices[2];
    expect(scene.solids).toMatchObject([{ kind: "slice", active: true, from: slice.from, to: slice.to,
      sample: slice.sample, outer: slice.radius }]);
    expect(scene.curves).toHaveLength(1);
    expect(scene.curves[0].points).toEqual([[3, 0, 0], [3, 4, 0]]);
    expect(scene.projection.min[0]).toBe(0);
    expect(scene.projection.max[0]).toBe(4);
  });

  test("uses separate smooth outer, inner and end meshes for the washer cavity", () => {
    const { scene } = adapt({ revolution: { axis: "x", method: "washer", fn: "2+x/2", innerFn: "1", from: 0, to: 2 } },
      { ...noAxes, display: "smooth", selectedSlice: 2 });
    expect(scene.solids).toHaveLength(0);
    expect(scene.meshes).toHaveLength(4);
    const [outer, inner] = scene.meshes;
    expect(outer.opacity).toBeLessThan(1);
    expect(outer.opacity).toBeLessThan(inner.opacity!);
    expect(outer.positions).toHaveLength(41 * 48);
    expect(outer.indices).toHaveLength(40 * 48 * 6);
    expect(outer.positions[0]).toEqual([0, 2, 0]);
    expect(inner.positions[0]).toEqual([0, 1, 0]);
    expect(outer.indices.slice(-6)).toEqual([1919, 1872, 1967, 1872, 1920, 1967]);
    expect(scene.curves.some(curve => curve.dashed)).toBe(true);
    const shell = adapt({ revolution: { axis: "y", method: "shell", fn: "2-x", range: [-1, 1] } },
      { ...noAxes, display: "smooth" }).scene;
    expect(shell.meshes.filter(mesh => mesh.id.endsWith(":outer"))).toHaveLength(2);
  });

  test("adapts all thermal shapes and modes with canonical temperature stops and time-dependent flux", () => {
    const input: Omit<Scene3dSpec, "summary"> = {
      animation: { min: 0, max: 4, durationSec: 4 },
      thermalFields: [
        { mode: "conduction", shape: "slab", axis: "x", hot: 373, cold: 273, thickness: 2, conductivity: 4, label: "Slab" },
        { mode: "convection", shape: "rod", axis: "y", hot: 273, cold: 373, thickness: 2, coefficient: 4 },
        { mode: "radiation", shape: "surface", axis: "z", hot: 300, cold: 300, thickness: 2, emissivity: 1 },
      ],
    };
    const { scene } = adapt(input, noAxes);
    expect(scene.solids).toMatchObject([
      { kind: "thermal", shape: "slab", mode: "conduction", hot: 373, cold: 273 },
      { kind: "thermal", shape: "rod", mode: "convection", hot: 273, cold: 373 },
      { kind: "thermal", shape: "surface", mode: "radiation", hot: 300, cold: 300 },
    ]);
    expect(scene.arrows).toHaveLength(6);
    expect(scene.arrows[0].to[0]).toBeGreaterThan(scene.arrows[0].from[0]);
    expect(scene.arrows[3].to[1]).toBeLessThan(scene.arrows[3].from[1]);
    expect(adapt(input, noAxes, 1).scene.arrows[0].from).not.toEqual(scene.arrows[0].from);
    expect(scene.labels.map(label => label.label)).toEqual(["373 K", "273 K", "Slab", "273 K", "373 K", "300 K", "300 K"]);
    expect(new Set(scene.labels.map(label => label.id)).size).toBe(scene.labels.length);
    expect(normalizeTemperature(300, 300, 300)).toBe(0.5);
    for (const [sample, rgb] of [[0, [34, 117, 181]], [0.5, [244, 216, 160]], [1, [181, 42, 45]]] as const) {
      expect(coolwarm(sample).map(channel => Math.round(channel * 255))).toEqual([...rgb]);
    }
  });

  test.each(["x", "y", "z"] as const)("centers the conduction surface strip on the canonical %s-axis plate", axis => {
    const { scene, frame } = adapt({
      thermalFields: [{ mode: "conduction", shape: "surface", axis, center: [3, -5, 7],
        hot: 373, cold: 273, thickness: 2, area: 9, conductivity: 4 }],
    }, noAxes);
    const color = new Color();
    const primitives = new ScenePrimitives({
      foreground: color, muted: color, primary: color, secondary: color, success: color, warning: color, error: color,
    });
    const mesh = primitives.solid(scene.solids[0]);
    try {
      mesh.updateMatrixWorld();
      const positions = mesh.geometry.getAttribute("position");
      const normals = mesh.geometry.getAttribute("normal");
      for (const isPlate of [true, false]) {
        const actual = new Box3();
        for (let i = 0; i < positions.count; i++) {
          if ((Math.abs(normals.getY(i)) > 0.5) !== isPlate) continue;
          actual.expandByPoint(new Vector3().fromBufferAttribute(positions, i).applyMatrix4(mesh.matrixWorld));
        }
        const expected = new Box3().setFromPoints(frame.marks.flatMap(mark =>
          mark.kind === "face" && Boolean(mark.wire) === isPlate ? mark.points.map(point => new Vector3(...point)) : []));
        const actualCenter = actual.getCenter(new Vector3());
        const expectedCenter = expected.getCenter(new Vector3());
        for (const coordinate of ["x", "y", "z"] as const) {
          expect(actual.min[coordinate]).toBeCloseTo(expected.min[coordinate], 6);
          expect(actual.max[coordinate]).toBeCloseTo(expected.max[coordinate], 6);
          expect(actualCenter[coordinate]).toBeCloseTo(expectedCenter[coordinate], 6);
        }
      }
    } finally {
      primitives.release(mesh);
      primitives.dispose();
    }
  });

  test("retains collision body positions, exact contact knots, velocities and dashed momenta", () => {
    const { scene } = adapt({
      animation: { min: 0, max: 4, durationSec: 4 },
      collision: {
        restitution: 1, vectors: "both", trails: true,
        bodies: [
          { position: [-2, 0, 0], velocity: [1, 0, 0], radius: 0.5, mass: 1, label: "A" },
          { position: [2, 0, 0], velocity: [-1, 0, 0], radius: 0.5, mass: 1, label: "B" },
        ],
      },
    }, noAxes, 2);
    expect(scene.solids).toMatchObject([
      { kind: "sphere", center: [-1, 0, 0], paint: "primary" },
      { kind: "sphere", center: [1, 0, 0], paint: "secondary" },
    ]);
    expect(scene.curves).toMatchObject([
      { dashed: true, smooth: false, points: [[-2, 0, 0], [-0.5, 0, 0], [-1, 0, 0]] },
      { dashed: true, smooth: false, points: [[2, 0, 0], [0.5, 0, 0], [1, 0, 0]] },
    ]);
    expect(scene.arrows).toHaveLength(4);
    expect(scene.arrows.filter(arrow => arrow.dashed)).toHaveLength(2);
    expect(scene.arrows[0].to[0]).toBeLessThan(scene.arrows[0].from[0]);
    expect(scene.labels.map(label => label.label)).toEqual(["A", "$v_{1}$", "$p_{1}$", "B", "$v_{2}$", "$p_{2}$"]);
  });

  test("marks authored sphere trails for smooth interpolation without moving their endpoints", () => {
    const { scene } = adapt({
      animation: { min: 0, max: 2, durationSec: 2 },
      spheres: [{ position: ["t", "t*t", 0], radius: 0.15, trail: true }],
    }, noAxes, 1);
    expect(scene.curves).toHaveLength(1);
    const trail = scene.curves[0];
    expect(trail).toMatchObject({ opacity: 0.6, dashed: true, smooth: true });
    expect(trail.points).toHaveLength(25);
    expect(trail.points[0]).toEqual([0, 0, 0]);
    expect(trail.points.at(-1)).toEqual([1, 1, 0]);
  });

  test("emits markers, arrows, segments, axes and a lab grid while skipping zero-length vectors", () => {
    const { scene } = adapt({
      points: [{ position: [0, 1, 0], label: "Point" }],
      vectors: [{ from: [0, 0, 0], to: [0, 0, 0] }, { from: [0, 0, 0], to: [1, 2, 3], label: "Vector" }],
      segments: [{ from: [0, 1, 0], to: [1, 1, 0] }, { from: [1, 1, 0], to: [1, 1, 1], arrow: true }],
    });
    expect(scene.solids).toMatchObject([{ kind: "sphere", center: [0, 1, 0], dot: true }]);
    expect(scene.curves).toMatchObject([{ points: [[0, 1, 0], [1, 1, 0]] }]);
    expect(scene.arrows).toHaveLength(5);
    expect(scene.arrows[3]).toMatchObject({ from: [0, 0, 0], to: [1, 2, 3] });
    expect(scene.arrows[4]).toMatchObject({ from: [1, 1, 0], to: [1, 1, 1] });
    expect(scene.grid).toHaveLength(36);
    expect(scene.labels.filter(label => label.axis).map(label => label.label)).toEqual(["x", "y", "z"]);
    expect(scene.labels.filter(label => !label.axis).map(label => label.label)).toEqual(["Vector", "Point"]);
  });

  test("keeps empty and partially resolved scenes usable", () => {
    const empty = adapt({}, noAxes).scene;
    expect(empty).toMatchObject({ solids: [], curves: [], arrows: [], meshes: [], labels: [] });
    expect(empty.projection.extent).toBe(2);
    const partial = adapt({
      objects: [{ type: "box", center: [0, 0, 0], size: ["unknown", 1, 1] }],
      points: [{ position: [500_000, 100, 50] }],
    }, noAxes);
    expect(partial.model.errors).toHaveLength(1);
    expect(partial.scene.projection.center).toEqual([500_000, 100, 50]);
    expect(partial.scene.solids).toHaveLength(1);
  });

  test("projects the same world points as SVG in Y-up and Z-up scenes", async () => {
    const { createProductionSceneCamera, projectProductionPoint } = await import("@/components/course/assessment-ui-sdk/scene-3d-webgl/webgl-engine");
    const points: Vec3[] = [[40, -16, 120], [42, -20, 122], [46, -18, 121], [41, -13, 117]];
    const solid = { position: [43, -16, 119] as Vec3, radius: 1.4 };
    for (const verticalAxis of [undefined, "z"] as const) {
      const result = adapt({ points: points.map(position => ({ position })), spheres: [solid] }, noAxes);
      const frame = { ...result.frame, verticalAxis };
      const data = adaptProductionScene(result.model, frame, noAxes);
      for (const state of [DEFAULT_SCENE_CAMERA, { yaw: 2.1, pitch: 0.74, zoom: 2.4 }, { yaw: -0.9, pitch: 1.4, zoom: 0.5 }]) {
        const camera = createProductionSceneCamera(data.projection, state);
        const svg = projectScene(frame, "3d", "xy", false, state).drawing;
        const marks = svg.flatMap(mark => mark.kind === "ball" && !mark.shaded ? [mark] : []);
        for (const point of points) {
          const actual = projectProductionPoint(point, camera);
          const expected = marks.find(mark => Math.abs(mark.x - actual.x) < 0.006 && Math.abs(mark.y - actual.y) < 0.006);
          expect(expected).toBeDefined();
          expect(Math.sign(actual.x - SCENE_WIDTH / 2)).toEqual(Math.sign(expected!.x - SCENE_WIDTH / 2));
          expect(Math.sign(actual.y - SCENE_HEIGHT / 2)).toEqual(Math.sign(expected!.y - SCENE_HEIGHT / 2));
        }
        const smaller = createProductionSceneCamera(data.projection, state, SCENE_WIDTH / 2, SCENE_HEIGHT / 2);
        const projected = projectProductionPoint(points[0], camera);
        const scaled = projectProductionPoint(points[0], smaller, SCENE_WIDTH / 2, SCENE_HEIGHT / 2);
        expect(2 * scaled.x).toBeCloseTo(projected.x, 8);
        expect(2 * scaled.y).toBeCloseTo(projected.y, 8);
      }
    }
  });
});
