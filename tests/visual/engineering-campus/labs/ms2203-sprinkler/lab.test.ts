import { describe, expect, test } from "bun:test";
import { loadImage } from "@napi-rs/canvas";
import { add, cross, defaultSceneParameters, dot, mul, norm, resolveScene, sceneReadouts, sub } from "../../../../../lib/assessment-ui-sdk/scene-3d-model";
import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import { ms2203SprinklerLab } from "./index";
import { ROTOR_HEIGHT, SCENE_UNITS_PER_METER, jetPosition, nozzlePose, solveSprinkler } from "./model";

const { defaults, sample, buildBaselineSpec } = ms2203SprinklerLab;
const exam = solveSprinkler(15, 0.010);

describe("MS2203 sprinkler physics", () => {
  test("matches the two-nozzle ITB exam point", () => {
    expect(defaults).toMatchObject({ omega: 15, flowLps: 10 });
    expect(exam.relativeSpeed).toBeCloseTo(63.661977, 6);
    expect(exam.armSpeed).toBeCloseTo(4.5, 6);
    expect(exam.absoluteTangentialSpeed).toBeCloseTo(-59.161977, 6);
    expect(exam.holdingTorque).toBeCloseTo(-177.485932, 6);
    expect(exam.holdingPower / 1000).toBeCloseTo(-2.662289, 6);
    expect(exam.netHorizontalForce).toBe(0);
  });

  test("retains holding torque at rest and changes its sign past the reversal", () => {
    const stopped = solveSprinkler(0, 0.010);
    expect(stopped.holdingTorque).toBeCloseTo(-190.985932, 6);
    expect(stopped.holdingPower).toBe(0);
    expect(exam.reversalOmega).toBeCloseTo(212.206591, 6);
    const reversed = solveSprinkler(exam.reversalOmega, 0.010);
    expect(Math.abs(reversed.absoluteTangentialSpeed)).toBeLessThan(1e-4);
    expect(Math.abs(reversed.holdingTorque)).toBeLessThan(1e-3);
    expect(solveSprinkler(250, 0.010).holdingTorque).toBeGreaterThan(0);
    expect(solveSprinkler(250, 0.010).holdingPower).toBeGreaterThan(0);
    expect(solveSprinkler(260, 0.016).holdingTorque).toBeLessThan(0);
  });

  test("launches opposed parcels from their release pose and conserves their horizontal velocity", () => {
    const angle = Math.PI / 3;
    const age = 0.01;
    for (const flow of [exam, solveSprinkler(250, 0.010)]) {
      const release = nozzlePose(angle);
      const parcel = jetPosition(flow, angle + flow.omega * age, age);
      const other = jetPosition(flow, angle + flow.omega * age + Math.PI, age);
      const displacement = sub(parcel, release.outlet);
      expect(dot(displacement, release.radial)).toBeCloseTo(0, 10);
      expect(dot(displacement, release.tangent)).toBeCloseTo(flow.absoluteTangentialSpeed * SCENE_UNITS_PER_METER * age, 10);
      expect(parcel[1]).toBeCloseTo(ROTOR_HEIGHT - 0.5 * 9.81 * age ** 2 * SCENE_UNITS_PER_METER, 10);
      expect(norm(sub(add(parcel, other), [0, 2 * parcel[1], 0]))).toBeCloseTo(0, 10);
    }
  });
});

function expectFiniteGeometry(value: unknown) {
  if (typeof value === "number") {
    expect(Number.isFinite(value)).toBe(true);
  } else if (value && typeof value === "object") {
    for (const child of Object.values(value)) expectFiniteGeometry(child);
  }
}

describe("MS2203 campus lab", () => {
  test("includes the exact exam and textbook citation in the lab notes", () => {
    expect(ms2203SprinklerLab.modelNotes).toContain(
      "UTS 2 MS2203 Sem 2 2025/2026 (21 Mei 2026, Soal 1, folder Drive 2026: 1epaSVBDeA2eW58is9Mj220PUAgPm8TOz) dan Bab 5 Munson",
    );
  });

  test("produces finite geometry and rasterizable SVG across the controls", async () => {
    for (const state of [
      defaults,
      { ...defaults, omega: 0, flowLps: 4, showControlVolume: 0 },
      { ...defaults, omega: exam.reversalOmega },
      { ...defaults, omega: 250, frameView: 1 },
      { ...defaults, omega: 260, flowLps: 16 },
    ]) {
      const data = sample(state, 0.67);
      expectFiniteGeometry(data);
      expect(data.curves.filter(({ id }) => id.startsWith("jet-"))).toHaveLength(2);
      expect(data.particles).toHaveLength(2);
      for (const elbow of data.surfaces) expect(elbow.positions.length).toBe(elbow.uCount * elbow.vCount * 3);
      expect(data.linked2d.svg).not.toMatch(/NaN|Infinity/);
      const diagram = await loadImage(Buffer.from(data.linked2d.svg));
      expect(diagram.width).toBeGreaterThan(0);
      expect(diagram.height).toBeGreaterThan(0);
    }
    expect(sample(defaults, 0).linked2d.svg).toContain("212,2");
  });

  test("uses a right-handed physical frame and advances the rotor only at positive speed", () => {
    const initial = sample(defaults, 0);
    const moving = sample(defaults, Math.PI / 2);
    const stopped = sample({ ...defaults, omega: 0 }, 0);
    const stoppedLater = sample({ ...defaults, omega: 0 }, Math.PI / 2);
    const { xAxis, yAxis, zAxis } = initial.coordFrames[0];
    expect(zAxis).toEqual([0, 1, 0]);
    expect(norm(sub(cross(xAxis, yAxis), zAxis))).toBeCloseTo(0, 10);
    expect(moving.solids.find(({ id }) => id === "arm-1")).not.toEqual(initial.solids.find(({ id }) => id === "arm-1"));
    expect(stoppedLater.solids).toEqual(stopped.solids);

    for (const scene of [initial, moving]) {
      const velocity = (id: string) => scene.vectorFields.find((field) => field.id === id)!.vectors[0];
      const displacement = (id: string) => mul(velocity(id).dir, velocity(id).length);
      expect(norm(add(displacement("velocity-absolute-1"), displacement("velocity-absolute-2")))).toBeCloseTo(0, 10);
      expect(norm(sub(add(displacement("velocity-arm-1"), displacement("velocity-relative-1")),
        displacement("velocity-absolute-1")))).toBeCloseTo(0, 10);
      expect(dot(cross(nozzlePose(scene === initial ? 0 : Math.PI / 2).radial, velocity("velocity-arm-1").dir), zAxis)).toBeCloseTo(1, 10);
    }
  });

  test("links frame emphasis, control-volume visibility and torque direction", () => {
    const initial = sample(defaults, 0);
    const alternate = sample({ ...defaults, frameView: 1, showControlVolume: 0 }, 0);
    expect(initial.solids.some(({ id }) => id === "control-volume")).toBe(true);
    expect(alternate.solids.some(({ id }) => id === "control-volume")).toBe(false);
    expect(alternate.curves.some(({ id }) => id.startsWith("volume-rim"))).toBe(false);
    expect(alternate.linked2d.ariaLabel).toContain("relatif W");
    expect(initial.vectorFields[1].id).toBe("velocity-absolute-1");
    expect(alternate.vectorFields[1].id).toBe("velocity-relative-1");
    expect(initial.angleArcs[0].angleRad).toBeLessThan(0);
    expect(sample({ ...defaults, omega: exam.reversalOmega }, 1).angleArcs).toHaveLength(0);
    expect(sample({ ...defaults, omega: 250 }, 1).angleArcs[0].angleRad).toBeGreaterThan(0);
  });

  test("validates the baseline schema and conserves the same readouts after slider changes", () => {
    for (const state of [defaults, { ...defaults, omega: 0 }, { ...defaults, omega: 250, frameView: 1 }]) {
      const spec = scene3dSpecSchema.parse(buildBaselineSpec(state, 0.67));
      for (const parameters of [defaultSceneParameters(spec), { omega: 260, flowLps: 4 }]) {
        const resolved = resolveScene(spec, parameters, 0);
        expect(resolved.errors).toHaveLength(0);
        const expected = solveSprinkler(parameters.omega, parameters.flowLps / 1000);
        const values = [
          expected.relativeSpeed, expected.armSpeed, expected.absoluteTangentialSpeed, expected.holdingTorque,
          expected.holdingPower / 1000, expected.reversalOmega, expected.netHorizontalForce,
        ];
        const readouts = sceneReadouts(spec, resolved, parameters, 0, []);
        expect(readouts).toHaveLength(values.length);
        readouts.forEach(({ value }, i) => expect(value ?? NaN).toBeCloseTo(values[i], 9));
      }
    }
  });
});
