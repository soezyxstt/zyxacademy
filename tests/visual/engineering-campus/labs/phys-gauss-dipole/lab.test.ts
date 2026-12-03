import { describe, expect, test } from "bun:test";
import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import { physGaussDipoleLab as lab } from "./index";
import { CHARGE_C, CHARGE_RADIUS, electricField, EPSILON_0, HALF_SEPARATION, solveGauss } from "./model";

describe("FI1201 Gauss flux", () => {
  test("starts with just the positive charge inside", () => {
    const result = solveGauss(lab.defaults);
    expect(result.enclosedCharge).toBe(CHARGE_C);
    expect(result.flux?.exact).toBe(CHARGE_C / EPSILON_0);
    expect(result.flux?.exact).toBeCloseTo(225.8818, 4);
    expect(result.flux?.numerical).toBeCloseTo(225.8818, 4);
  });

  test.each([1.1, 0.4])("dipole flux cancels at centered radius %f", (gaussR) => {
    const result = solveGauss({ ...lab.defaults, gaussX: 0, gaussR });
    expect(result.enclosedCharge).toBe(0);
    expect(result.flux?.exact).toBe(0);
    expect(result.flux?.numerical).toBeCloseTo(0, 8);
    expect(result.flux?.outward).toBeGreaterThan(0);
    expect(result.flux?.inward).toBeLessThan(0);
    expect(result.flux?.outward).toBeCloseTo(-result.flux!.inward, 8);
    const field = electricField([gaussR, 0, 0], result.charges);
    expect(Math.hypot(...field!)).toBeGreaterThan(0);
  });

  test("adds the charges when both have the same sign", () => {
    const result = solveGauss({ ...lab.defaults, gaussX: 0, gaussR: 1.1, q2Sign: 1 });
    expect(result.enclosedCharge).toBe(2 * CHARGE_C);
    expect(result.flux?.exact).toBeCloseTo(451.7636, 4);
    expect(result.flux?.numerical).toBeCloseTo(451.7636, 4);
    expect(result.flux?.inward).toBe(0);
  });

  test("preserves the sign for a single enclosed negative charge", () => {
    const result = solveGauss({ ...lab.defaults, gaussX: 0.8 });
    expect(result.enclosedCharge).toBe(-CHARGE_C);
    expect(result.flux?.exact).toBeCloseTo(-225.8818, 4);
    expect(result.flux?.numerical).toBeCloseTo(-225.8818, 4);
  });

  test("flags point contact and resolves the flux jump one step away", () => {
    const state = { ...lab.defaults, gaussX: -0.1 };
    const contact = solveGauss({ ...state, gaussR: 0.7 });
    expect(contact.enclosedCharge).toBe(0);
    expect(contact.flux).toBeNull();
    expect(solveGauss({ ...state, gaussR: 0.65 }).flux?.numerical).toBeCloseTo(0, 8);
    expect(solveGauss({ ...state, gaussR: 0.75 }).flux?.numerical).toBeCloseTo(CHARGE_C / EPSILON_0, 8);
  });
});

describe("FI1201 campus scene", () => {
  test("samples finite geometry and a linked SVG throughout the control limits", () => {
    for (const q2Sign of [-1, 1]) {
      for (const [gaussX, gaussR] of [[-1.4, 1.35], [0, 0.8], [0, 1.1], [1.4, 0.35]]) {
        const state = { ...lab.defaults, q2Sign, gaussX, gaussR };
        const scene = lab.sample(state, 0);
        const encoded = JSON.stringify(scene, (_key, value: unknown) => {
          if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Non-finite scene value");
          return value;
        });
        expect(encoded).not.toMatch(/NaN|Infinity/);
        expect(scene.solids.find(({ id }) => id === "gaussian-sphere")).toMatchObject({
          kind: "sphere", center: [gaussX, 0, 0], radius: gaussR,
        });
        expect(scene.vectorFields[0].vectors.length).toBeGreaterThan(0);
        expect(scene.surfaces[0].colormap).toBe("coolwarm");
        expect(scene.colorbar).toMatchObject({ min: -40, max: 40, unit: "V" });
        expect(scene.linked2d.svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*>[\s\S]+<\/svg>$/);
        expect(scene.linked2d.svg).toContain(gaussR === 0.8 ? "Fluks tak terdefinisi" : "Φ total");
        const baseline = scene3dSpecSchema.parse(lab.buildBaselineSpec(state, 0));
        expect(baseline.spheres).toHaveLength(3);
        expect(baseline.vectors!.length).toBeGreaterThan(0);
        expect(baseline.view2d?.plane).toBe("xz");
      }
    }
  });

  test("traces dipole lines from positive to negative and switches them independently", () => {
    const dipole = lab.sample(lab.defaults, 0);
    expect(dipole.curves.length).toBeGreaterThan(0);
    for (const { points } of dipole.curves) {
      const [startX, startY, startZ] = points[0];
      const [endX, endY, endZ] = points.at(-1)!;
      expect(Math.hypot(startX + HALF_SEPARATION, startY, startZ)).toBeCloseTo(CHARGE_RADIUS, 10);
      expect(Math.hypot(endX - HALF_SEPARATION, endY, endZ)).toBeCloseTo(CHARGE_RADIUS, 10);
    }
    const hidden = lab.sample({ ...lab.defaults, showFieldLines: 0 }, 0);
    expect(hidden.curves).toHaveLength(0);
    expect(hidden.vectorFields).toEqual(dipole.vectorFields);

    const likeCharges = lab.sample({ ...lab.defaults, q2Sign: 1 }, 0);
    expect(likeCharges.curves.some(({ points }) => points[0][0] > 0)).toBe(true);
    expect(likeCharges.curves.every(({ points }) => points.every(([x]) => Math.sign(x) === Math.sign(points[0][0])))).toBe(true);
  });
});
