import { describe, expect, test } from "bun:test";
import { XMLValidator } from "fast-xml-parser";
import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import { renderSvgFallback } from "../../engine/svg-fallback";
import { eeStatorLab as lab } from "./index";
import { airGapField, phaseAirGapFields, rotorPoles, sampleStatorModel, TAU } from "./model";

const fiveMsAt50Hz = TAU * 50 * 0.005;

function expectComponents(actual: readonly number[], expected: readonly number[]) {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((value, dimension) => expect(value).toBeCloseTo(expected[dimension], 12));
}

describe("Three-phase stator physics", () => {
  test.each([
    { sequence: 1, psi: 0, currents: [2, -1, -1], resultant: [0.15, 0, 0] },
    { sequence: 1, psi: fiveMsAt50Hz, currents: [0, Math.sqrt(3), -Math.sqrt(3)], resultant: [0, 0.15, 0] },
    { sequence: -1, psi: fiveMsAt50Hz, currents: [0, -Math.sqrt(3), Math.sqrt(3)], resultant: [0, -0.15, 0] },
  ])("recovers phase currents and the two-pole resultant at ψ=$psi with sequence $sequence", ({ sequence, psi, currents, resultant }) => {
    const frame = sampleStatorModel({ ...lab.defaults, sequence }, psi);
    expectComponents(frame.currents, currents);
    expectComponents(frame.resultant!, resultant);
    expect(frame.elapsedMs).toBeCloseTo(psi === 0 ? 0 : 5, 12);
  });

  test.each([
    { poles: 2, sequence: 1, rpm: 3000, angle: Math.PI / 2 },
    { poles: 2, sequence: -1, rpm: 3000, angle: 3 * Math.PI / 2 },
    { poles: 4, sequence: 1, rpm: 1500, angle: Math.PI / 4 },
    { poles: 4, sequence: -1, rpm: 1500, angle: 7 * Math.PI / 4 },
  ])("advances the $poles-pole rotor at synchronous speed with sequence $sequence", ({ poles, sequence, rpm, angle }) => {
    const frame = sampleStatorModel({ ...lab.defaults, poles, sequence }, fiveMsAt50Hz);
    expect(frame.synchronousRpm).toBe(rpm);
    expect(frame.mechanicalAngle).toBeCloseTo(angle, 12);
    const markers = rotorPoles(frame);
    expect(markers).toHaveLength(poles);
    markers.forEach((pole, index) => {
      expect(pole.north).toBe(index % 2 === 0);
      expect(pole.angle).toBeCloseTo(angle + TAU * index / poles, 12);
      expect(airGapField(pole.angle, frame)).toBeCloseTo(pole.north ? 0.15 : -0.15, 12);
    });
    if (poles === 4) expect(frame.resultant).toBeUndefined();
  });

  test("scales synchronous speed and the electrical time for a given phase with frequency", () => {
    const slow = sampleStatorModel({ ...lab.defaults, freqHz: 25 }, fiveMsAt50Hz);
    const fast = sampleStatorModel({ ...lab.defaults, freqHz: 60 }, fiveMsAt50Hz);
    expect(slow.synchronousRpm).toBe(1500);
    expect(fast.synchronousRpm).toBe(3600);
    expect(slow.elapsedMs).toBeCloseTo(10, 12);
    expect(fast.elapsedMs).toBeCloseTo(1000 / 240, 12);
  });

  test("sums the phase harmonics to the closed-form field within 1e-12", () => {
    for (const poles of [2, 4]) {
      for (const sequence of [1, -1]) {
        for (const psi of [-1.13, 0, 0.43, Math.PI / 2, 2.89, TAU + 0.31]) {
          const frame = sampleStatorModel({ ...lab.defaults, poles, sequence }, psi);
          expect(Math.abs(frame.currents.reduce((sum, current) => sum + current, 0))).toBeLessThan(1e-12);
          for (const phi of [-7.4, -0.23, 0, 0.47, Math.PI / 2, 5.73]) {
            const sum = phaseAirGapFields(phi, frame).reduce((total, field) => total + field, 0);
            const closedForm = 1.5 * 0.05 * 2 * Math.cos(poles / 2 * phi - sequence * psi);
            expect(Math.abs(sum - closedForm)).toBeLessThan(1e-12);
            expect(Math.abs(airGapField(phi, frame) - closedForm)).toBeLessThan(1e-12);
          }
        }
      }
    }
  });
});

describe("Three-phase stator scenes", () => {
  test("samples finite geometry and well-formed linked SVG across controls and one cycle", () => {
    for (const sequence of [1, -1]) {
      for (const poles of [2, 4]) {
        for (const freqHz of [25, 60]) {
          for (const phase of [0, Math.PI / 2, TAU - 0.1]) {
            const scene = lab.sample({ ...lab.defaults, sequence, poles, freqHz }, phase);
            JSON.stringify(scene, (_key, value: unknown) => {
              if (typeof value === "number" && !Number.isFinite(value)) throw new Error("Non-finite scene value");
              return value;
            });
            expect(XMLValidator.validate(scene.linked2d.svg)).toBe(true);
            expect(scene.linked2d.svg).not.toMatch(/NaN|Infinity|undefined/);
            expect(scene.linked2d.svg.match(/<polyline /g)).toHaveLength(3);
            expect(scene.linked2d.svg.match(/>[NS]<\/text>/g)).toHaveLength(poles);
            expect(scene.solids.filter(({ id }) => id.startsWith("rotor-pole-"))).toHaveLength(poles);
            expect(scene.surfaces[0]).toMatchObject({ colormap: "coolwarm", scalarRange: [-0.15, 0.15], unlitScalar: true });
            expect(scene.colorbar).toMatchObject({ colormap: "coolwarm", min: -0.15, max: 0.15, unit: "T" });
            const { uCount, vCount, positions, scalars } = scene.surfaces[0];
            expect(positions).toHaveLength(uCount * vCount * 3);
            expect(scalars).toHaveLength(uCount * vCount);
          }
        }
      }
    }
  });

  test("drives arrows, phase visibility and the angular readouts from the same state", () => {
    const abc = lab.sample(lab.defaults, fiveMsAt50Hz);
    const acb = lab.sample({ ...lab.defaults, sequence: -1 }, fiveMsAt50Hz);
    const four = lab.sample({ ...lab.defaults, poles: 4, showPhaseVectors: 0 }, fiveMsAt50Hz);
    expect(abc.angleArcs.map(({ angleRad }) => angleRad)).toEqual([Math.PI / 2, Math.PI / 2]);
    expect(acb.angleArcs.map(({ angleRad }) => angleRad)).toEqual([-Math.PI / 2, Math.PI / 2]);
    expect(four.angleArcs.map(({ angleRad }) => angleRad)).toEqual([Math.PI / 4, Math.PI / 2]);
    expect(four.vectorFields.map(({ id }) => id)).toEqual(["air-gap-flux", "winding-currents"]);
    expect(abc.vectorFields.filter(({ id }) => id.startsWith("phase-field-"))).toHaveLength(3);
    const currents = abc.vectorFields.find(({ id }) => id === "winding-currents")!.vectors;
    const reversed = acb.vectorFields.find(({ id }) => id === "winding-currents")!.vectors;
    currents.forEach((vector, index) => {
      if (vector.length > 1e-8) expect(vector.dir[2]).toBe(-reversed[index].dir[2]);
    });
    const flux = abc.vectorFields.find(({ id }) => id === "air-gap-flux")!.vectors;
    expectComponents(flux[8].dir, [0, 1, 0]);
    expectComponents(flux[24].dir, [0, 1, 0]); // At the south peak, point inward from negative y.
    expect(flux[8].scalar).toBeCloseTo(0.15, 12);
    expect(flux[24].scalar).toBeCloseTo(-0.15, 12);
    expect(abc.readouts.filter(({ unit }) => unit === "mm").map(({ value }) => Number(value))).toEqual([140, 80, 78, 75]);
  });

  test.each([
    { sequence: 1, mechanical: [177.5, 182.5, 357.5, 2.5] },
    { sequence: -1, mechanical: [182.5, 177.5, 2.5, 357.5] },
  ])("wraps four-pole angles across two electrical turns with sequence $sequence", ({ sequence, mechanical }) => {
    const state = { ...lab.defaults, sequence, poles: 4 };
    for (const [index, degrees] of [355, 365, 715, 725].entries()) {
      const phase = degrees * Math.PI / 180;
      const scene = lab.sample(state, phase);
      const mechanicalText = mechanical[index].toFixed(1).replace(".", ",");
      const electricalText = `${degrees % 360},0`;
      expect(scene.readouts.find(({ label }) => label === "Sudut mekanis")?.value).toBe(mechanicalText);
      expect(scene.readouts.find(({ label }) => label === "Sudut listrik")?.value).toBe(electricalText);
      expect(scene.linked2d.ariaLabel).toContain(`${electricalText}° listrik`);
      const cursor = Number(scene.linked2d.svg.match(/<path d="M([\d.]+) 50V161"/)?.[1]);
      expect(cursor).toBeCloseTo(43 + 279 * (degrees % 360) / 360, 10);
      expect(lab.buildBaselineSpec(state, phase).readouts).toContainEqual(expect.objectContaining({
        label: "Sudut mekanis", expression: String(mechanical[index]),
      }));
    }
  });

  test("sets the exact initial electrical angle and adds subsequent animation phase", () => {
    expect(lab.defaults.phaseDeg).toBe(0);
    expect(lab.controls).toContainEqual({
      id: "phaseDeg", kind: "slider", label: "Sudut listrik awal", min: 0, max: 360, step: 15, unit: "°",
    });
    const state = { ...lab.defaults, poles: 4 };
    expect(lab.sample({ ...state, phaseDeg: 90 }, 0)).toEqual(lab.sample(state, Math.PI / 2));
    expect(lab.sample({ ...state, phaseDeg: 90 }, Math.PI / 2)).toEqual(lab.sample({ ...state, phaseDeg: 180 }, 0));
    const fullTurn = lab.sample({ ...state, phaseDeg: 360 }, 0);
    expect(fullTurn.readouts.find(({ label }) => label === "Sudut listrik")?.value).toBe("0,0");
    expect(fullTurn.readouts.find(({ label }) => label === "Sudut mekanis")?.value).toBe("180,0");
  });

  test("uses the same geometric scale for all two-pole phase and resultant arrows", () => {
    for (const sequence of [1, -1]) {
      const scene = lab.sample({ ...lab.defaults, sequence }, 1.1);
      const sum = [0, 0, 0];
      for (const field of scene.vectorFields.filter(({ id }) => id.startsWith("phase-field-"))) {
        const { dir, length } = field.vectors[0];
        dir.forEach((component, i) => { sum[i] += component * length; });
      }
      const resultant = scene.vectorFields.find(({ id }) => id === "resultant-field")!.vectors[0];
      expectComponents(sum, resultant.dir.map(component => component * resultant.length));
    }
  });

  test("validates the Phase 1 baseline for both pole counts and phase sequences", () => {
    for (const poles of [2, 4]) {
      for (const sequence of [1, -1]) {
        for (const showPhaseVectors of [0, 1]) {
          for (const phase of [0, Math.PI / 2, 2.37]) {
            const spec = scene3dSpecSchema.parse(lab.buildBaselineSpec({ ...lab.defaults, poles, sequence, showPhaseVectors }, phase));
            expect(spec.segments).toHaveLength(48);
            expect(spec.objects).toContainEqual(expect.objectContaining({ type: "cylinder", axis: "z", label: "Poros" }));
            expect(spec.points).toHaveLength(poles);
            expect(spec.vectors!.some(({ label }) => label === "B total")).toBe(poles === 2);
            expect(spec.readouts).toContainEqual(expect.objectContaining({ expression: "0.15", unit: "T" }));
          }
        }
      }
    }
  });

  test("builds the shared 3D SVG fallback from the cutaway geometry", () => {
    const svg = renderSvgFallback(lab.sample(lab.defaults, fiveMsAt50Hz), lab.camera, { width: 640, height: 420 });
    expect(XMLValidator.validate(svg)).toBe(true);
    expect(svg).toContain("<polygon");
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  });
});
