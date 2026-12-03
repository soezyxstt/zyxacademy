import { describe, expect, test } from "bun:test";
import { XMLValidator } from "fast-xml-parser";
import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import type { Vec3 } from "../../contract";
import { renderSvgFallback } from "../../engine/svg-fallback";
import { mathCurlDivLab as lab } from "./index";
import { defaults, fieldAt, sampleModel, streamlineAt, TAU, type CurlDivFrame } from "./model";

function numericalFlux({ center: [x0], radius, field }: CurlDivFrame) {
  const latitudeSteps = 32;
  const azimuthSteps = 64;
  let sum = 0;
  for (let i = 0; i < latitudeSteps; i++) {
    // Uniform steps in n_z and azimuth give equal-area spherical patches.
    const nz = -1 + 2 * (i + 0.5) / latitudeSteps;
    const xy = Math.sqrt(1 - nz * nz);
    for (let j = 0; j < azimuthSteps; j++) {
      const theta = TAU * (j + 0.5) / azimuthSteps;
      const nx = xy * Math.cos(theta);
      const ny = xy * Math.sin(theta);
      const [fx, fy, fz] = fieldAt(field, [x0 + radius * nx, radius * ny, radius * nz]);
      sum += fx * nx + fy * ny + fz * nz;
    }
  }
  return sum * 4 * Math.PI * radius ** 2 / (latitudeSteps * azimuthSteps);
}

function numericalCirculation({ center: [x0], radius, field }: CurlDivFrame) {
  const steps = 128;
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const theta = TAU * (i + 0.5) / steps;
    const sin = Math.sin(theta), cos = Math.cos(theta);
    const [fx, fy] = fieldAt(field, [x0 + radius * cos, radius * sin, 0]);
    sum += -fx * sin + fy * cos;
  }
  return sum * TAU * radius / steps;
}

describe("Curl and divergence of the campus fields", () => {
  test("pure curl has zero net flux and positive circulation", () => {
    const frame = sampleModel({ ...defaults, fieldType: 0 }, 1);
    expect(frame.divergence).toBe(0);
    expect(frame.flux).toBe(0);
    expect(frame.curlZ).toBe(2);
    expect(frame.circulation).toBeCloseTo(2 * Math.PI * frame.radius ** 2, 12);
    expect(numericalFlux(frame)).toBeCloseTo(0, 12);
    expect(numericalCirculation(frame)).toBeCloseTo(frame.circulation, 12);
  });

  test("pure divergence has zero curl and circulation, with the paddle fixed", () => {
    const frame = sampleModel({ ...defaults, fieldType: 1, probeR: 0.8 }, 12);
    expect(frame.divergence).toBe(3);
    expect(frame.flux).toBeCloseTo(4 * Math.PI * frame.radius ** 3, 12);
    expect(frame.curlZ).toBe(0);
    expect(frame.circulation).toBe(0);
    expect(frame.paddleAngle).toBe(0);
    expect(numericalFlux(frame)).toBeCloseTo(frame.flux, 12);
    expect(numericalCirculation(frame)).toBeCloseTo(0, 12);
  });

  test.each([-1.2, -0.6, 0, 0.6, 1.2])("shear at x₀=%s obeys both theorems", probeX => {
    const frame = sampleModel({ ...defaults, fieldType: 3, probeX, probeR: 0.8 }, 1);
    expect(fieldAt(frame.field, [probeX, 1, -2])).toEqual([0, probeX ** 2, 0]);
    expect(frame.divergence).toBe(0);
    expect(frame.flux).toBe(0);
    expect(frame.curlZ).toBe(2 * probeX);
    expect(frame.circulation).toBeCloseTo(2 * probeX * Math.PI * frame.radius ** 2, 12);
    expect(numericalFlux(frame)).toBeCloseTo(frame.flux, 12);
    expect(numericalCirculation(frame)).toBeCloseTo(frame.circulation, 12);
  });

  test("signed coefficients independently control a sink and reversed swirl", () => {
    const frame = sampleModel({ ...defaults, alpha: -0.4, beta: -0.7 }, 1);
    expect(frame.divergence).toBeCloseTo(-1.2, 12);
    expect(frame.curlZ).toBeCloseTo(-1.4, 12);
    expect(numericalFlux(frame)).toBeCloseTo(frame.flux, 12);
    expect(numericalCirculation(frame)).toBeCloseTo(frame.circulation, 12);
  });

  test("doubling the radius scales flux by eight and circulation by four", () => {
    const small = sampleModel({ ...defaults, probeR: 0.4 }, 0);
    const large = sampleModel({ ...defaults, probeR: 0.8 }, 0);
    expect(large.flux).toBeCloseTo(8 * small.flux, 12);
    expect(large.circulation).toBeCloseTo(4 * small.circulation, 12);
  });

  test.each([0, 1, 2, 3])("streamline motion differentiates to the field for preset %s", fieldType => {
    const { field } = sampleModel({ ...defaults, fieldType }, 0);
    const seed: Vec3 = [0.6, -0.8, 0.4];
    const dt = 1e-5;
    const before = streamlineAt(field, seed, -dt);
    const after = streamlineAt(field, seed, dt);
    fieldAt(field, seed).forEach((value, i) => {
      expect((after[i] - before[i]) / (2 * dt)).toBeCloseTo(value, 9);
    });
  });
});

describe("Campus scenes", () => {
  test.each([0, 1, 2, 3])("preset %s produces a finite scene and valid linked and baseline SVG data", fieldType => {
    for (const [probeX, probeR, phase] of [[0.6, 0.45, 0], [-1.2, 0.8, 45], [1.2, 0.3, 2.3]]) {
      const state = { ...defaults, fieldType, probeX, probeR };
      const scene = lab.sample(state, phase);
      expect(scene.vectorFields[0].vectors).toHaveLength(48);
      expect(new Set(scene.vectorFields[0].vectors.map(({ origin }) => origin[2])).size).toBe(3);
      expect(scene.colorbar?.colormap).toBe("viridis");
      expect(scene.solids.find(({ id }) => id === "gaussian-sphere")).toMatchObject({ center: [probeX, 0, 0], radius: probeR });
      expect(scene.curves.some(({ id }) => id === "flow-ribbon-0")).toBe(true);
      expect(JSON.stringify(scene)).not.toMatch(/null|NaN|Infinity|undefined/);
      expect(XMLValidator.validate(scene.linked2d.svg)).toBe(true);
      expect(scene.linked2d.title).toBe("Irisan XY pada z = 0");
      expect(scene.linked2d.svg).toContain("Curl sepanjang z");
      const spec = scene3dSpecSchema.parse(lab.buildBaselineSpec(state, phase));
      expect(spec.vectors!.length).toBeLessThanOrEqual(24);
      expect(spec.spheres).toHaveLength(1);
      expect(spec.readouts).toHaveLength(4);
    }
  });

  test("the wheel and signed circulation reverse for straight shear arrows", () => {
    const state = { ...defaults, fieldType: 3 };
    const wheelAngle = (probeX: number, phase: number) =>
      lab.sample({ ...state, probeX }, phase).solids.find(({ id }) => id === "paddle-0")!.rotation![2];
    const phase = TAU + 0.3;
    expect(wheelAngle(0.6, phase) - wheelAngle(0.6, phase - 0.1)).toBeCloseTo(0.06, 12);
    expect(wheelAngle(-0.6, phase) - wheelAngle(-0.6, phase - 0.1)).toBeCloseTo(-0.06, 12);

    const positive = lab.sample(state, phase);
    const negative = lab.sample({ ...state, probeX: -0.6 }, phase);
    expect(negative.vectorFields[0].vectors).toEqual(positive.vectorFields[0].vectors);
    expect(positive.vectorFields.find(({ id }) => id === "curl-axis")?.vectors[0].dir).toEqual([0, 0, 1]);
    expect(negative.vectorFields.find(({ id }) => id === "curl-axis")?.vectors[0].dir).toEqual([0, 0, -1]);
    expect(negative.angleArcs[0].angleRad).toBe(-positive.angleArcs[0].angleRad);
    expect(new Set(positive.vectorFields.find(({ id }) => id === "surface-flux")!.vectors.map(({ scalar }) => Math.sign(scalar!)))).toEqual(new Set([-1, 1]));
    expect(lab.sample(state, 0).curves[1].points).not.toEqual(positive.curves[1].points);
  });

  test("a zero field with hidden probes remains a valid baseline and the linked plot hides its loop", () => {
    const state = { ...defaults, alpha: 0, beta: 0, showProbes: 0 };
    const scene = lab.sample(state, 0);
    expect(scene.solids).toHaveLength(0);
    expect(scene.curves).toHaveLength(0);
    expect(scene.angleArcs).toHaveLength(0);
    expect(scene.vectorFields).toHaveLength(1);
    expect(scene.linked2d.svg).not.toContain(">Γ<");
    const spec = scene3dSpecSchema.parse(lab.buildBaselineSpec(state, 0));
    expect(spec.points).toHaveLength(1);

    const svg = renderSvgFallback(lab.sample(defaults, 0), lab.camera, { width: 640, height: 420 });
    expect(XMLValidator.validate(svg)).toBe(true);
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  });
});
