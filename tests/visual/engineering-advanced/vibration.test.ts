import { expect, test } from "bun:test";
import type { Mark, SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { norm, sub } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import { initialValues } from "./contract";
import {
  drivenChassis, localVertical, sensorResponse, vibrationLab, vibrationModel, vibrationModes, vibrationSites, vibrationSnapshot,
} from "./vibration";

test("unequal mounts couple heave and roll and give two mass-normal eigenmodes", () => {
  const { mass, inertia, stiffness: [a, b, d] } = vibrationModel;
  expect(b).toBeCloseTo(17_760);
  expect(vibrationModes.map(mode => mode.frequency.toFixed(3))).toEqual(["1.636", "2.807"]);

  for (const { eigenvalue, vector: [heave, roll] } of vibrationModes) {
    expect(a * heave + b * roll - eigenvalue * mass * heave).toBeCloseTo(0, 8);
    expect(b * heave + d * roll - eigenvalue * inertia * roll).toBeCloseTo(0, 8);
    expect(mass * heave ** 2 + inertia * roll ** 2).toBeCloseTo(1, 10);
  }
  const [{ vector: lower }, { vector: upper }] = vibrationModes;
  expect(mass * lower[0] * upper[0] + inertia * lower[1] * upper[1]).toBeCloseTo(0, 10);
  expect(-lower[0] / lower[1]).toBeGreaterThan(0.95);
  expect(-upper[0] / upper[1]).toBeCloseTo(-0.25146, 4);
});

test("modal superposition satisfies the coupled complex harmonic force balance at both sites", () => {
  const { mass, inertia, stiffness: [a, b, d], dampingTime, forcePeak } = vibrationModel;
  const stiffnessMatrix = [[a, b], [b, d]];
  const masses = [mass, inertia];
  for (const frequency of [0, 1, 1.64, 2.13, 2.81, 3.5]) {
    const omega = 2 * Math.PI * frequency;
    for (const lateral of [vibrationSites.P[1], vibrationSites.Q[1]]) {
      const response = drivenChassis(frequency, lateral);
      for (const [row, coefficients] of stiffnessMatrix.entries()) {
        let real = 0;
        let imaginary = 0;
        for (const [column, stiffness] of coefficients.entries()) {
          const realCoefficient = stiffness - (row === column ? masses[row] * omega ** 2 : 0);
          const imaginaryCoefficient = omega * dampingTime * stiffness;
          real += realCoefficient * response[column].real - imaginaryCoefficient * response[column].imaginary;
          imaginary += realCoefficient * response[column].imaginary + imaginaryCoefficient * response[column].real;
        }
        expect(real).toBeCloseTo(forcePeak * (row === 0 ? 1 : lateral), 8);
        expect(imaginary).toBeCloseTo(0, 8);
      }
    }
  }
});

test("drive at pad Q gives sensor B a damped antiresonance near 1.81 Hz", () => {
  const { mass, inertia, stiffness: [kHeave, kCoupling, kRoll], dampingTime, forcePeak } = vibrationModel;
  const pad = vibrationSites.Q[1];
  const sensor = vibrationSites.B[1];
  const responseAt = (frequency: number) => sensorResponse(drivenChassis(frequency, pad), sensor);
  const amplitude = (frequency: number) => {
    const { real, imaginary } = responseAt(frequency);
    return Math.hypot(real, imaginary);
  };

  // Cramer's rule for the two coupled coordinates, evaluated directly as a transfer to the sensor.
  function directTransfer(frequency: number) {
    const omega = 2 * Math.PI * frequency;
    const damping = omega * dampingTime;
    const a = kHeave - mass * omega ** 2;
    const d = kRoll - inertia * omega ** 2;
    const determinantReal = a * d - kCoupling ** 2 + damping ** 2 * (kCoupling ** 2 - kHeave * kRoll);
    const determinantImaginary = damping * (a * kRoll + d * kHeave - 2 * kCoupling ** 2);
    const numeratorReal = forcePeak * (d + pad * sensor * a - (pad + sensor) * kCoupling);
    const numeratorImaginary = damping * forcePeak * (kRoll + pad * sensor * kHeave - (pad + sensor) * kCoupling);
    const denominator = determinantReal ** 2 + determinantImaginary ** 2;
    return {
      real: (numeratorReal * determinantReal + numeratorImaginary * determinantImaginary) / denominator,
      imaginary: (numeratorImaginary * determinantReal - numeratorReal * determinantImaginary) / denominator,
    };
  }

  const sweep = Array.from({ length: 25 }, (_, index) => (170 + index) / 100);
  const minimum = sweep.reduce((best, frequency) => amplitude(frequency) < amplitude(best) ? frequency : best);
  expect(minimum).toBe(1.81);
  expect(amplitude(minimum) * 1000).toBeCloseTo(0.325, 3);
  expect(amplitude(minimum)).toBeLessThan(amplitude(1.80));
  expect(amplitude(minimum)).toBeLessThan(amplitude(1.82));

  for (const frequency of [1.76, minimum, 1.86]) {
    const measured = responseAt(frequency);
    const direct = directTransfer(frequency);
    expect(measured.real).toBeCloseTo(direct.real, 10);
    expect(measured.imaginary).toBeCloseTo(direct.imaginary, 10);
  }
  const phase = (frequency: number) => {
    const { real, imaginary } = responseAt(frequency);
    return Math.atan2(imaginary, real) * 180 / Math.PI;
  };
  expect(phase(1.86) - phase(1.76)).toBeGreaterThan(60);
});

test("the candidate near the upper node weakens excitation and the opposite corners reverse relative motion", () => {
  const [{ vector: lower }, { vector: upper, frequency }] = vibrationModes;
  const modalMotion = ([a, b]: [number, number]) => localVertical([a, b], vibrationSites.A[1]) * localVertical([a, b], vibrationSites.B[1]);
  expect(modalMotion(lower)).toBeGreaterThan(0);
  expect(modalMotion(upper)).toBeLessThan(0);
  expect(Math.abs(localVertical(upper, vibrationSites.P[1]))).toBeLessThan(0.01 * Math.abs(localVertical(upper, vibrationSites.Q[1])));

  const sensorB = (driveFrequency: number, pad: "P" | "Q") => {
    const { real, imaginary } = sensorResponse(drivenChassis(driveFrequency, vibrationSites[pad][1]), vibrationSites.B[1]);
    return Math.hypot(real, imaginary);
  };
  expect(sensorB(frequency, "Q") / sensorB(frequency, "P")).toBeGreaterThan(25);
  expect(sensorB(frequency, "Q") / sensorB(3.5, "Q")).toBeGreaterThan(3);
  expect(vibrationLab.challenge.correct).toBe("p-opposite");
});

test("the 3D frame keeps the foundations fixed and moves the plate and spring seats with phase", () => {
  const values = initialValues(vibrationLab);
  const before = vibrationLab.frame(values);
  const halfCycle = vibrationLab.frame({ ...values, phase: 180 });
  const springs = (frame: SceneFrame) => frame.marks.filter((mark): mark is Extract<Mark, { kind: "line" }> =>
    mark.kind === "line" && mark.width === 1.8);
  const sensors = (frame: SceneFrame) => frame.marks.filter((mark): mark is Extract<Mark, { kind: "ball" }> =>
    mark.kind === "ball" && mark.paint === "secondary");
  const forceArrow = (frame: SceneFrame) => frame.marks.find((mark): mark is Extract<Mark, { kind: "line" }> =>
    mark.kind === "line" && mark.paint === "error" && mark.arrow === true);
  const deck = (frame: SceneFrame) => frame.marks.find((mark): mark is Extract<Mark, { kind: "face" }> =>
    mark.kind === "face" && mark.paint === "primary")!;
  const [leftSpring, rightSpring] = springs(before);
  const [leftHalf, rightHalf] = springs(halfCycle);
  expect(leftSpring.points[0]).toEqual(leftHalf.points[0]);
  expect(rightSpring.points[0]).toEqual(rightHalf.points[0]);
  expect(leftSpring.points.at(-1)![1]).toBeLessThan(leftHalf.points.at(-1)![1]);
  expect(rightSpring.points.at(-1)![1]).toBeGreaterThan(rightHalf.points.at(-1)![1]);
  const [sensorA, sensorB] = sensors(before);
  const [sensorAHalf, sensorBHalf] = sensors(halfCycle);
  expect(sensorA.center[1]).toBeLessThan(sensorAHalf.center[1]);
  expect(sensorB.center[1]).toBeGreaterThan(sensorBHalf.center[1]);

  const [a, b, c, d] = deck(before).points;
  const [e, f, g, h] = deck(halfCycle).points;
  expect(norm(sub(a, b))).toBeCloseTo(norm(sub(e, f)), 10);
  expect(norm(sub(c, d))).toBeCloseTo(norm(sub(g, h)), 10);
  expect(norm(sub(b, c))).toBeCloseTo(norm(sub(f, g)), 10);
  expect(norm(sub(d, a))).toBeCloseTo(norm(sub(h, e)), 10);
  expect(vibrationLab.readouts({ ...values, scale: 1 })).toEqual(vibrationLab.readouts(values));

  expect(forceArrow(before)).toBeUndefined();
  expect(forceArrow(vibrationLab.frame({ ...values, view: 0, phase: 90 }))).toBeUndefined();
  const [upTail, upTip] = forceArrow(vibrationLab.frame({ ...values, view: 0, forceSite: 1 }))!.points;
  const [downTail, downTip] = forceArrow(vibrationLab.frame({ ...values, view: 0, forceSite: 0, phase: 180 }))!.points;
  expect(upTail[0]).toBe(vibrationSites.Q[0]);
  expect(downTail[0]).toBe(vibrationSites.P[0]);
  expect(upTip[1]).toBeGreaterThan(upTail[1]);
  expect(downTip[1]).toBeLessThan(downTail[1]);
  for (const component of vibrationSnapshot({ ...values, phase: 90 })) expect(component).toBeCloseTo(0, 10);
});
