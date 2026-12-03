import { describe, expect, test } from "bun:test";
import { resolveScene, revolutionSlices, sceneReadouts } from "../../../../../lib/assessment-ui-sdk/scene-3d-model";
import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import { mathRevolutionLab as lab } from "./index";
import { innerProfile, outerProfile, solveRevolution } from "./model";

const cases = [
  { method: 0, name: "disk", axis: "x", exactVolume: 8 * Math.PI },
  { method: 1, name: "washer", axis: "x", exactVolume: 8 * Math.PI / 3 },
  { method: 2, name: "shell", axis: "y", exactVolume: 64 * Math.PI / 15 },
] as const;

describe("MA1201 volumes of revolution", () => {
  test("the two curves meet at both ends of the domain", () => {
    expect(outerProfile(0)).toBe(innerProfile(0));
    expect(outerProfile(4)).toBe(2);
    expect(outerProfile(4)).toBe(innerProfile(4));
    expect(outerProfile(1)).toBeGreaterThan(innerProfile(1));
  });

  for (const { method, name, exactVolume } of cases) {
    test(`${name} has the exact analytical volume and converges from N=4 through N=24`, () => {
      let previousError = Infinity;
      for (let partitions = 4; partitions <= 24; partitions++) {
        const result = solveRevolution({ method, partitions });
        expect(result.exactVolume).toBeCloseTo(exactVolume, 6);
        expect(result.absoluteError).toBeLessThan(previousError);
        expect(result.slices).toHaveLength(partitions);
        expect(result.slices.reduce((total, slice) => total + slice.volume, 0)).toBeCloseTo(result.riemannVolume, 9);
        previousError = result.absoluteError;
      }
    });
  }

  test("shifting the cutaway preserves full-turn volumes and clamps the active slice", () => {
    const state = { ...lab.defaults, partitions: 4, activeSlice: 24 };
    const open = solveRevolution({ ...state, cutawayDeg: 180 });
    const full = solveRevolution({ ...state, cutawayDeg: 360 });
    expect(open.activeSlice).toBe(4);
    expect(open.slice).toBe(open.slices[3]);
    expect(open.dx).toBe(1);
    expect(open.riemannVolume).toBe(full.riemannVolume);
    expect(open.slice.volume).toBe(full.slice.volume);
    expect(open.exactVolume).toBe(full.exactVolume);
    expect(solveRevolution({ method: NaN, partitions: Infinity, activeSlice: NaN, cutawayDeg: NaN })).toMatchObject({
      method: { method: "washer" }, partitions: 8, activeSlice: 4, cutawayDeg: 270,
    });
  });
});

describe("MA1201 campus scene", () => {
  for (const { method, name, axis, exactVolume } of cases) {
    test(`${name} samples finite cutaway geometry, correctly sized partitions and a linked profile`, () => {
      for (const partitions of [4, 8, 24]) {
        for (const cutawayDeg of [180, 270, 360]) {
          const state = { method, partitions, activeSlice: 24, cutawayDeg };
          const result = solveRevolution(state);
          const scene = lab.sample(state, 0);
          JSON.stringify(scene, (_key, value: unknown) => {
            if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Non-finite scene value");
            return value;
          });
          expect(scene.solids).toHaveLength(partitions);
          for (const [index, solid] of scene.solids.entries()) {
            if (solid.kind !== "cylinder") throw new Error("Expected a cylindrical partition");
            const along = axis === "y" ? 1 : 0;
            const height = solid.to[along] - solid.from[along];
            expect(solid.thetaLength).toBeCloseTo(cutawayDeg * Math.PI / 180, 12);
            expect(Math.PI * (solid.radiusTop ** 2 - (solid.innerRadius ?? 0) ** 2) * height)
              .toBeCloseTo(result.slices[index].volume, 9);
          }
          expect(scene.solids.at(-1)?.material).toHaveProperty("emissive");
          expect(scene.curves.find(curve => curve.id === "active-rim")?.points.length).toBeGreaterThan(2);
          expect(scene.labels.find(label => label.id === "active-volume")?.tex).toBe(`\\Delta V_{${partitions}}`);
          expect(scene.surfaces.length).toBeGreaterThan(0);
          for (const surface of scene.surfaces) {
            expect(surface.positions).toHaveLength(surface.uCount * surface.vCount * 3);
            expect(surface.scalars).toHaveLength(surface.uCount * surface.vCount);
            expect(surface.colormap).toBe("viridis");
          }
          expect(scene.linked2d.svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*>[\s\S]+<\/svg>$/);
          expect(scene.linked2d.svg).not.toMatch(/NaN|Infinity|undefined/);
          expect(scene.linked2d.svg).toContain("<polygon ");
          expect(scene.linked2d.svg).toContain(`>Riemann (${partitions})<`);
          expect(scene.linked2d.ariaLabel).toContain(`sumbu putar ${axis}. Partisi ${partitions} dari ${partitions}`);
        }
      }
    });

    test(`${name} validates as a native Phase 1 revolution and reports the same volumes`, () => {
      for (const partitions of [4, 8, 24]) {
        const state = { ...lab.defaults, method, partitions, activeSlice: 24 };
        const spec = scene3dSpecSchema.parse(lab.buildBaselineSpec(state, 0));
        expect(spec.revolution).toMatchObject({
          fn: "sqrt(x)", axis, method: name, range: [0, 4], slices: partitions,
        });
        if (method === 0) expect(spec.revolution?.diskTeaching?.activeSlice).toBe(partitions);
        else expect(spec.revolution?.innerFn).toBe("x/2");
        const model = resolveScene(spec, {}, 0, true);
        expect(model.errors).toEqual([]);
        const readouts = sceneReadouts(spec, model, {}, 0, model.revolutions.map(rev => revolutionSlices(rev)));
        expect(readouts.find(readout => readout.label === "Taksiran volume")?.value)
          .toBeCloseTo(solveRevolution(state).riemannVolume, 9);
        expect(readouts.find(readout => readout.label === "Volume eksak")?.value).toBeCloseTo(exactVolume, 6);
      }
    });
  }
});
