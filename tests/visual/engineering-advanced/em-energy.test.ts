import { expect, test } from "bun:test";
import type { Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import { fieldAt } from "./em";

const c = 299792458; // m/s
const epsilon0 = 8.8541878188e-12; // F/m
const mu0 = 1 / (epsilon0 * c ** 2); // H/m
const fluxTolerance = 5e-9; // W/m², including rounding of the vacuum constants

function energyAndFlux({ electric, magnetic }: ReturnType<typeof fieldAt>) {
  // Convert the model's normalized E and cB into V/m and tesla.
  const [ex, ey, ez] = electric.map(value => 30 * value);
  const [bx, by, bz] = magnetic.map(value => 30 * value / c);
  return {
    density: (epsilon0 * (ex ** 2 + ey ** 2 + ez ** 2) + (bx ** 2 + by ** 2 + bz ** 2) / mu0) / 2,
    flux: [(ey * bz - ez * by) / mu0, (ez * bx - ex * bz) / mu0, (ex * by - ey * bx) / mu0],
  };
}

test("instantaneous Poynting flux agrees with SI fields and stays within the vacuum energy bound", () => {
  const axis = [-0.55, 0, 0.55];
  const points: Vec3[] = [
    ...axis.flatMap(x => axis.flatMap(y => axis.map((z): Vec3 => [x, y, z]))),
    [-0.35, 0.15, 0.30], [0.35, 0.15, 0.30],
  ];
  let minSlack = Infinity;
  let maxFluxError = 0;
  for (const point of points) {
    for (let phase = 0; phase <= 360; phase += 30) {
      for (const polarization of [0, 15, 30, 45]) {
        for (let step = -32; step <= 64; step++) {
          const field = fieldAt(point, step / 32, { phase, polarization });
          const { density, flux } = energyAndFlux(field);
          const [sx, sy, sz] = field.flux;
          minSlack = Math.min(minSlack, c * density - Math.hypot(sx, sy, sz));
          maxFluxError = Math.max(maxFluxError, Math.hypot(sx - flux[0], sy - flux[1], sz - flux[2]));
        }
      }
    }
  }
  expect(minSlack).toBeGreaterThanOrEqual(-fluxTolerance);
  expect(maxFluxError).toBeLessThan(fluxTolerance);
});

test("isolated plane waves reach the energy bound, including circular polarization", () => {
  const point: Vec3 = [0, 0, 0];
  // Linear wave B is nodal at t = 0 with a 90° phase. Wave A is nodal at t = 1/4.
  const cases = [
    { time: 0, phase: 90, polarization: 0, electricMagnitude: 30, direction: [1, 2, 2] },
    { time: 0.25, phase: 90, polarization: 0, electricMagnitude: 25.5, direction: [-2, 2, 1] },
    ...[0, 45, 90, 135, 180, 225, 270, 315].map(phase => ({
      time: 0.25, phase, polarization: 45, electricMagnitude: 25.5 / Math.SQRT2, direction: [-2, 2, 1],
    })),
  ];
  for (const { time, phase, polarization, electricMagnitude, direction } of cases) {
    const field = fieldAt(point, time, { phase, polarization });
    const { density } = energyAndFlux(field);
    const expectedDensity = epsilon0 * electricMagnitude ** 2;
    expect(Math.abs(c * (density - expectedDensity))).toBeLessThan(fluxTolerance);
    const expectedFlux = direction.map(value => c * expectedDensity * value / 3);
    expect(Math.hypot(...field.flux.map((value, i) => value - expectedFlux[i]))).toBeLessThan(fluxTolerance);
  }
});

test("a shared node carries zero energy and oblique overlap can carry flux below the bound", () => {
  const point: Vec3 = [0, 0, 0];
  const linear = { phase: 0, polarization: 0 };
  const node = fieldAt(point, 0.25, linear);
  expect(c * energyAndFlux(node).density).toBeLessThan(1e-28);
  expect(Math.hypot(...node.flux)).toBeLessThan(1e-28);

  const overlap = fieldAt(point, 0, linear);
  expect(c * energyAndFlux(overlap).density - Math.hypot(...overlap.flux)).toBeGreaterThan(0.1);
});
