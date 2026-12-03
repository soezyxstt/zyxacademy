import { describe, expect, test } from "bun:test";
import type { Vec3 } from "../../lib/assessment-ui-sdk/scene-3d-model";
import { initialValues } from "../visual/engineering-advanced/contract";
import {
  bathCelsius, heatBoxMetres, heatLab, heatSolution, probeA, probeB, volumetricHeatCapacity,
} from "../visual/engineering-advanced/heat";

const axes = [0, 1, 2] as const;
const interior: Vec3[] = [[0.028, 0.034, 0.019], [0.074, 0.059, 0.057], [0.039, 0.071, 0.047]];

function displace(point: Vec3, axis: number, distance: number): Vec3 {
  const next: Vec3 = [...point];
  next[axis] += distance;
  return next;
}

describe("advanced transient heat conduction", () => {
  test("produces the same initial field in either material and reverses the probe ordering under the counterfactual", () => {
    for (const material of [0, 1]) {
      const { temperature } = heatSolution(0, material);
      expect(temperature(probeA)).toBeCloseTo(70.15051971, 6);
      expect(temperature(probeB)).toBeCloseTo(62.63662667, 6);
      expect(temperature([0.048, 0.033, 0.034])).toBeGreaterThan(temperature([0.048, 0.05, 0.034]) + 4);
      expect(temperature([0.048, 0.067, 0.034])).toBeGreaterThan(temperature([0.048, 0.05, 0.034]) + 2);
    }
    const original = heatSolution(30, 0);
    const swapped = heatSolution(30, 1);
    expect(original.temperature(probeA)).toBeCloseTo(44.63030171, 6);
    expect(original.temperature(probeB)).toBeCloseTo(49.42579792, 6);
    expect(swapped.temperature(probeA)).toBeCloseTo(42.59008784, 6);
    expect(swapped.temperature(probeB)).toBeCloseTo(33.01054268, 6);
    expect(heatLab.challenge.correct).toBe("B-then-A");
  });

  test("holds the six faces at 20 °C and tends to the bath everywhere", () => {
    for (const material of [0, 1]) {
      for (const time of [0, 30, 120]) {
        const { temperature, flux } = heatSolution(time, material);
        for (const point of interior) {
          for (const normal of axes) {
            for (const side of [0, 1]) {
              const boundary: Vec3 = [...point];
              boundary[normal] = side * heatBoxMetres[normal];
              expect(temperature(boundary)).toBeCloseTo(bathCelsius, 10);
              const heatFlux = flux(boundary);
              expect((side ? 1 : -1) * heatFlux[normal]).toBeGreaterThan(0);
              for (const tangent of axes.filter(axis => axis !== normal)) expect(heatFlux[tangent]).toBeCloseTo(0, 8);
            }
          }
        }
      }
      for (const point of interior) expect(heatSolution(2400, material).temperature(point)).toBeCloseTo(bathCelsius, 10);
    }
  });

  test("keeps the entire sampled field within the initial temperature bounds as both materials cool", () => {
    const sampleRange = (time: number, material: number, steps: number) => {
      const { temperature } = heatSolution(time, material);
      const [dx, dy, dz] = heatBoxMetres.map(length => length / steps);
      let minimum = Infinity, maximum = -Infinity;
      for (let i = 0; i <= steps; i++) {
        for (let j = 0; j <= steps; j++) {
          for (let k = 0; k <= steps; k++) {
            const value = temperature([i * dx, j * dy, k * dz]);
            minimum = Math.min(minimum, value);
            maximum = Math.max(maximum, value);
          }
        }
      }
      return { minimum, maximum };
    };

    for (const material of [0, 1]) {
      const initial = sampleRange(0, material, 48);
      expect(initial.maximum).toBeGreaterThan(125.75);
      expect(initial.maximum).toBeLessThan(125.86);
      // The spatial grid uses 12 subdivisions per axis and samples each slider time.
      for (let time = 1; time <= 120; time++) {
        const sampled = sampleRange(time, material, 12);
        expect(sampled.minimum).toBeGreaterThanOrEqual(bathCelsius - 1e-10);
        expect(sampled.maximum).toBeLessThanOrEqual(initial.maximum + 1e-10);
      }
      const sliderEnd = sampleRange(120, material, 48);
      expect(sliderEnd.maximum).toBeCloseTo(material === 0 ? 31.37 : 22.20, 1);
      const late = sampleRange(600, material, 24);
      expect(late.maximum - bathCelsius).toBeLessThan(material === 0 ? 0.0014 : 0.000001);
    }
  });

  test("matches the independent finite-difference temperature gradient and converges to local heat balance", () => {
    const gradientStep = 1e-7; // m
    for (const material of [0, 1]) {
      const { temperature, flux, conductivity } = heatSolution(18, material);
      for (const point of interior) {
        for (const axis of axes) {
          const gradient = (temperature(displace(point, axis, gradientStep)) - temperature(displace(point, axis, -gradientStep))) / (2 * gradientStep);
          expect(Math.abs(flux(point)[axis] + conductivity[axis] * gradient)).toBeLessThan(4e-5);
        }
      }
    }
    const maxResidual = (step: number) => Math.max(...[0, 1].flatMap(material => [8, 26, 55].flatMap(time => {
      const local = heatSolution(time, material);
      const after = heatSolution(time + step, material);
      const before = heatSolution(time - step, material);
      const spatialStep = step * 0.003; // m, scaled with the time refinement
      return interior.map(point => {
        const rate = (after.temperature(point) - before.temperature(point)) / (2 * step);
        const divergence = axes.reduce<number>((sum, axis) => sum + (
          local.flux(displace(point, axis, spatialStep))[axis] - local.flux(displace(point, axis, -spatialStep))[axis]
        ) / (2 * spatialStep), 0);
        return Math.abs(rate + divergence / volumetricHeatCapacity); // K/s
      });
    })));
    const coarse = maxResidual(1);
    const fine = maxResidual(0.5);
    const finer = maxResidual(0.25);
    expect(coarse).toBeGreaterThan(3.8 * fine);
    expect(fine).toBeGreaterThan(3.8 * finer);
    expect(finer).toBeLessThan(0.005);
  });

  test("conserves energy using heat flux integrated independently over all six faces", () => {
    const time = 20;
    const material = 0;
    const solution = heatSolution(time, material);
    const integrateFaces = (count: number) => {
      let watts = 0;
      for (const normal of axes) {
        const [u, v] = axes.filter(axis => axis !== normal);
        const du = heatBoxMetres[u] / count, dv = heatBoxMetres[v] / count;
        for (const side of [0, 1]) {
          for (let i = 0; i < count; i++) {
            for (let j = 0; j < count; j++) {
              const point: Vec3 = [0, 0, 0];
              point[normal] = side * heatBoxMetres[normal];
              point[u] = (i + 0.5) * du;
              point[v] = (j + 0.5) * dv;
              watts += (side ? 1 : -1) * solution.flux(point)[normal] * du * dv;
            }
          }
        }
      }
      return watts;
    };
    const step = 0.01;
    const loss = (heatSolution(time - step, material).excessJoules - heatSolution(time + step, material).excessJoules) / (2 * step);
    expect(loss).toBeCloseTo(solution.outwardWatts, 4);
    expect(solution.excessJoules).toBeGreaterThan(30_000);
    expect(solution.outwardWatts).toBeGreaterThan(800);
    const coarseError = Math.abs(integrateFaces(8) - loss);
    const fineError = Math.abs(integrateFaces(16) - loss);
    expect(coarseError).toBeGreaterThan(3.8 * fineError);
    expect(Math.abs(integrateFaces(32) - loss) / loss).toBeLessThan(0.001);
  });

  test("renders a movable physical cut with calibrated three-dimensional flux arrows and probe readouts", () => {
    const defaults = initialValues(heatLab);
    for (const axis of axes) {
      const frame = heatLab.frame({ ...defaults, axis, slice: 25 });
      const coordinate = -heatBoxMetres[axis] * 10;
      const faces = frame.marks.filter(mark => mark.kind === "face");
      expect(faces.length).toBe(16 ** 2);
      expect(faces.every(mark => mark.points.every(point => Math.abs(point[axis] - coordinate) < 1e-8))).toBe(true);
    }

    const frame = heatLab.frame({ ...defaults, overlay: 1 });
    const arrows = frame.marks.filter(mark => mark.kind === "line" && mark.width === 1.8);
    expect(arrows.length).toBeGreaterThan(6);
    expect(arrows.some(mark => mark.kind === "line" && Math.abs(mark.points[1][2] - mark.points[0][2]) > 0.01)).toBe(true);
    for (const arrow of arrows) {
      if (arrow.kind !== "line") throw new Error("Expected flux arrow line");
      const [start, tip] = arrow.points;
      const point = start.map((value, axis) => value / 40 + heatBoxMetres[axis] / 2) as Vec3;
      const flux = heatSolution(0, 0).flux(point);
      for (const axis of axes) expect((tip[axis] - start[axis]) / 40 * 4e6).toBeCloseTo(flux[axis], 7);
    }

    expect(heatLab.readouts(defaults).find(reading => reading.label === "Probe A")?.value).toBe("Slice at 75% (6.0 cm)");
    expect(heatLab.readouts({ ...defaults, time: 30, slice: 75 }).find(reading => reading.label === "Probe A")?.value).toBe("44.63 °C");
    expect(heatLab.readouts({ ...defaults, time: 30, slice: 25 }).find(reading => reading.label === "Probe B")?.value).toBe("49.43 °C");
    expect(heatLab.readouts({ ...defaults, time: 30, slice: 75, material: 1 }).find(reading => reading.label === "Probe A")?.value).toBe("42.59 °C");
  });
});
