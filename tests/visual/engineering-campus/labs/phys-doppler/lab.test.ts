import { describe, expect, test } from "bun:test";
import { XMLValidator } from "fast-xml-parser";
import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import { renderSvgFallback } from "../../engine/svg-fallback";
import { physDopplerLab as lab } from "./index";
import { machConeTangent, observedFrequency, solveDoppler, SOUND_SPEED, TAU } from "./model";

describe("Doppler acoustics", () => {
  test("matches the 440 Hz challenge and general-angle formula", () => {
    const solution = solveDoppler(lab.defaults);
    expect(solution.sourceSpeed).toBe(170);
    expect(solution.forwardFrequency).toBe(880);
    expect(solution.rearFrequency).toBeCloseTo(440 / 1.5, 12);
    expect(solution.forwardWavelength! / solution.lambda0).toBeCloseTo(0.5, 12);
    expect(solution.rearWavelength / solution.lambda0).toBeCloseTo(1.5, 12);
    expect(observedFrequency(440, 0.5, Math.PI / 2)).toBe(440);
    expect(observedFrequency(440, 0.5, Math.PI / 3)).toBeCloseTo(440 / 0.75, 12);
  });

  test("keeps the rest frequency and wavelength at both receivers when the source stops", () => {
    const solution = solveDoppler({ ...lab.defaults, mach: 0 });
    expect(solution.forwardFrequency).toBe(440);
    expect(solution.rearFrequency).toBe(440);
    expect(solution.forwardWavelength).toBe(solution.lambda0);
    expect(solution.rearWavelength).toBe(solution.lambda0);
    expect(solution.wavefronts.every(({ centerX }) => centerX === 0)).toBe(true);
  });

  test("moves the source and expands fixed-center wavefronts at the specified speeds", () => {
    const start = solveDoppler(lab.defaults, TAU / 4);
    const end = solveDoppler(lab.defaults, TAU / 2);
    const elapsed = 0.25 / start.freq0;
    expect(end.sourceX - start.sourceX).toBeCloseTo(start.sourceSpeed * elapsed, 12);
    end.wavefronts.forEach((front, index) => {
      expect(front.centerX).toBeCloseTo(start.wavefronts[index].centerX, 12);
      expect(front.radius - start.wavefronts[index].radius).toBeCloseTo(SOUND_SPEED * elapsed, 12);
      expect(front.centerX + front.radius - end.sourceX).toBeCloseTo(front.agePeriods * end.forwardWavelength!, 12);
      expect(end.sourceX - front.centerX + front.radius).toBeCloseTo(front.agePeriods * end.rearWavelength, 12);
    });
  });

  test("coalesces the forward wavefronts at sonic speed without a periodic front signal", () => {
    const state = { ...lab.defaults, mach: 1 };
    const solution = solveDoppler(state, TAU / 3);
    expect(solution.forwardFrequency).toBeNull();
    expect(solution.forwardWavelength).toBe(0);
    expect(solution.rearFrequency).toBe(220);
    expect(solution.machAngleRad).toBe(Math.PI / 2);
    solution.wavefronts.forEach(({ centerX, radius }) => {
      expect(centerX + radius).toBeCloseTo(solution.sourceX, 12);
    });
    const scene = lab.sample(state, TAU / 3);
    expect(scene.angleArcs).toHaveLength(0);
    expect(scene.solids.some(({ id }) => id === "mach-shock-cone")).toBe(false);
    expect(scene.linked2d.svg).toContain("Muka gelombang bertumpuk");
  });

  test("builds a tangent shock envelope with a 45.5847 degree half-angle at Mach 1.4", () => {
    const state = { ...lab.defaults, mach: 1.4 };
    const phase = TAU / 3;
    const solution = solveDoppler(state, phase);
    const scene = lab.sample(state, phase);
    const angle = Math.asin(1 / 1.4);
    expect(solution.machAngleRad).toBeCloseTo(angle, 12);
    expect(angle * 180 / Math.PI).toBeCloseTo(45.5847, 4);
    expect(solution.forwardFrequency).toBeNull();
    expect(scene.angleArcs[0]?.angleRad).toBeCloseTo(angle, 12);

    const cone = scene.solids.find(({ id }) => id === "mach-shock-cone");
    if (cone?.kind !== "cylinder" || cone.radiusBottom === undefined) throw new Error("Missing cone");
    expect(cone.openEnded).toBe(true);
    expect(cone.radiusTop).toBeCloseTo(0.01, 12);
    const { sourceX, sceneScale, mach } = solution;
    const slope = (cone.radiusBottom - cone.radiusTop) / (cone.to[0] - cone.from[0]);
    expect(slope).toBeCloseTo(Math.tan(angle), 12);
    for (const wave of solution.wavefronts) {
      const radius = wave.radius * sceneScale;
      const { axialOffset, radialDistance } = machConeTangent(mach, radius);
      const tangentX = sourceX * sceneScale - axialOffset;
      expect(cone.radiusTop + (cone.to[0] - tangentX) * slope).toBeCloseTo(radialDistance, 12);
      const dx = tangentX - wave.centerX * sceneScale;
      expect(Math.hypot(dx, radialDistance)).toBeCloseTo(radius, 12);
      expect(-dx + radialDistance * slope).toBeCloseTo(0, 12);
    }
  });
});

describe("Doppler scenes", () => {
  test("changes the 3D cutaway and cone independently of the linked measurements", () => {
    const state = { ...lab.defaults, mach: 1.4 };
    const phase = TAU / 3;
    const cutaway = lab.sample(state, phase);
    const full = lab.sample({ ...state, cutaway: 0, showMachCone: 0 }, phase);
    expect(cutaway.surfaces).toHaveLength(8);
    expect(full.surfaces).toHaveLength(8);
    expect(cutaway.solids.filter(({ kind, id }) => kind === "torus" && id.startsWith("wavefront-rim-"))).toHaveLength(8);
    expect(cutaway.surfaces[0].positions.every((value, index) => index % 3 !== 2 || value <= 0)).toBe(true);
    expect(full.surfaces[0].positions.some((value, index) => index % 3 === 2 && value > 0)).toBe(true);
    expect(full.solids.some(({ id }) => id === "mach-shock-cone")).toBe(false);
    expect(full.angleArcs).toHaveLength(0);
    expect(full.linked2d).toEqual(cutaway.linked2d);
    expect(full.readouts).toEqual(cutaway.readouts);
  });

  test("produces finite scenes, valid linked SVG and valid baselines at control bounds", () => {
    for (const mach of [0, 0.5, 0.95, 1, 1.05, 1.4, 1.5]) {
      for (const freq0 of [200, 440, 1000]) {
        for (const phase of [0, 0.41 * TAU, 0.99 * TAU]) {
          const state = { ...lab.defaults, mach, freq0 };
          const scene = lab.sample(state, phase);
          JSON.stringify(scene, (_key, value) => {
            if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Non-finite scene value");
            return value;
          });
          expect(scene.surfaces).toHaveLength(phase === 0 ? 7 : 8);
          for (const { uCount, vCount, positions } of scene.surfaces) {
            expect(positions).toHaveLength(uCount * vCount * 3);
          }
          expect(XMLValidator.validate(scene.linked2d.svg)).toBe(true);
          expect(scene.linked2d.svg).not.toMatch(/NaN|Infinity|undefined/);
          expect(scene.linked2d.svg.match(/<polyline /g)).toHaveLength(mach < 1 ? 4 : 3);
          expect(scene3dSpecSchema.parse(lab.buildBaselineSpec(state, phase)).spheres).toHaveLength(scene.surfaces.length);
        }
      }
    }
  });

  test("renders the advanced SVG fallback with the Doppler labels and shock geometry", () => {
    const scene = lab.sample({ ...lab.defaults, mach: 1.4 }, TAU / 3);
    const svg = renderSvgFallback(scene, lab.camera);
    expect(XMLValidator.validate(svg)).toBe(true);
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
    expect(svg).toContain("Pengamat depan A");
    expect(svg).toContain("Pengamat belakang B");
    expect(svg).toContain("#de4d48");
  });
});
