import { describe, expect, test } from "bun:test";
import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import { mathDoubleIntegralLab as lab } from "./index";
import { exactIntegral, levelCurves, solveIntegral } from "./model";

describe("Integral lipat dua", () => {
  test("integrates both quadratic presets over the square", () => {
    expect(Math.abs(exactIntegral(0) - 48)).toBeLessThan(1e-9);
    expect(Math.abs(exactIntegral(1) - 32)).toBeLessThan(1e-9);
    const dome = solveIntegral(lab.defaults);
    expect(dome.heightAt(-2, 2)).toBe(1);
    expect(dome.heightAt(0, 0)).toBe(4);
  });

  test("midpoint columns converge from above for the dome and cancel for the saddle", () => {
    const errors = [2, 4, 8].map(gridN => {
      const dome = solveIntegral({ ...lab.defaults, gridN });
      const saddle = solveIntegral({ ...lab.defaults, surfaceType: 1, gridN });
      expect(dome.cells).toHaveLength(gridN ** 2);
      expect(dome.midpoint).toBeCloseTo(48 + 16 / gridN ** 2, 10);
      expect(saddle.midpoint).toBeCloseTo(32, 10);
      return dome.midpoint - dome.exact;
    });
    expect(errors[0]).toBeGreaterThan(errors[1]);
    expect(errors[1]).toBeGreaterThan(errors[2]);
    expect(errors[2]).toBeGreaterThan(0);
  });

  test("matches the analytic gradient, centered differences, and tangent-plane normal", () => {
    const probe = solveIntegral(lab.defaults);
    expect(probe.gradient).toEqual([-1, -0.4]);
    for (const solution of [probe, solveIntegral({ ...lab.defaults, surfaceType: 1 })]) {
      const { x0, y0, z0, heightAt, tangentAt, gradient: [fx, fy], normal } = solution;
      const delta = 1e-5;
      const dx = (heightAt(x0 + delta, y0) - heightAt(x0 - delta, y0)) / (2 * delta);
      const dy = (heightAt(x0, y0 + delta) - heightAt(x0, y0 - delta)) / (2 * delta);
      expect(Math.abs(fx - dx)).toBeLessThan(1e-6);
      expect(Math.abs(fy - dy)).toBeLessThan(1e-6);
      expect(tangentAt(x0, y0) - z0).toBe(0);
      expect(normal[0] + normal[2] * fx).toBe(0);
      expect(normal[1] + normal[2] * fy).toBe(0);
    }
  });

  test("generates only the requested contour level inside the domain", () => {
    for (const surfaceType of [0, 1]) {
      for (const [px, py] of [[1, 0.8], [1.6, -1.6], [0, 0], [0, 1.6]]) {
        const { heightAt, preset, z0 } = solveIntegral({ ...lab.defaults, surfaceType, px, py });
        const curves = levelCurves(preset, z0);
        if (surfaceType === 1 && px === py) expect(curves).toHaveLength(2);
        for (const points of curves) {
          for (const [x, y] of points) {
            expect(Math.abs(x)).toBeLessThanOrEqual(2 + 1e-12);
            expect(Math.abs(y)).toBeLessThanOrEqual(2 + 1e-12);
            expect(heightAt(x, y)).toBeCloseTo(z0, 10);
          }
        }
      }
    }
  });
});

describe("MA1201/MA2021 campus scene", () => {
  test("renders finite colored geometry, midpoint box volumes and linked SVG for both presets", () => {
    for (const surfaceType of [0, 1]) {
      for (const gridN of [2, 4, 8]) {
        const state = { ...lab.defaults, surfaceType, gridN, px: 1.6, py: -1.6 };
        const scene = lab.sample(state, 0);
        const solution = solveIntegral(state);
        expect(JSON.stringify(scene, (_key, value) => {
          if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Non-finite scene geometry");
          return value;
        })).not.toMatch(/NaN|Infinity/);

        const boxes = scene.solids.filter(solid => solid.kind === "box").filter(solid => solid.id.startsWith("riemann-"));
        expect(boxes).toHaveLength(gridN ** 2);
        const volume = boxes.reduce((sum, box) => sum + box.size[0] * box.size[1] * box.size[2], 0);
        expect(volume).toBeCloseTo(solution.midpoint, 10);
        for (const [i, box] of boxes.entries()) {
          const { x, y, height } = solution.cells[i];
          expect(box.center).toEqual([x, height / 2, -y]);
          expect(box.size).toEqual([solution.width, height, solution.width]);
        }

        const surface = scene.surfaces.find(surface => surface.id === "integrand")!;
        expect(surface.uCount).toBeGreaterThan(32);
        expect(surface.positions.length).toBe(3 * surface.uCount * surface.vCount);
        expect(surface.scalars?.length).toBe(surface.uCount * surface.vCount);
        for (let i = 0; i < surface.positions.length; i += 3) {
          expect(surface.scalars?.[i / 3]).toBe(surface.positions[i + 1]);
        }
        expect(scene.colorbar?.colormap).toBe("viridis");
        expect(scene.linked2d.svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*>[\s\S]+<\/svg>$/);
        expect(scene.linked2d.svg).toContain(`${gridN} × ${gridN}`);
        expect(scene.linked2d.svg).toContain(`${solution.exact},000`);
      }
    }
  });

  test("keeps the tangent plane aligned and omits zero-length or disabled arrows", () => {
    const scene = lab.sample(lab.defaults, 0);
    const { x0, y0, z0, gradient: [fx, fy], tangentAt, normal } = solveIntegral(lab.defaults);
    const tangent = scene.surfaces.find(surface => surface.id === "tangent-plane")!;
    expect(tangent.positions.length).toBe(12);
    for (let i = 0; i < tangent.positions.length; i += 3) {
      expect(tangent.positions[i + 1]).toBeCloseTo(tangentAt(tangent.positions[i], -tangent.positions[i + 2]), 6);
    }

    const normalVector = scene.curves.find(curve => curve.id === "surface-normal")!;
    expect(normalVector.points[0]).toEqual([x0, z0, -y0]);
    const [nx, nz, negativeNy] = normalVector.points[1];
    expect((nx - x0) / (nz - z0)).toBeCloseTo(normal[0], 10);
    expect((-negativeNy - y0) / (nz - z0)).toBeCloseTo(normal[1], 10);
    const arrow = scene.curves.find(curve => curve.id === "base-gradient")!;
    const [tipX, tipZ, negativeTipY] = arrow.points[1];
    expect(arrow.points[0]).toEqual([x0, 0, -y0]);
    expect(tipZ).toBe(0);
    expect((tipX - x0) * fy - (-negativeTipY - y0) * fx).toBeCloseTo(0, 12);
    expect((tipX - x0) * fx + (-negativeTipY - y0) * fy).toBeGreaterThan(0);
    expect(scene.linked2d.svg).toContain("data-gradient");

    const off = lab.sample({ ...lab.defaults, showTangent: 0 }, 0);
    expect(off.surfaces).toHaveLength(1);
    expect(off.curves.some(curve => curve.arrowEnd)).toBe(false);
    expect(off.linked2d.svg).not.toContain("data-gradient");

    const critical = lab.sample({ ...lab.defaults, surfaceType: 1, px: 0, py: 0 }, 0);
    expect(critical.curves.filter(curve => curve.id.startsWith("probe-contour"))).toHaveLength(2);
    expect(critical.curves.filter(curve => curve.arrowEnd).map(curve => curve.id)).toEqual(["surface-normal"]);
    expect(critical.linked2d.svg).not.toContain("data-gradient");
  });

  test("both presets and toggle states validate through the real baseline surface primitive", () => {
    for (const surfaceType of [0, 1]) {
      for (const showTangent of [0, 1]) {
        for (const [px, py] of [[0, 0], [1, 0.8], [-1.6, 1.6]]) {
          const state = { ...lab.defaults, surfaceType, showTangent, px, py, gridN: 8 };
          const spec = scene3dSpecSchema.parse(lab.buildBaselineSpec(state, 0));
          expect(spec.surface).toMatchObject({
            fn: solveIntegral(state).preset.expression, xRange: [-2, 2], yRange: [-2, 2],
          });
          expect(spec.objects?.length).toBe(showTangent);
        }
      }
    }
  });
});
