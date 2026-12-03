import { describe, expect, test } from "bun:test";
import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import { ms3104TorsionLab as lab } from "./index";
import { SHAFT_LENGTH, SHAFT_RADIUS, radialPoint, shaftX, solveTorsion } from "./model";

describe("MS3104 torsion physics", () => {
  test("matches the ITB elastic mode and signed exam torque", () => {
    const result = solveTorsion({ ...lab.defaults, ampRad: 0.1 }, 0);
    expect(result.omega).toBeCloseTo(Math.sqrt(6), 12);
    expect(result.omega).toBeCloseTo(2.449490, 6);
    expect(result.frequency).toBeCloseTo(0.3898484, 7);
    expect(result.modeRatio).toBe(-0.5);
    expect(result.theta1).toBeCloseTo(0.1, 12);
    expect(result.theta2).toBeCloseTo(-0.05, 12);
    expect(result.nodeS).toBeCloseTo(2 * SHAFT_LENGTH / 3, 12);
    expect(result.nodeS).toBeCloseTo(0.533333, 6);
    expect(result.torque).toBeCloseTo(-0.6, 12);
    expect(Math.abs(result.torque)).toBeCloseTo(0.6, 12);
  });

  test("the elastic node stays still as phase and inertia change", () => {
    for (let jRatio = 0.5; jRatio <= 3; jRatio += 0.25) {
      const state = { ...lab.defaults, jRatio };
      for (let i = 0; i < 48; i++) {
        const result = solveTorsion(state, i * Math.PI / 24);
        expect(result.nodeS).toBeCloseTo(SHAFT_LENGTH * jRatio / (1 + jRatio), 12);
        expect(Math.abs(result.thetaAt(result.nodeS!))).toBeLessThan(1e-12);
        expect(result.thetaAt(0)).toBe(result.theta1);
        expect(result.thetaAt(SHAFT_LENGTH)).toBeCloseTo(result.theta2, 12);
        expect(result.theta1 + jRatio * result.theta2).toBeCloseTo(0, 12);
      }
    }
  });

  test("the rigid mode holds its initial angle everywhere with zero torque at every phase", () => {
    const state = { ...lab.defaults, mode: 0, probeS: 0.37, ampRad: 0.4 };
    for (const phase of [0, Math.PI / 2, Math.PI]) {
      const result = solveTorsion(state, phase);
      expect(result.omega).toBe(0);
      expect(result.frequency).toBe(0);
      expect(result.modeRatio).toBe(1);
      expect(result.nodeS).toBeNull();
      expect(result.torque).toBe(0);
      expect(result.theta1).toBe(state.ampRad);
      expect(result.theta2).toBe(state.ampRad);
      for (const s of [0, state.probeS, SHAFT_LENGTH]) {
        expect(result.thetaAt(s)).toBe(state.ampRad);
      }
      expect(result.probeTheta).toBe(state.ampRad);
    }
  });
});

describe("MS3104 campus scene", () => {
  test("samples finite geometry and a linked SVG at control limits in both modes", () => {
    for (const mode of [0, 1]) {
      for (const jRatio of [0.5, 3]) {
        for (const probeS of [0, 0.53, SHAFT_LENGTH]) {
          const scene = lab.sample({ mode, jRatio, probeS, ampRad: 0.6 }, Math.PI / 3);
          const encoded = JSON.stringify(scene, (_key, value: unknown) => {
            if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Non-finite scene value");
            return value;
          });
          expect(encoded).not.toMatch(/NaN|Infinity/);
          expect(scene.solids.length).toBeGreaterThan(0);
          expect(scene.curves.length).toBeGreaterThan(0);
          expect(scene.angleArcs.length).toBeGreaterThan(0);
          expect(scene.coordFrames.length).toBeGreaterThan(0);
          expect(scene.labels.length).toBeGreaterThan(0);
          expect(scene.readouts.length).toBeGreaterThan(0);
          expect(scene.linked2d.svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*>[\s\S]+<\/svg>$/);
          expect(scene.linked2d.svg).toContain('stroke-dasharray="5 4"');
          expect(scene.linked2d.svg.includes(">Simpul<")).toBe(mode === 1);
        }
      }
    }
  });

  test("the painted line follows shaft twist and the probe marks the node", () => {
    const result = solveTorsion(lab.defaults, 0);
    const scene = lab.sample(lab.defaults, 0);
    const stripe = scene.curves.find(curve => curve.id === "painted-stripe")!;
    for (const [i, point] of stripe.points.entries()) {
      const s = SHAFT_LENGTH * (i / (stripe.points.length - 1));
      const expected = radialPoint(shaftX(s), SHAFT_RADIUS + 0.008, result.thetaAt(s));
      point.forEach((coordinate, dimension) => expect(coordinate).toBeCloseTo(expected[dimension], 12));
    }
    expect(scene.angleArcs.find(arc => arc.id === "j1-twist-arc")?.angleRad).toBeGreaterThan(0);
    expect(scene.angleArcs.find(arc => arc.id === "j2-twist-arc")?.angleRad).toBeLessThan(0);
    expect(scene.angleArcs.find(arc => arc.id === "probe-twist-arc")?.angleRad).toBe(result.probeTheta);
    expect(scene.solids.find(solid => solid.id === "probe-collar")).toMatchObject({ center: [shaftX(result.probeS), 0, 0] });
    expect(scene.solids.find(solid => solid.id === "node-ring")).toMatchObject({ center: [shaftX(result.nodeS!), 0, 0] });
    expect(lab.sample({ ...lab.defaults, mode: 0 }, 0).solids.some(solid => solid.id === "node-ring")).toBe(false);
    expect(lab.sample({ ...lab.defaults, probeS: 0.4 }, 0).solids.some(solid => solid.id === "node-ring")).toBe(false);
  });

  test("both modes validate as Phase 1 SVG scenes at multiple phases", () => {
    for (const mode of [0, 1]) {
      for (const phase of [0, Math.PI / 2, Math.PI]) {
        const spec = scene3dSpecSchema.parse(lab.buildBaselineSpec({ ...lab.defaults, mode }, phase));
        expect(spec.objects?.filter(object => object.type === "cylinder")).toHaveLength(3);
        expect(spec.segments?.length).toBeGreaterThan(0);
        expect(spec.readouts?.some(readout => readout.label === "Simpul dari cakram 1")).toBe(mode === 1);
      }
    }
  });
});
