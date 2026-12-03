import { test } from "bun:test";
import { strict as assert } from "node:assert";
import type { Mark, SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import type { Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import { projectScene, SCENE_HEIGHT, SCENE_WIDTH } from "../../../lib/assessment-ui-sdk/scene-3d-projection";
import { fitCamera } from "../engineering-3d-prototype/camera";
import { initialValues, type Values } from "./contract";
import { detectorFluxComponents, emChallengeSettings } from "./em";
import { FLUID_DURATION } from "./fluids-model";
import { labs } from "./labs";
import { vibrationModes } from "./vibration";
import { vortexGrid, vortexLastTime } from "./vortex-model";

const zeroFlux = { port: 0, slice: -0.2, time: 0.1, phase: 30, polarization: 0, overlay: 0 };
const resonance = vibrationModes.map(mode => Number(mode.frequency.toFixed(2)));
const samples: Record<string, Record<string, Values>> = {
  em: {
    "lower cut, A, flux": { slice: -0.55, port: 0, time: 0, phase: 0, polarization: 45, overlay: 0 },
    "upper cut, B, flux": { slice: 0.55, port: 1, time: 1, phase: 360, polarization: 0, overlay: 0 },
    "lower cut, B, fields": { slice: -0.55, port: 1, time: 1, phase: 180, polarization: 0, overlay: 1 },
    "upper cut, A, fields": { slice: 0.55, port: 0, time: 0, phase: 180, polarization: 45, overlay: 1 },
    "challenge A": { ...emChallengeSettings, port: 0 },
    "challenge B": { ...emChallengeSettings, port: 1 },
    "zero snapshot flux": zeroFlux,
  },
  fluids: {
    "release Q, comparison hidden": { seed: 1, phase: 1.5, elapsed: 0, comparison: 0 },
    "P, phase A, first crossing": { seed: 0, phase: 0, elapsed: 2.8, comparison: 1 },
    "P, phase B, just before crossing": { seed: 0, phase: 1.5, elapsed: 4.5, comparison: 1 },
    "P, phase B, final": { seed: 0, phase: 1.5, elapsed: FLUID_DURATION, comparison: 1 },
    "Q, phase A, final": { seed: 1, phase: 0, elapsed: FLUID_DURATION, comparison: 1 },
    "Q, phase B, final": { seed: 1, phase: 1.5, elapsed: FLUID_DURATION, comparison: 1 },
    "P, phase A, final, comparison hidden": { seed: 0, phase: 0, elapsed: FLUID_DURATION, comparison: 0 },
  },
  heat: {
    "lower x face, early flux": { axis: 0, slice: 0, time: 0, material: 0, overlay: 1 },
    "upper x face, late flux, swapped": { axis: 0, slice: 100, time: 120, material: 1, overlay: 1 },
    "lower y face, late flux": { axis: 1, slice: 0, time: 120, material: 0, overlay: 1 },
    "upper y face, early flux, swapped": { axis: 1, slice: 100, time: 0, material: 1, overlay: 1 },
    "lower z face, early flux, swapped": { axis: 2, slice: 0, time: 0, material: 1, overlay: 1 },
    "upper z face, late flux": { axis: 2, slice: 100, time: 120, material: 0, overlay: 1 },
    "probe B, early flux": { axis: 2, slice: 25, time: 0, material: 0, overlay: 1 },
    "probe A, swapped at 30 s": { axis: 2, slice: 75, time: 30, material: 1, overlay: 0 },
  },
  vibration: {
    "upper mode, reversed": { view: 2, phase: 180, scale: 10 },
    "lower mode, unscaled": { view: 1, phase: 360, scale: 1 },
    "lower mode, equilibrium": { view: 1, phase: 90, scale: 5 },
    "driven P at minimum frequency": { view: 0, forceSite: 0, frequency: 1, phase: 0, scale: 10 },
    "driven Q at maximum frequency": { view: 0, forceSite: 1, frequency: 3.5, phase: 360, scale: 1 },
    "driven P near lower resonance": { view: 0, forceSite: 0, frequency: resonance[0], phase: 180, scale: 10 },
    "driven Q near upper resonance": { view: 0, forceSite: 1, frequency: resonance[1], phase: 270, scale: 10 },
    "driven Q with negative force": { view: 0, forceSite: 1, frequency: resonance[1], phase: 180, scale: 10 },
  },
  vortex: {
    "initial lower seam": { time: 0, slice: 0, layer: 0 },
    "initial upper seam": { time: 0, slice: vortexGrid, layer: 0 },
    "initial probe A": { time: 0, slice: 2, layer: 0 },
    "initial probe B, slice only": { time: 0, slice: 6, layer: 2 },
    "probe A at 1": { time: 1, slice: 2, layer: 0 },
    "probe B at 1, slice only": { time: 1, slice: 6, layer: 2 },
    "late shell only": { time: vortexLastTime, slice: 0, layer: 1 },
    "late upper seam": { time: vortexLastTime, slice: vortexGrid, layer: 0 },
  },
};

function displayedFrame(frame: SceneFrame): SceneFrame {
  // Match the handedness transform at the lab renderer entry point.
  const display = ([x, y, z]: Vec3): Vec3 => frame.verticalAxis === "z" ? [x, z, y] : [x, y, -z];
  const marks = frame.marks.map((mark): Mark => {
    if (mark.kind === "text") return { ...mark, position: display(mark.position) };
    if (mark.kind === "ball") return { ...mark, center: display(mark.center) };
    return { ...mark, points: mark.points.map(display) };
  });
  return { ...frame, marks, fit: frame.fit.map(display), verticalAxis: undefined };
}

function markPoints(mark: Mark): Vec3[] {
  if (mark.kind === "text") return [mark.position];
  if (mark.kind === "ball") return [mark.center];
  return mark.points;
}

function assertFinitePoint(point: Vec3, context: string) {
  assert.ok(point.length === 3 && point.every(Number.isFinite), `${context}: finite XYZ`);
}

function assertViewport(x: number, y: number, context: string, radius = 0) {
  assert.ok(Number.isFinite(radius) && radius >= 0, `${context}: invalid projected radius`);
  assert.ok(x - radius >= 0 && x + radius <= SCENE_WIDTH && y - radius >= 0 && y + radius <= SCENE_HEIGHT,
    `${context}: projected geometry at (${x}, ${y}), radius ${radius} outside viewport`);
}

for (const lab of labs) {
  test(`${lab.id} frames and readouts stay finite at sampled control limits`, () => {
    const scenarios = { initial: {}, ...samples[lab.id] };
    let maxMarks = 0;
    let peak = { geometry: 0, scenario: "" };
    for (const [name, overrides] of Object.entries(scenarios)) {
      const context = `${lab.id}, ${name}`;
      const values = { ...initialValues(lab), ...overrides };
      const frame = lab.frame(values);
      assert.ok(frame.marks.length && frame.fit.length, context);
      for (const point of frame.fit) assertFinitePoint(point, `${context}, fit`);
      for (const axis of [0, 1, 2]) {
        const coordinates = frame.fit.map(point => point[axis]);
        assert.ok(Math.max(...coordinates) > Math.min(...coordinates), `${context}: nonzero fit span on axis ${axis}`);
      }
      for (const mark of frame.marks) {
        const points = markPoints(mark);
        const minimum = mark.kind === "face" ? 3 : mark.kind === "line" ? 2 : 1;
        assert.ok(points.length >= minimum, `${context}: enough points for ${mark.kind}`);
        for (const point of points) assertFinitePoint(point, `${context}, ${mark.kind}`);
        if (mark.kind === "ball") assert.ok(Number.isFinite(mark.radius) && mark.radius > 0, `${context}: radius`);
        if (mark.kind === "line" && mark.width !== undefined) {
          assert.ok(Number.isFinite(mark.width) && mark.width > 0, `${context}: width`);
        }
        if (mark.kind !== "text" && mark.opacity !== undefined) {
          assert.ok(mark.opacity >= 0 && mark.opacity <= 1, `${context}: opacity`);
        }
        if (typeof mark.paint === "object") {
          assert.ok(mark.paint.temperature >= 0 && mark.paint.temperature <= 1, `${context}: temperature paint`);
        }
      }

      const readings = lab.readouts(values);
      assert.ok(readings.length > 0, `${context}: readouts present`);
      for (const { label, value } of readings) {
        if (lab.id === "em" && label === "Angle between fluxes" && value === "Undefined at zero flux") continue;
        if (lab.id === "fluids" && label === "Tembus pertama setelah pelepasan" && value === "Belum mencapai bidang") continue;
        assert.match(value, /\d/u, `${context}, ${label}`);
        assert.doesNotMatch(value, /\b(?:nan|infinity|undefined|null)\b|∞/iu, `${context}, ${label}`);
      }
      if (lab.id === "em") assert.ok(detectorFluxComponents(values).every(Number.isFinite), `${context}: detector components`);
      if (overrides === zeroFlux) {
        assert.equal(readings.find(reading => reading.label === "Angle between fluxes")?.value, "Undefined at zero flux");
      }

      const displayed = displayedFrame(frame);
      for (const camera of [lab.camera, { ...lab.camera, yaw: lab.camera.yaw + Math.PI, pitch: 1.24 }]) {
        const fit = fitCamera(displayed, camera);
        assertFinitePoint(fit.center, `${context}, camera center`);
        assert.ok(Number.isFinite(fit.distance) && fit.distance > 0, `${context}: camera distance`);
        assert.ok(Number.isFinite(fit.scale) && fit.scale > 0, `${context}: camera scale`);
        for (const point of [...displayed.fit, ...displayed.marks.flatMap(markPoints)]) {
          const { x, y } = fit.project(point);
          assertViewport(x, y, `${context}, fitted point`);
        }

        const projected = projectScene(displayed, "3d", "xy", false, camera);
        for (const mark of projected.drawing) {
          if (mark.kind === "ball") {
            assertViewport(mark.x, mark.y, `${context}, projected ball`, mark.radius);
            continue;
          }
          const coordinates = mark.kind === "line" && mark.arrow ? `${mark.points} ${mark.arrow}` : mark.points;
          for (const pair of coordinates.split(" ")) {
            const [x, y] = pair.split(",").map(Number);
            assertViewport(x, y, `${context}, projected ${mark.kind}`);
          }
        }
        for (const label of projected.labels) assertViewport(label.x, label.y, `${context}, projected label`);
      }
      maxMarks = Math.max(maxMarks, frame.marks.length);
      const geometry = frame.marks.filter(mark => mark.kind !== "text").length;
      if (geometry > peak.geometry) peak = { geometry, scenario: name };
    }
    console.info(`${lab.id}: ${Object.keys(scenarios).length} frames, max ${maxMarks} marks, peak ${peak.geometry} drawable marks at ${peak.scenario}`);
  });
}
