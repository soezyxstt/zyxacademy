import { expect, test } from "bun:test";
import type { Mark } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { initialValues } from "./contract";
import { vortexCase, vortexProbes } from "./vortex";
import { createVortexSimulation, vortexFrameStep, vortexIndex, vortexLastTime, vortexSnapshot, vortexViscosity, type VortexFrame } from "./vortex-model";

function velocityDifference(a: VortexFrame, b: VortexFrame) {
  const ratio = b.size / a.size;
  let error2 = 0;
  for (let z = 0; z < a.size; z++) {
    for (let y = 0; y < a.size; y++) {
      for (let x = 0; x < a.size; x++) {
        const i = vortexIndex(a.size, x, y, z);
        const j = vortexIndex(b.size, x * ratio, y * ratio, z * ratio);
        for (const axis of [0, 1, 2] as const) error2 += (a.velocity[axis][i] - b.velocity[axis][j]) ** 2;
      }
    }
  }
  return Math.sqrt(error2 / a.size ** 3);
}

test("Taylor-Green initial velocity, curl and pressure-generated vertical acceleration", () => {
  const simulation = createVortexSimulation({ dt: 1 / 64 });
  const initial = simulation.snapshot(0);
  expect(initial.energy).toBeCloseTo(1 / 8, 13);
  expect(initial.enstrophy).toBeCloseTo(3 / 8, 13);
  const { size } = initial;
  const dx = 2 * Math.PI / size;
  let maxError = 0;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = vortexIndex(size, x, y, z);
        const sx = Math.sin(dx * x), cx = Math.cos(dx * x);
        const sy = Math.sin(dx * y), cy = Math.cos(dx * y);
        const sz = Math.sin(dx * z), cz = Math.cos(dx * z);
        maxError = Math.max(maxError,
          Math.abs(initial.velocity[0][i] - sx * cy * cz), Math.abs(initial.velocity[1][i] + cx * sy * cz), Math.abs(initial.velocity[2][i]),
          Math.abs(initial.vorticity[0][i] + cx * sy * sz), Math.abs(initial.vorticity[1][i] + sx * cy * sz), Math.abs(initial.vorticity[2][i] - 2 * sx * sy * cz));
      }
    }
  }
  expect(maxError).toBeLessThan(1e-13);

  // Solving Δp = −div((u · ∇)u) at t=0 gives
  // ∂_t u_z = −∂_z p = (cos 2x + cos 2y) sin 2z / 8.
  const firstStep = simulation.snapshot(1 / 64);
  const index = vortexIndex(size, 0, 0, size / 8);
  expect(firstStep.velocity[2][index] * 64).toBeCloseTo(1 / 4, 2);
});

test("an exact periodic shear decays at its analytic viscous rate", () => {
  const frame = createVortexSimulation({ initial: "shear" }).snapshot(2);
  const { size, velocity: [u, v, w] } = frame;
  const dx = 2 * Math.PI / size;
  const amplitude = Math.exp(-2 * vortexViscosity * frame.time);
  let peakError = 0;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = vortexIndex(size, x, y, z);
        const exact = amplitude * Math.sin(dx * x) * Math.cos(dx * z);
        peakError = Math.max(peakError, Math.abs(u[i]), Math.abs(v[i] - exact), Math.abs(w[i]), Math.abs(frame.stretching[i]));
      }
    }
  }
  expect(peakError).toBeLessThan(1e-9);
  expect(frame.energy).toBeCloseTo(amplitude ** 2 / 8, 9);
  expect(frame.enstrophy).toBeCloseTo(amplitude ** 2 / 4, 9);
});

test("viscous energy closes against enstrophy and inviscid energy is conserved", () => {
  const last = vortexLastTime / vortexFrameStep;
  const frames = Array.from({ length: last + 1 }, (_, i) => vortexSnapshot(i * vortexFrameStep));
  let dissipated = 0;
  for (const [i, frame] of frames.entries()) {
    expect(frame.divergenceRms).toBeLessThan(1e-13);
    expect(frame.enstrophy).toBeGreaterThan(0);
    if (i > 0) expect(frame.energy).toBeLessThan(frames[i - 1].energy);
    const simpsonWeight = i === 0 || i === last ? 1 : i % 2 === 0 ? 2 : 4;
    dissipated += simpsonWeight * (2 * vortexViscosity * frame.enstrophy) * vortexFrameStep / 3;
  }
  const energyLoss = frames[0].energy - frames[last].energy;
  expect(Math.abs(dissipated - energyLoss)).toBeLessThan(1e-6);
  expect(frames[last].energy).toBeCloseTo(0.03069, 5);
  const euler = createVortexSimulation({ viscosity: 0 });
  const initial = euler.snapshot(0);
  const evolved = euler.snapshot(2);
  expect(evolved.energy).toBeCloseTo(initial.energy, 8);
  expect(evolved.divergenceRms).toBeLessThan(1e-13);
  expect(velocityDifference(initial, evolved)).toBeGreaterThan(0.1);
});

test("fourth-order time refinement reduces velocity differences", () => {
  const reference = createVortexSimulation({ dt: 1 / 64 }).snapshot(2);
  const coarse = createVortexSimulation({ dt: 1 / 16 }).snapshot(2);
  const fine = createVortexSimulation({ dt: 1 / 32 }).snapshot(2);
  const error = velocityDifference(coarse, reference);
  expect(error).toBeLessThan(2e-8);
  expect(velocityDifference(fine, reference)).toBeLessThan(error / 12);
});

test("the 16³ display solve improves on 8³ against a 32³ check through t = 4", () => {
  const refined = createVortexSimulation({ size: 32 });
  const probes = refined.snapshot(1);
  for (const { point } of vortexProbes) {
    const precise = probes.stretching[vortexIndex(32, 2 * point[0], 2 * point[1], 2 * point[2])];
    const displayed = vortexSnapshot(1).stretching[vortexIndex(16, ...point)];
    expect(Math.abs(precise - displayed)).toBeLessThan(0.002);
  }
  const reference = refined.snapshot(4);
  const lab = vortexSnapshot(4);
  const coarse = createVortexSimulation({ size: 8 }).snapshot(4);
  const error = velocityDifference(lab, reference);
  expect(error).toBeLessThan(0.004);
  expect(error).toBeLessThan(velocityDifference(coarse, reference) / 12);
  expect(Math.abs(lab.energy - reference.energy) / reference.energy).toBeLessThan(0.001);
  expect(Math.abs(lab.enstrophy - reference.enstrophy) / reference.enstrophy).toBeLessThan(0.001);
}, 30_000);

const defaults = initialValues(vortexCase);
const faces = (marks: Mark[]) => marks.filter((mark): mark is Extract<Mark, { kind: "face" }> => mark.kind === "face");
const shell = (time: number) => faces(vortexCase.frame({ ...defaults, time, layer: 1 }).marks);

test("the evolving shell stays bounded and matches across opposite periodic faces", () => {
  const early = shell(0);
  const late = shell(4);
  expect(early.length).toBeGreaterThan(1000);
  expect(late.length).toBeGreaterThan(500);
  expect(late.length).toBeLessThan(early.length);
  const mid = shell(3);
  expect(mid.length).toBeLessThan(4000);
  const points = mid.flatMap(face => face.points);
  expect(points.every(point => point.every(value => Number.isFinite(value) && Math.abs(value) <= Math.PI + 1e-12))).toBe(true);
  for (const axis of [0, 1, 2]) {
    const edge = (side: number) => [...new Set(points.filter(point => Math.abs(point[axis] - side * Math.PI) < 1e-12)
      .map(point => point.filter((_, i) => i !== axis).map(value => (Math.abs(value) < 1e-8 ? 0 : value).toFixed(6)).join(",")))].sort();
    expect(edge(1).length).toBeGreaterThan(0);
    expect(edge(1)).toEqual(edge(-1));
  }
});

test("the same XY coordinates yield different signed evidence with cut height and time", () => {
  const includeSection = { ...defaults, layer: 2 };
  const [a, b] = vortexProbes;
  expect(a.point.slice(0, 2)).toEqual(b.point.slice(0, 2));
  expect(vortexCase.readouts(includeSection).filter(reading => reading.label.startsWith("Probe"))).toEqual([]);
  expect(vortexCase.readouts({ ...includeSection, layer: 1, slice: a.point[2] }).filter(reading => reading.label.startsWith("Probe"))).toEqual([]);
  const table = [
    { time: 0, site: a, value: "-0.088" }, { time: 0, site: b, value: "+0.088" },
    { time: 1, site: a, value: "+0.103" }, { time: 1, site: b, value: "+0.120" },
  ];
  for (const { time, site, value } of table) {
    const state = { ...includeSection, time, slice: site.point[2] };
    const readouts = vortexCase.readouts(state);
    expect(readouts.find(reading => reading.label === `Probe ${site.name} · ω·Sω`)?.value).toBe(value);
    expect(readouts.filter(reading => reading.label.startsWith("Probe")).length).toBe(2);
    const tiles = faces(vortexCase.frame(state).marks);
    const paint = tiles[site.point[1] * 17 + site.point[0]].paint;
    expect(typeof paint).toBe("object");
    if (typeof paint === "object") expect(Math.sign(paint.temperature - 0.5)).toBe(Math.sign(Number(value)));
    expect(vortexCase.frame(state).marks.some(mark => mark.kind === "line" && mark.arrow)).toBe(true);
  }
  const periodicPlane = (slice: number) => faces(vortexCase.frame({ ...includeSection, time: 1, slice }).marks).map(mark => mark.paint);
  expect(periodicPlane(0)).toEqual(periodicPlane(16));
  expect(vortexCase.challenge.correct).toBe("b-then-both");
});
