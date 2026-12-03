import { expect, test } from "bun:test";
import { add, dot, mul, norm, sub, type Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import { detectorFluxComponents, detectorNormal, emChallengeSettings, emLab, fieldAt, meanFluxAt } from "./em";

const e = 1e-6;
const settings = { phase: 132, polarization: 23 };
type Kind = "electric" | "magnetic";

function derivatives(point: Vec3, time: number, kind: Kind) {
  const spatial = ([0, 1, 2] as const).map(index => {
    const step: Vec3 = [0, 0, 0];
    step[index] = e;
    return mul(sub(fieldAt(add(point, step), time, settings)[kind], fieldAt(sub(point, step), time, settings)[kind]), 1 / (2 * e));
  });
  const [dx, dy, dz] = spatial;
  const divergence = dx[0] + dy[1] + dz[2];
  const curl: Vec3 = [dy[2] - dz[1], dz[0] - dx[2], dx[1] - dy[0]];
  const timeDerivative = mul(sub(fieldAt(point, time + e, settings)[kind], fieldAt(point, time - e, settings)[kind]), 1 / (2 * e));
  return { divergence, curl, timeDerivative };
}

test("source-free Maxwell equations hold through the oblique, elliptically polarized overlap", () => {
  for (const point of [[-0.35, 0.15, 0.30], [0.23, -0.14, 0.4], [-0.48, -0.11, -0.32]] satisfies Vec3[]) {
    const electric = derivatives(point, 0.31, "electric");
    const magnetic = derivatives(point, 0.31, "magnetic");
    // At wavelength 1 m and time in periods, normalizing B by Eref/c gives unit wave speed.
    expect(Math.abs(electric.divergence)).toBeLessThan(1e-8);
    expect(Math.abs(magnetic.divergence)).toBeLessThan(1e-8);
    expect(norm(add(electric.curl, magnetic.timeDerivative))).toBeLessThan(1e-8);
    expect(norm(sub(magnetic.curl, electric.timeDerivative))).toBeLessThan(1e-8);
  }
});

test("the phasor mean retains coherent interference and agrees with cycle quadrature", () => {
  const point: Vec3 = [0.35, 0.15, 0.30];
  let quadrature: Vec3 = [0, 0, 0];
  for (let i = 0; i < 256; i++) quadrature = add(quadrature, fieldAt(point, (i + 0.5) / 256, settings).flux);
  expect(norm(sub(mul(quadrature, 1 / 256), meanFluxAt(point, settings)))).toBeLessThan(1e-11);
  expect(norm(sub(meanFluxAt(point, settings), meanFluxAt(point, { ...settings, phase: 312 })))).toBeGreaterThan(0.4);
});

test("the oblique detector distinguishes snapshot and mean directions only at port A", () => {
  const { slice, time } = emChallengeSettings;
  const normalFlux = (x: number) => {
    const location: Vec3 = [x, 0.15, slice];
    return [dot(fieldAt(location, time, emChallengeSettings).flux, detectorNormal),
      dot(meanFluxAt(location, emChallengeSettings), detectorNormal)];
  };
  const a = normalFlux(-0.35);
  const b = normalFlux(0.35);
  expect(a[0]).toBeCloseTo(-0.396, 3);
  expect(a[1]).toBeCloseTo(0.474, 3);
  expect(b[0]).toBeCloseTo(2.228, 3);
  expect(b[1]).toBeCloseTo(1.437, 3);
  expect(emLab.challenge.correct).toBe("only-a");
});

test("a grazing snapshot reverses its normal flux while total flux and cycle mean stay nonzero", () => {
  const point: Vec3 = [-0.35, 0.15, 0.30];
  const grazingTime = 0.25570578590121;
  const normalFlux = (time: number) => {
    const { electric: [ex, ey, ez], magnetic: [bx, by, bz] } = fieldAt(point, time, emChallengeSettings);
    // E and B are normalized by 30 V/m and (30 V/m)/c. Convert E × B to W/m².
    const watts = 30 ** 2 / 376.730313668;
    const sx = watts * (ey * bz - ez * by);
    const sy = watts * (ez * bx - ex * bz);
    const sz = watts * (ex * by - ey * bx);
    return { normal: (sx + 2 * sy - sz) / Math.sqrt(6), magnitude: Math.hypot(sx, sy, sz) };
  };

  for (const [time, expectedSign] of [
    [0.25, 1],
    [grazingTime - 1e-5, 1],
    [grazingTime, 0],
    [grazingTime + 1e-5, -1],
    [0.30, -1],
  ]) {
    const reference = normalFlux(time);
    const [snapshot, mean] = detectorFluxComponents({ ...emChallengeSettings, time, port: 0 });
    expect(snapshot).toBeCloseTo(reference.normal, 12);
    expect(reference.magnitude).toBeGreaterThan(1.6);
    expect(mean).toBeCloseTo(0.47401309383610446, 12);
    if (expectedSign === 0) expect(Math.abs(snapshot)).toBeLessThan(1e-12);
    else expect(snapshot * expectedSign).toBeGreaterThan(9e-5);
  }
});
