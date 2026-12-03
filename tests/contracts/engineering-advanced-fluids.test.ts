import { describe, expect, test } from "bun:test";
import { buildSceneFrame } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { resolveScene, type Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { projectScene } from "@/lib/assessment-ui-sdk/scene-3d-projection";
import { scene3dSpecSchema } from "@/lib/assessment-ui-sdk/scene-3d-schema";
import { renderLearningUiScene3d } from "@/lib/materials/learning-ui-static";
import { fluidsLab } from "../visual/engineering-advanced/fluids";
import {
  exactFluidPosition, fluidCrossing, fluidSample, fluidVelocity, traceFluid,
  FLUID_SECTION_Z, FLUID_SEED,
} from "../visual/engineering-advanced/fluids-model";
import { prescribedFluidScene } from "../visual/engineering-advanced/fluids-native-baseline";

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const distance = (a: Vec3, b: Vec3) => Math.hypot(...sub(a, b));
const determinant = ([a, b, c]: Vec3, [d, e, f]: Vec3, [g, h, i]: Vec3) =>
  a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);

function exactCrossing(positionAt: (elapsed: number) => Vec3) {
  let left = 0, right = 5;
  for (let i = 0; i < 48; i++) {
    const mid = (left + right) / 2;
    if (positionAt(mid)[2] < FLUID_SECTION_Z) left = mid;
    else right = mid;
  }
  return { elapsed: right, position: positionAt(right) };
}

/** For frozen time the field is affine with A^3 = -(spin^2-strain^2) A. */
function exactFrozen(phase: number, elapsed: number): Vec3 {
  const spin = 0.9, strain = 0.28, drift = 0.4;
  const c = Math.cos(spin * phase), s = Math.sin(spin * phase);
  const rotate = ([x, y, z]: Vec3): Vec3 => [c * x - s * y, s * x + c * y, z];
  const [x, y, z] = FLUID_SEED;
  const local: Vec3 = [c * x + s * y, -s * x + c * y, z];
  const linear = ([a, b, h]: Vec3): Vec3 => [-spin * b + strain * h, spin * a, strain * a];
  const v = linear(local);
  v[2] += drift;
  const av = linear(v), aav = linear(av);
  const frequency = Math.sqrt(spin ** 2 - strain ** 2), angle = frequency * elapsed;
  return rotate(local.map((coordinate, i) => coordinate + elapsed * v[i]
    + (1 - Math.cos(angle)) / frequency ** 2 * av[i]
    + (angle - Math.sin(angle)) / frequency ** 3 * aav[i]) as Vec3);
}

describe("three-dimensional unsteady fluid lab", () => {
  test("has zero divergence and preserves material volume through the flow map", () => {
    for (const phase of [0, 0.45, 1.5, 3.8]) {
      const epsilon = 1e-4;
      const offset = (axis: number, amount: number) =>
        FLUID_SEED.map((value, i) => value + (axis === i ? amount : 0)) as Vec3;
      const divergence = [0, 1, 2].reduce((sum, axis) =>
        sum + (fluidVelocity(phase, offset(axis, epsilon))[axis] - fluidVelocity(phase, offset(axis, -epsilon))[axis]) / (2 * epsilon), 0);
      expect(Math.abs(divergence)).toBeLessThan(1e-10);
      const base = fluidSample(traceFluid(FLUID_SEED, phase), 5).position;
      const displaced = (axis: number) => sub(fluidSample(traceFluid(offset(axis, 1), phase), 5).position, base);
      expect(determinant(displaced(0), displaced(1), displaced(2))).toBeCloseTo(1, 6);
    }
  });

  test("matches the closed form and shows fourth-order trajectory convergence", () => {
    for (const phase of [0, 1.5]) {
      const duration = 4.8;
      const reference = exactFluidPosition(FLUID_SEED, phase, duration);
      const errors = [0.4, 0.2, 0.1].map(step =>
        distance(traceFluid(FLUID_SEED, phase, duration, step).samples.at(-1)!.position, reference));
      for (const ratio of [errors[0] / errors[1], errors[1] / errors[2]]) {
        expect(ratio).toBeGreaterThan(14);
        expect(ratio).toBeLessThan(18);
      }
      expect(distance(fluidSample(traceFluid(FLUID_SEED, phase), duration).position, reference)).toBeLessThan(2e-7);
    }
  });

  test("preserves both crossing coordinates and distinguishes a frozen streamline from the moving particle", () => {
    const actual = [0, 1.5].map(phase => fluidCrossing(traceFluid(FLUID_SEED, phase))!);
    actual.forEach(({ elapsed, position }, i) => {
      const phase = i * 1.5;
      const expected = exactCrossing(t => exactFluidPosition(FLUID_SEED, phase, t));
      expect(Math.abs(elapsed - expected.elapsed)).toBeLessThan(2e-7);
      expect(distance(position, expected.position)).toBeLessThan(2e-7);
      expect(position[0]).toBeLessThan(0);
      expect(position[2]).toBeCloseTo(0.8, 7);
    });
    expect(actual[0].elapsed).toBeCloseTo(2.737, 3);
    expect(actual[0].position[1]).toBeCloseTo(0.601, 3);
    expect(actual[1].elapsed).toBeCloseTo(4.558, 3);
    expect(actual[1].position[1]).toBeCloseTo(-0.251, 3);

    const frozen = fluidCrossing(traceFluid(FLUID_SEED, 1.5, 5, 0.05, true))!;
    const expectedFrozen = exactCrossing(t => exactFrozen(1.5, t));
    expect(distance(frozen.position, expectedFrozen.position)).toBeLessThan(3e-7);
    expect(Math.abs(frozen.elapsed - expectedFrozen.elapsed)).toBeLessThan(3e-7);
    expect(frozen.elapsed).toBeCloseTo(2.887, 3);
    expect(frozen.position[1]).toBeCloseTo(0.722, 3);
    expect(fluidsLab.challenge.correct).toBe("phase-b-pathline");
  });

  test("resolves opposite collector decisions for release phases 10 microseconds apart", () => {
    // The closed-form crossing reaches y = 0 at release phase 1.223857719632 s.
    const entersCollector = ([x, y]: Vec3) => x < 0 && y < 0;
    for (const [phase, expected] of [[1.22385, false], [1.22386, true]] as const) {
      const reference = exactCrossing(t => exactFluidPosition(FLUID_SEED, phase, t));
      const crossing = fluidCrossing(traceFluid(FLUID_SEED, phase))!;
      expect(reference.position[0]).toBeLessThan(-0.55);
      expect(Math.abs(reference.position[1])).toBeLessThan(8e-6);
      expect(entersCollector(reference.position)).toBe(expected);
      expect(entersCollector(crossing.position)).toBe(expected);
      expect(distance(crossing.position, reference.position)).toBeLessThan(8e-8);
      expect(Math.abs(crossing.elapsed - reference.elapsed)).toBeLessThan(3e-8);
    }
  });

  test("exposes first crossings after the time control reaches them and separates the frozen comparison", () => {
    const before = fluidsLab.readouts({ phase: 1.5, elapsed: 4.5, comparison: 1 });
    const after = fluidsLab.readouts({ phase: 1.5, elapsed: 4.6, comparison: 1 });
    expect(before[2].value).toBe("Belum mencapai bidang");
    expect(after[2].value).toBe("4,56 s pada (-0,47, -0,25) m");
    expect(after[3].value).toBe("(-0,12, 0,72) m");
    const frame = fluidsLab.frame({ phase: 1.5, elapsed: 4.6, comparison: 1 });
    const selected = frame.marks.find(mark => mark.kind === "line" && mark.paint === "primary");
    expect(selected?.kind === "line" && selected.points.length).toBeGreaterThan(40);
    expect(frame.marks.filter(mark => mark.kind === "ball").length).toBeGreaterThan(10);
    expect(projectScene(frame, "3d", "xz", false).drawing.length).toBeGreaterThan(45);
    expect(fluidsLab.frame({ phase: 1.5, elapsed: 4.6, comparison: 0 }).marks.some(mark => mark.paint === "secondary")).toBe(false);
    expect(fluidsLab.readouts({ phase: 0, elapsed: 3.2, comparison: 0, seed: 1 })[2].value)
      .toBe("3,19 s pada (-0,39, -0,36) m");
  });

  test("current scene grammar reproduces a prescribed path and deterministic initial print", () => {
    const spec = scene3dSpecSchema.parse(prescribedFluidScene);
    for (const time of [0, 2.35, 4.5]) {
      const model = resolveScene(spec, {}, time);
      const reference = exactFluidPosition(FLUID_SEED, 1.5, time);
      expect(model.errors).toEqual([]);
      expect(distance(model.spheres[0].position, reference)).toBeLessThan(1e-11);
      expect(distance(model.spheres[0].position, fluidSample(traceFluid(FLUID_SEED, 1.5), time).position)).toBeLessThan(2e-7);
      const frame = buildSceneFrame(spec, model, {}, time, { view: "3d" });
      expect(frame.readouts.map(readout => readout.value)).toEqual(model.spheres[0].position);
      expect(projectScene(frame, "2d", "xz", true).drawing.some(mark => mark.kind === "ball")).toBe(true);
    }
    const print = renderLearningUiScene3d(spec);
    expect(print).toContain("Posisi z");
    expect(print).toContain("<svg");
    expect(print).toBe(renderLearningUiScene3d(structuredClone(spec)));
  });
});
