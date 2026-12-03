import { expect, test } from "bun:test";
import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import { eeWr90Lab } from "./index";
import { cutoffGhz, envelopeRatio, fieldsAt, solveMode, te01CutoffGhz, WR90 } from "./model";

const benchmarks = [
  { mode: 1, frequency: 5.5, alpha: 74.825160, beta: 0, wavelengthMm: null, powerMw: 0, envelope: 0.223912 },
  { mode: 1, frequency: 10, alpha: 0, beta: 158.238256, wavelengthMm: 39.707119, powerMw: 1.163675, envelope: 1 },
  { mode: 2, frequency: 10, alpha: 177.819031, beta: 0, wavelengthMm: null, powerMw: 0, envelope: 0.028542 },
  { mode: 2, frequency: 14, alpha: 0, beta: 102.708468, wavelengthMm: 61.174949, powerMw: 0.539509, envelope: 1 },
] as const;

function expectRelative(actual: number, reference: number) {
  if (reference === 0) expect(actual).toBe(0);
  else expect(Math.abs(actual / reference - 1)).toBeLessThan(1e-4);
}

for (const row of benchmarks) {
  test(`WR-90 TE${row.mode}0 at ${row.frequency} GHz matches the analytical benchmark`, () => {
    const wave = solveMode(row.mode, row.frequency);
    expectRelative(wave.alpha, row.alpha);
    expectRelative(wave.beta, row.beta);
    expectRelative(wave.powerW * 1000, row.powerMw);
    expectRelative(envelopeRatio(wave, 0.02), row.envelope);
    if (row.wavelengthMm === null) expect(wave.wavelengthM).toBeNull();
    else expectRelative(wave.wavelengthM! * 1000, row.wavelengthMm);
  });
}

test("cutoff has zero axial power and transverse magnetic field", () => {
  expect(cutoffGhz(1)).toBeCloseTo(6.557140376, 9);
  expect(cutoffGhz(2)).toBeCloseTo(13.114280752, 9);
  expect(te01CutoffGhz).toBeCloseTo(14.753565846, 9);

  for (const mode of [1, 2] as const) {
    const cutoff = cutoffGhz(mode);
    const wave = solveMode(mode, cutoff);
    expect(wave.alpha).toBe(0);
    expect(wave.beta).toBe(0);
    expect(wave.powerW).toBe(0);
    expect(wave.wavelengthM).toBeNull();
    const x = WR90.a / (4 * mode);
    const phase = Math.PI / 4;
    const atInput = fieldsAt(wave, x, 0, phase);
    expect(Math.abs(atInput.hx)).toBe(0);
    expect(atInput.ey).toBeCloseTo(50, 10);
    expect(atInput.hz).toBeCloseTo(-WR90.peakE / (2 * WR90.c * WR90.mu0), 14);
    expect(fieldsAt(wave, x, WR90.length, phase)).toEqual(atInput);
    expect(solveMode(mode, cutoff - 1e-10).alpha).toBeGreaterThan(0);
    expect(solveMode(mode, cutoff + 1e-10).beta).toBeGreaterThan(0);
    expect(scene3dSpecSchema.parse(eeWr90Lab.buildBaselineSpec({ mode, freqGhz: cutoff }, phase)).surface).toBeDefined();
  }
});

test("the TE20 profile has a persistent center node and opposite lobes", () => {
  const wave = solveMode(2, 14);
  const z = 0.02;
  const phase = wave.beta * z;
  const first = fieldsAt(wave, WR90.a / 4, z, phase);
  const second = fieldsAt(wave, 3 * WR90.a / 4, z, phase);
  expect(first.ey).toBeCloseTo(WR90.peakE, 10);
  expect(second.ey).toBeCloseTo(-first.ey, 10);
  expect(first.hx).toBeCloseTo(-wave.beta * first.ey / (wave.omega * WR90.mu0), 14);
  for (const p of [0, phase, Math.PI]) {
    expect(Math.abs(fieldsAt(wave, WR90.a / 2, z, p).ey)).toBeLessThan(1e-10);
  }
});

test("the evanescent transverse magnetic field is in quadrature with E", () => {
  const wave = solveMode(1, 5.5);
  const x = WR90.a / 2;
  const z = 0.02;
  const amplitude = WR90.peakE * envelopeRatio(wave, z);
  expect(fieldsAt(wave, x, z, 0).ey).toBeCloseTo(amplitude, 10);
  expect(Math.abs(fieldsAt(wave, x, z, 0).hx)).toBe(0);
  const shifted = fieldsAt(wave, x, z, Math.PI / 2);
  expect(Math.abs(shifted.ey)).toBeLessThan(1e-10);
  expect(shifted.hx).toBeCloseTo(-wave.alpha * amplitude / (wave.omega * WR90.mu0), 14);
});

function expectFiniteGeometry(value: unknown): void {
  if (typeof value === "number") expect(Number.isFinite(value)).toBe(true);
  else if (value instanceof Float32Array) expect(value.every(Number.isFinite)).toBe(true);
  else if (value && typeof value === "object") Object.values(value).forEach(expectFiniteGeometry);
}

test("the campus scene and Phase 1 scene stay valid across both modes and regimes", async () => {
  for (const { mode, frequency, beta } of benchmarks) {
    const state = { ...eeWr90Lab.defaults, mode, freqGhz: frequency };
    const phase = 0.71;
    const scene = eeWr90Lab.sample(state, phase);
    expectFiniteGeometry(scene);
    const surface = scene.surfaces.find(({ id }) => id === "electric-surface")!;
    expect(surface.positions).toHaveLength(3 * surface.uCount * surface.vCount);
    expect(surface.scalars).toHaveLength(surface.uCount * surface.vCount);
    expect(surface.scalarRange).toEqual([-100, 100]);
    expect(surface.colormap).toBe("coolwarm");
    expect(surface.unlitScalar).toBe(true);
    const power = scene.vectorFields.find(({ id }) => id === "power-vectors");
    expect(Boolean(power)).toBe(beta > 0);
    power?.vectors.forEach(({ dir }) => expect(dir).toEqual([0, 0, 1]));
    expect(scene.vectorFields.some(({ id }) => id === "magnetic-vectors")).toBe(true);

    const { svg } = scene.linked2d;
    const spec = scene3dSpecSchema.parse(eeWr90Lab.buildBaselineSpec(state, phase));
    expect(spec.surface).toBeDefined();
    expect(spec.readouts?.some(({ label }) => label === "Daya aksial rata-rata")).toBe(true);
    expect(svg).not.toMatch(/NaN|Infinity/);
    const tags: string[] = [];
    await new HTMLRewriter().on("svg, polyline, circle", {
      element(element) { tags.push(element.tagName); },
    }).transform(new Response(svg)).text();
    expect(tags.filter((tag) => tag === "svg")).toHaveLength(1);
    expect(tags.filter((tag) => tag === "polyline")).toHaveLength(mode === 2 ? 3 : 2);
    expect(tags.filter((tag) => tag === "circle")).toHaveLength(mode === 2 ? 2 : 1);
  }
});

test("moving the probe updates the profile and the magnetic toggle preserves the electric field", () => {
  const state = { ...eeWr90Lab.defaults, mode: 2, freqGhz: 14 };
  const phase = 0.2;
  const input = eeWr90Lab.sample({ ...state, probeZmm: 0 }, phase);
  const output = eeWr90Lab.sample({ ...state, probeZmm: 120, showH: 0 }, phase);
  const profileIn = input.curves.find(({ id }) => id === "probe-profile")!;
  const profileOut = output.curves.find(({ id }) => id === "probe-profile")!;
  expect(profileOut.points[0][2] - profileIn.points[0][2]).toBeCloseTo(4.8, 12);
  expect(Math.abs(profileOut.points[(profileOut.points.length - 1) / 2][1])).toBeLessThan(1e-10);
  expect(profileOut.points[(profileOut.points.length - 1) / 4][1]).toBeCloseTo(
    -profileOut.points[3 * (profileOut.points.length - 1) / 4][1], 12,
  );
  expect(output.linked2d.svg).not.toBe(input.linked2d.svg);
  expect(output.vectorFields.map(({ id }) => id)).toEqual(["electric-vectors", "power-vectors"]);
  expect(output.vectorFields[0]).toEqual(input.vectorFields[0]);
});
