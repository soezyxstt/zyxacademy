import { strict as assert } from "node:assert";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { buildSceneFrame, effectiveScenePlane, type SceneView } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { add, defaultSceneParameters, dot, mul, resolveScene, type Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { projectScene } from "@/lib/assessment-ui-sdk/scene-3d-projection";
import { parseSafeLearningUiSpec, scene3dSpecSchema, type Scene3dSpec } from "@/lib/assessment-ui-sdk/validated-spec";
import { renderLearningUiScene3d } from "@/lib/materials/learning-ui-static";
import { detectorNormal, emChallengeSettings, fieldAt, meanFluxAt } from "./em";
import { exactFluidPosition, fluidCrossing, FLUID_SEED, FLUID_SECTION_Z, traceFluid } from "./fluids-model";
import { conductivities, heatBoxMetres, heatSolution, probeA, probeB, volumetricHeatCapacity } from "./heat";
import { vibrationLab, vibrationModes, vibrationSites, vibrationSnapshot } from "./vibration";

type Snapshot = { label: string; time: number; spec: Scene3dSpec };
type Lab = {
  id: string;
  title: string;
  spec: Scene3dSpec;
  snapshots: Snapshot[];
  verify: () => Record<string, unknown>;
  comparison: string;
};

const animation = (max: number) => ({ min: 0, max, durationSec: 6 });
const encode = (value: number) => Number(value.toFixed(6)).toString();
const distance = (a: Vec3, b: Vec3) => Math.hypot(...a.map((value, axis) => value - b[axis]));
const approx = (actual: number, expected: number, tolerance = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected} by more than ${tolerance}`);
};

function captureFrame(spec: Scene3dSpec, time: number, view: SceneView = spec.defaultView ?? "3d") {
  const parameters = defaultSceneParameters(spec);
  const model = resolveScene(spec, parameters, time);
  assert.deepEqual(model.errors, []);
  const plane = effectiveScenePlane(model, spec.view2d?.plane);
  const frame = buildSceneFrame(spec, model, parameters, time, { view, plane });
  const projected = projectScene(frame, view, plane, spec.showAxes !== false);
  return { model, frame, projected, plane };
}

function abc([x, y, z]: Vec3, time: number): Vec3 {
  const a = 1 + 0.4 * Math.sin(2 * time);
  return [a * Math.sin(z) + Math.cos(y), Math.sin(x) + a * Math.cos(z), Math.sin(y) + Math.cos(x)];
}

const seeds: Vec3[] = [[-0.7, -0.5, -0.85], [0.25, 0.4, -0.5]];
const knotStep = 0.25;
const knotCount = 7;
const flowEnd = (knotCount - 1) * knotStep;

// A fixture-only midpoint integrator supplies the data that the shipped viewer replays.
function abcAt(seed: Vec3, time: number, maxStep: number): Vec3 {
  let position = seed;
  const steps = Math.ceil(time / maxStep), step = time / steps;
  const move = (point: Vec3, velocity: Vec3, dt: number): Vec3 => [
    point[0] + velocity[0] * dt, point[1] + velocity[1] * dt, point[2] + velocity[2] * dt,
  ];
  for (let i = 0; i < steps; i++) {
    const t = i * step;
    const midpoint = move(position, abc(position, t), step / 2);
    position = move(position, abc(midpoint, t + step / 2), step);
  }
  return position;
}

function piecewiseLinear(samples: number[]) {
  const slopes = samples.slice(1).map((value, index) => (value - samples[index]) / knotStep);
  return `${encode(samples[0])}+(${encode(slopes[0])})*t` + slopes.slice(1).map((slope, index) =>
    `+(${encode(slope - slopes[index])})*max(0,t-${(index + 1) * knotStep})`).join("");
}

const tracerColors = ["secondary", "success"] as const;
const tracerPaths: [string, string, string][] = seeds.map(seed => {
  const knots = Array.from({ length: knotCount }, (_, i) => abcAt(seed, i * knotStep, 0.002));
  return [0, 1, 2].map(axis => piecewiseLinear(knots.map(knot => knot[axis]))) as [string, string, string];
});
const flowSpec: Scene3dSpec = {
  summary: "Two precomputed ABC pathlines travel through evolving velocity samples on y = ±0.9 planes.",
  animation: animation(flowEnd),
  view2d: { plane: "xz" },
  vectors: [-0.9, 0.9].flatMap((y, layer) => [-1.2, 0, 1.2].flatMap(x => [-1.2, 0, 1.2].map(z => {
    const a = "(1+0.4*sin(2*t))";
    return {
      from: [x, y, z],
      to: [`${x}+0.27*(${a}*sin(${z})+cos(${y}))`, `${y}+0.27*(sin(${x})+${a}*cos(${z}))`, `${z}+0.27*(sin(${y})+cos(${x}))`],
      color: layer === 0 ? "muted" : "primary",
    } satisfies NonNullable<Scene3dSpec["vectors"]>[number];
  }))),
  spheres: tracerPaths.map((position, i) => ({ position, radius: 0.075, trail: true, color: tracerColors[i], label: `Tracer ${i + 1}` })),
};

const flowAtEnd = captureFrame(flowSpec, flowEnd).model;
const flowSnapshot: Scene3dSpec = {
  ...flowSpec,
  // Print starts at the authored minimum. Freeze the printed spheres and export their shaped paths as segments.
  animation: { ...animation(flowEnd + 1), min: flowEnd },
  spheres: flowAtEnd.spheres.map(({ position, radius, color, label }) => ({ position, radius, color, label })),
  segments: seeds.flatMap((_, i) => {
    const trail = flowAtEnd.spheres[i].trail!;
    const knots = trail.filter((_, j) => j % ((trail.length - 1) / (knotCount - 1)) === 0);
    return knots.slice(1).map((to, j) => ({ from: knots[j], to, color: tracerColors[i] }));
  }),
};

const waveSpec: Scene3dSpec = {
  summary: "Height shows E_z for two equal plane waves traveling in +x and +y. The plotted height is field amplitude.",
  animation: animation(2 * Math.PI),
  surface: { fn: "cos(x-t)+cos(y-t)", xRange: ["-pi", "pi"], yRange: ["-pi", "pi"], steps: 18 },
  points: [{ position: [0, 0, "2*cos(t)"], label: "In-phase probe", color: "secondary" },
    { position: ["pi", 0, 0], label: "E cancellation", color: "success" }],
  view2d: { plane: "xz" },
  readouts: [
    { label: "E_z at (0, 0)", expression: "2*cos(t)", digits: 3 },
    { label: "E_z at (pi, 0)", expression: "cos(pi-t)+cos(t)", digits: 3 },
    { label: "c|B| at (pi, 0)", expression: "sqrt(cos(pi-t)^2+cos(t)^2)", digits: 3 },
  ],
};

function matchedFlow(): Snapshot {
  const color = ["secondary", "primary"] as const;
  const paths = [0, 1.5].map((phase, i) => {
    const crossing = fluidCrossing(traceFluid(FLUID_SEED, phase))!;
    assert.ok(crossing);
    const points = Array.from({ length: 17 }, (_, j) => exactFluidPosition(FLUID_SEED, phase, crossing.elapsed * j / 16));
    approx(distance(crossing.position, points.at(-1)!), 0);
    return { phase, crossing, points, color: color[i] };
  });
  const [first, second] = paths.map(path => path.crossing.position);
  assert.ok(first[0] < 0 && first[1] > 0 && second[0] < 0 && second[1] < 0);
  const collector: Vec3[] = [[-0.88, -0.88, FLUID_SECTION_Z], [0, -0.88, FLUID_SECTION_Z],
    [0, 0, FLUID_SECTION_Z], [-0.88, 0, FLUID_SECTION_Z]];
  return { time: 0, label: "Same collector decision, two prerecorded releases", spec: {
    summary: "The blue path, released at phase 1.5 s, reaches the green collector. The orange path misses it.",
    view2d: { plane: "xy" },
    points: paths.map(path => ({ position: path.crossing.position, label: `${path.phase} s release`, color: path.color })),
    segments: [
      ...paths.flatMap(path => path.points.slice(1).map((to, j) => ({ from: path.points[j], to, color: path.color }))),
      ...collector.map((from, i) => ({ from, to: collector[(i + 1) % collector.length], color: "success" as const })),
    ],
    readouts: paths.map(path => ({ label: `${path.phase} s release, first crossing`, expression: encode(path.crossing.elapsed), unit: "s", digits: 2 })),
  } };
}

function matchedWave(): Snapshot {
  const { slice, time, phase, polarization } = emChallengeSettings;
  const settings = { phase, polarization };
  const ports = [-0.35, 0.35].map((x, index) => {
    const from: Vec3 = [x, 0.15, slice];
    return { from, id: index === 0 ? "A" : "B", now: fieldAt(from, time, settings).flux, mean: meanFluxAt(from, settings) };
  });
  const [a, b] = ports;
  assert.ok(dot(a.now, detectorNormal) < 0 && dot(a.mean, detectorNormal) > 0);
  assert.ok(dot(b.now, detectorNormal) > 0 && dot(b.mean, detectorNormal) > 0);
  return { time: 0, label: "Same two ports and signed flux at the trigger", spec: {
    summary: "Green is instantaneous flux, orange is the cycle mean, and the muted arrow is the detector normal. A reverses at the trigger.",
    showAxes: false,
    view2d: { plane: "xz" },
    points: ports.map(({ from, id }) => ({ position: from, label: id })),
    vectors: ports.flatMap(({ from, now, mean }) => [
      { from, to: add(from, mul(now, 0.18)), color: "success" },
      { from, to: add(from, mul(mean, 0.18)), color: "secondary" },
      { from, to: add(from, mul(detectorNormal, 0.42)), color: "muted" },
    ]),
    readouts: ports.flatMap(({ id, now, mean }) => [
      { label: `${id}, trigger along normal`, expression: encode(dot(now, detectorNormal)), unit: "W/m²", digits: 3 },
      { label: `${id}, mean along normal`, expression: encode(dot(mean, detectorNormal)), unit: "W/m²", digits: 3 },
    ]),
  } };
}

function matchedHeat(): Snapshot {
  const time = 30;
  const material = 0;
  const solution = heatSolution(time, material);
  const swapped = heatSolution(time, 1);
  assert.ok(solution.temperature(probeB) > solution.temperature(probeA));
  assert.ok(swapped.temperature(probeA) > swapped.temperature(probeB));
  // Factor the five rectangular-box modes to fit the expression limit.
  const indexes = [[1, 1, 1], [2, 1, 1], [1, 1, 2], [1, 2, 1], [1, 3, 1]];
  const rates = indexes.map(index => index.reduce((sum, n, axis) =>
    sum + conductivities[material][axis] * (n * Math.PI / heatBoxMetres[axis]) ** 2 / volumetricHeatCapacity, 0));
  const coefficients = [108, 46, 36, 3, 22].map((value, i) => encode(value * Math.exp(-rates[i] * time) / 130));
  const [a, b, c, d, e] = coefficients;
  const spec: Scene3dSpec = {
    summary: "Height encodes temperature above the bath. The slice passes through probe B in the original material at 30 s.",
    parameters: [{ id: "s", label: "Fraction along z", min: 0, max: 1, step: 0.05, defaultValue: probeB[2] / heatBoxMetres[2] }],
    surface: { fn: `sin(pi*x)*sin(pi*y)*sin(pi*s)*(${a}+${b}*cos(pi*x)+${c}*cos(pi*s)+${d}*cos(pi*y)+${e}*(4*cos(pi*y)^2-1))`, xRange: [0, 1], yRange: [0, 1], steps: 16 },
    points: [{ position: [probeB[0] / heatBoxMetres[0], probeB[1] / heatBoxMetres[1], (solution.temperature(probeB) - 20) / 130], label: "Probe B", color: "secondary" }],
    readouts: [probeA, probeB].flatMap((point, i) => [
      { label: `Probe ${i === 0 ? "A" : "B"}, original`, expression: encode(solution.temperature(point)), unit: "°C", digits: 2 },
      { label: `Probe ${i === 0 ? "A" : "B"}, swapped`, expression: encode(swapped.temperature(point)), unit: "°C", digits: 2 },
    ]),
  };
  const mesh = captureFrame(spec, 0).model.surfaces[0];
  for (const row of mesh.vertices) for (const [x, y, value] of row) {
    approx(20 + 130 * value, solution.temperature([x * heatBoxMetres[0], y * heatBoxMetres[1], probeB[2]]), 0.001);
  }
  return { time: 0, label: "Same box and probes, original material at 30 s", spec };
}

function matchedPlate(): Snapshot {
  const controls = Object.fromEntries(vibrationLab.controls.map(control => [control.id, control.initial]));
  const [heave, roll] = vibrationSnapshot({ ...controls, view: 2, phase: 0 });
  const upper = vibrationModes[1].vector;
  const node = -upper[0] / upper[1];
  const width = 0.95, length = 1.23, scale = 10;
  const move = (x: number, z: number): Vec3 => [x, scale * heave + z * Math.sin(scale * roll), z * Math.cos(scale * roll)];
  const rim = [move(-length, -width), move(length, -width), move(length, width), move(-length, width)];
  const sites = Object.entries(vibrationSites).map(([label, [x, z]]) => ({ label, position: move(x, z), motion: heave + z * roll, offset: z }));
  const [a, b, p, q] = sites;
  assert.ok(a.motion * b.motion < 0 && Math.abs(p.offset - node) < Math.abs(q.offset - node));
  return { time: 0, label: "Same chassis, upper mode at phase zero", spec: {
    summary: "Motion is drawn at 10×. Pad P is beside the nodal line and sensors A and B move in opposite directions.",
    view2d: { plane: "yz" },
    points: sites.map(({ label, position }) => ({ label, position, color: label === "A" || label === "B" ? "secondary" : "success" })),
    segments: [...rim.map((from, index) => ({ from, to: rim[(index + 1) % rim.length] })),
      { from: move(-length, node), to: move(length, node), color: "muted", label: "Node" }],
    bonds: [-0.74, 0.74].map(z => ({ from: [0, -0.55, z], to: move(0, z), style: "spring" })),
    readouts: sites.map(({ label, motion }) => ({ label: `${label}, vertical motion`, expression: encode(1000 * motion), unit: "mm", digits: 2 })),
  } };
}

const heatTime = 5;
const heatSpec: Scene3dSpec = {
  summary: "The selected XY section of a cooling unit cube. Height measures temperature excess from 300 to 380 K.",
  animation: animation(12),
  parameters: [{ id: "sliceZ", label: "Slice z", unit: "m", min: 0, max: 1, step: 0.05, defaultValue: 0.5 }],
  surface: { fn: "exp(-0.03*pi^2*t)*sin(pi*x)*sin(pi*y)*sin(pi*sliceZ)", xRange: [0, 1], yRange: [0, 1], steps: 18 },
  points: [{ position: [0, 0, 0], label: "300 K", color: "muted" }, { position: [0, 0, 1], label: "380 K", color: "muted" }],
  readouts: [{ label: "Section center", expression: "300+80*exp(-0.03*pi^2*t)*sin(pi*sliceZ)", unit: "K", digits: 2 }],
};
const steadyHeatSpec: Scene3dSpec = {
  summary: "Steady one-dimensional conduction through a slab. The profile and signed flux come from the native thermal model.",
  thermalFields: [{ label: "Slab", hot: 380, cold: 300, thickness: 1, area: 1, conductivity: 4 }],
};

// Linearized spring energy is 1/2 (6(h+roll)^2 + 2(h-roll)^2). Mass and roll inertia are 3 kg and 1 kg m^2.
const plateEigenvalues = [(16 - 4 * Math.sqrt(7)) / 3, (16 + 4 * Math.sqrt(7)) / 3];
const modeFrequencies = plateEigenvalues.map(Math.sqrt);
const amplitude = [0.12, 0.035];
const rollAmplitude = plateEigenvalues.map((lambda, i) => (3 * lambda - 8) * amplitude[i] / 4);
const modes = (coefficients: number[]) => coefficients.map((value, i) =>
  `(${encode(value)})*cos(${encode(modeFrequencies[i])}*t)`).join("+");
const heave = modes(amplitude);
const roll = modes(rollAmplitude);
const attachment = (x: number, z: number): [number, string, string] =>
  [x, `${heave}-(${z})*sin(${roll})`, `${z}*cos(${roll})`];
const corners = [attachment(-1.6, -1), attachment(1.6, -1), attachment(1.6, 1), attachment(-1.6, 1)];
const plateSpec: Scene3dSpec = {
  summary: "Rigid plate on asymmetric springs. The wireframe replays both closed-form normal modes in heave and roll.",
  animation: animation(8),
  view2d: { plane: "yz" },
  segments: [...corners.map((from, i) => ({ from, to: corners[(i + 1) % corners.length], color: "primary" as const })),
    { from: [-1.6, -0.65, -1], to: [1.6, -0.65, -1], color: "muted" },
    { from: [-1.6, -0.65, 1], to: [1.6, -0.65, 1], color: "muted" }],
  spheres: corners.map((position, i) => ({ position, radius: 0.045, color: "primary", label: i === 0 ? "Plate" : undefined })),
  bonds: [-1, 1].map((z, side) => ({ from: [0, -0.65, z], to: attachment(0, z), style: "spring", color: side ? "success" : "secondary" })),
  readouts: [
    { label: "Heave", expression: heave, unit: "m", digits: 3 },
    { label: "Roll", expression: roll, unit: "rad", digits: 3 },
    { label: "Vertical travel at left edge", expression: attachment(0, -1)[1], unit: "m", digits: 3 },
    { label: "Vertical travel at right edge", expression: attachment(0, 1)[1], unit: "m", digits: 3 },
  ],
};

const labs: Lab[] = [
  {
    id: "flow", title: "Unsteady ABC flow", spec: flowSpec,
    snapshots: [{ label: "Two pathlines and velocity samples at t = 1.5", time: flowEnd, spec: flowSnapshot }],
    verify() {
      const full = captureFrame(flowSpec, flowEnd);
      assert.equal(full.model.lines.length, 18);
      assert.deepEqual(full.model.spheres.map(body => body.trail?.length), [25, 25]);
      const velocity = abc(full.model.lines[0].from, flowEnd);
      full.model.lines[0].to.forEach((value, axis) => approx(value - full.model.lines[0].from[axis], 0.27 * velocity[axis]));
      assert.notDeepEqual(captureFrame(flowSpec, 0).model.lines[0].to, full.model.lines[0].to);
      const errors = Array.from({ length: 61 }, (_, i) => i * flowEnd / 60).flatMap(time => {
        const { model } = captureFrame(flowSpec, time);
        return seeds.map((seed, i) => distance(model.spheres[i].position, abcAt(seed, time, 0.0005)));
      });
      const maxReplayError = Math.max(...errors);
      assert.ok(maxReplayError < 0.03, `Path replay error: ${maxReplayError}`);
      return { vectorSamples: 18, tracers: 2, knotsPerTracer: knotCount, shapeSamplesPerTrail: 25, maxReplayError, testedPositions: errors.length };
    },
    comparison: "The SVG can play two precomputed tracks and time-varying velocity arrows within its 24-vector budget. The advanced flow model computes trajectories and first crossings for its authored release phases. WebGL supplies depth testing for the resulting geometry. The ABC paths here use seven knots each.",
  },
  {
    id: "wave", title: "3D electromagnetic wave interference", spec: waveSpec,
    snapshots: [{ label: "Electric-field height at t = 0", time: 0, spec: waveSpec }],
    verify() {
      const view = captureFrame(waveSpec, 0);
      assert.equal(view.projected.drawing.filter(mark => mark.kind === "face").length, 324);
      assert.deepEqual(view.frame.readouts.map(row => row.value), [2, 0, Math.SQRT2]);
      approx(view.model.surfaces[0].vertices[9][9][2], 2);
      approx(view.model.surfaces[0].vertices[18][9][2], 0);
      approx(captureFrame(waveSpec, Math.PI / 2).model.surfaces[0].vertices[9][9][2], 0);
      const side = captureFrame(waveSpec, 0, "2d");
      assert.equal(side.plane, "xz");
      assert.equal(side.projected.drawing.filter(mark => mark.kind === "line").length, 7);
      return { surfaceCells: 324, surfaceVertices: 361, sideTracesAcrossY: 7, electricPeak: 2, electricCancellation: 0, scaledMagneticAtCancellation: Math.SQRT2 };
    },
    comparison: "A readable amplitude surface shows electric reinforcement and cancellation. A separate magnetic readout shows that electric cancellation leaves a magnetic field. The XZ view draws projected traces across y. A vector field with two source directions, polarizations and spatial probes needs a field model. Depth-tested glyphs are a renderer capability.",
  },
  {
    id: "heat", title: "Transient 3D heat transfer", spec: heatSpec,
    snapshots: [
      { label: "Cube section at z = 0.5 m and t = 5 s", time: heatTime, spec: heatSpec },
      { label: "Native steady slab and temperature profile", time: 0, spec: steadyHeatSpec },
    ],
    verify() {
      const start = captureFrame(heatSpec, 0);
      const cooling = captureFrame(heatSpec, heatTime);
      const wallSpec = { ...heatSpec, parameters: heatSpec.parameters?.map(parameter => ({ ...parameter, defaultValue: 0 })) };
      const atWall = captureFrame(wallSpec, heatTime);
      const temperature = 300 + 80 * Math.exp(-0.03 * Math.PI ** 2 * heatTime);
      approx(start.frame.readouts[0].value!, 380);
      approx(cooling.frame.readouts[0].value!, temperature);
      approx(300 + cooling.model.surfaces[0].vertices[9][9][2] * 80, temperature);
      approx(atWall.frame.readouts[0].value!, 300);
      assert.ok(atWall.model.surfaces[0].vertices.flat().every(point => Math.abs(point[2]) < 1e-8));
      const steady = captureFrame(steadyHeatSpec, 0);
      const profile = captureFrame(steadyHeatSpec, 0, "2d");
      assert.equal(profile.plane, "profile");
      assert.ok(profile.projected.drawing.some(mark => mark.kind === "line" && mark.width === 3));
      return { initialCenterK: 380, at5sCenterK: temperature, wallK: 300, steadyHeatRateW: steady.model.thermalFields[0].rate, steadyFluxWm2: steady.model.thermalFields[0].flux };
    },
    comparison: "An authored analytic solution gives an exact selectable slice for this single eigenmode. Native slab conduction also gives a clean 2D profile and direct heat rate and flux. General transient boundaries, interior temperatures and flux need a solver or sampled field. A cutaway or volume view needs its associated geometry and rendering.",
  },
  {
    id: "plate", title: "Coupled two-degree-of-freedom plate", spec: plateSpec,
    snapshots: [{ label: "Heave and roll at t = 1.2 s", time: 1.2, spec: plateSpec },
      { label: "YZ end view at the same instant", time: 1.2, spec: { ...plateSpec, defaultView: "2d" } }],
    verify() {
      for (const time of [0, 0.8, 1.2, 2.5, 5]) {
        const { frame, model } = captureFrame(plateSpec, time);
        const [a, b, c, d] = model.spheres.map(body => body.position);
        [distance(a, b), distance(c, d)].forEach(length => approx(length, 3.2));
        [distance(a, d), distance(b, c)].forEach(length => approx(length, 2));
        [distance(a, c), distance(b, d)].forEach(length => approx(length, Math.hypot(3.2, 2)));
        approx((a[1] + d[1]) / 2, frame.readouts[0].value!);
        approx(Math.atan2(a[1] - d[1], d[2] - a[2]), frame.readouts[1].value!);
        approx(a[1], frame.readouts[2].value!);
        approx(d[1], frame.readouts[3].value!);
      }
      assert.equal(captureFrame(plateSpec, 1.2, "2d").plane, "yz");
      return { frequenciesRadPerSecond: modeFrequencies, evaluatedTimes: 5,
        readoutsAt1_2Seconds: captureFrame(plateSpec, 1.2).frame.readouts.map(row => ({ label: row.label, value: row.value })) };
    },
    comparison: "An SVG wireframe with shaped springs can expose both coupled modes, signed travel and a clear end view. The closed-form motion is encoded in expressions. Changing mass, supports, damping or forcing needs a corresponding model. A shaded rigid plate with occlusion needs solid geometry and depth handling.",
  },
];

function renderSnapshot({ label, spec, time }: Snapshot) {
  const staged = spec.animation ? { ...spec, animation: { ...spec.animation, min: time } } : spec;
  const markup = renderLearningUiScene3d(staged);
  assert.match(markup, /<svg[^>]*viewBox="0 0 520 330"[^>]*role="img"/);
  assert.match(markup, /<(?:polygon|polyline|circle)\b/);
  assert.doesNotMatch(markup, /(?:NaN|Infinity)/);
  return { label, markup, staticSvgBytes: new TextEncoder().encode((markup.match(/<svg\b.*?<\/svg>/gs) ?? []).join("")).length };
}

function measure(spec: Scene3dSpec) {
  const end = spec.animation?.max ?? 0;
  for (let i = 0; i < 12; i++) captureFrame(spec, end * (i + 1) / 12);
  const samples = Array.from({ length: 60 }, (_, i) => {
    const then = performance.now();
    captureFrame(spec, end * (i + 1) / 60);
    return performance.now() - then;
  }).sort((a, b) => a - b);
  return { cpuP50Ms: (samples[29] + samples[30]) / 2, cpuP95Ms: samples[Math.ceil(samples.length * 0.95) - 1], samples: samples.length };
}

const out = join(process.cwd(), "artifacts/visual-quality/engineering-advanced-production-svg");
await mkdir(out, { recursive: true });

const sources = labs.map(lab => ({ type: "scene_3d", id: lab.id, title: lab.title, spec: lab.spec }));
assert.ok(parseSafeLearningUiSpec({ version: 1, blocks: sources }), "Shared learning UI validator rejected the fixtures");
assert.ok(!scene3dSpecSchema.safeParse({ ...flowSpec, vectors: Array.from({ length: 25 }, () => flowSpec.vectors![0]) }).success);
assert.ok(!scene3dSpecSchema.safeParse({ ...waveSpec, surface: { ...waveSpec.surface, steps: 19 } }).success);

const result = labs.map(lab => {
  const evidence = lab.verify();
  const frames = lab.snapshots.map(renderSnapshot);
  return {
    id: lab.id, title: lab.title, comparison: lab.comparison, evidence,
    specBytes: new TextEncoder().encode(JSON.stringify(lab.spec)).length,
    timing: measure(lab.spec), frames,
  };
});
const matched = [matchedFlow(), matchedWave(), matchedHeat(), matchedPlate()].map(snapshot => {
  assert.ok(parseSafeLearningUiSpec({ blocks: [{ type: "scene_3d", spec: snapshot.spec }] }));
  return { ...renderSnapshot(snapshot), readouts: captureFrame(snapshot.spec, snapshot.time).frame.readouts };
});

const details = result.map(({ frames, ...item }) => ({ ...item, frames: frames.map(({ label, staticSvgBytes }) => ({ label, staticSvgBytes })) }));
const style = `<style>
  main { font-family: var(--font-sans, system-ui, sans-serif); color: var(--foreground, #182534); }
  section { padding-block: 10px; border-bottom: 1px solid var(--border, #ccd5dc); }
  h2 { font-size: 1.12rem; margin: 0 0 8px; }
  p { margin: 6px 0; }
  .frames { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 290px), 1fr)); gap: 12px; }
  figure { min-width: 0; margin: 0; }
  figcaption { font-weight: 600; }
  svg { display: block; background: white; border: 1px solid #ccd5dc; border-radius: 6px; margin: 6px 0; }
  .diktat-thermal-figures { display: flex; gap: 6px; flex-wrap: wrap; }
  .diktat-thermal-figures > div { flex: 1 1 140px; }
  table { border-collapse: collapse; font-size: 0.84rem; }
  td, th { padding: 4px; text-align: left; border-bottom: 1px solid var(--border, #ccd5dc); }
</style>`;
const gallery = result.map(item => `<section id="${item.id}"><h2>${item.title}</h2><div class="frames">${item.frames.map(frame =>
  `<figure><figcaption>${frame.label}</figcaption>${frame.markup}</figure>`).join("")}</div><p>${item.comparison}</p></section>`).join("");

const htmlDocument = (title: string, body: string) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title>${style}<main>${body}</main></html>\n`;
const matchedGallery = matched.map(frame => `<section><h2>${frame.label}</h2>${frame.markup}</section>`).join("");
await writeFile(join(out, "comparison.html"), htmlDocument("Current SVG engineering baseline", gallery));
const matchedPath = join(out, "matched-challenges.html");
await writeFile(matchedPath, htmlDocument("Current SVG at the advanced labs' inputs", matchedGallery));
const browserChecks = process.argv.includes("--capture") ? await captureBrowser() : undefined;
await writeFile(join(out, "baseline.json"), `${JSON.stringify({ runtime: `Bun ${Bun.version}`, timingScope: "Warm model, geometry and projection CPU only", labs: details,
  matchedChallenges: matched.map(({ label, staticSvgBytes, readouts }) => ({ label, staticSvgBytes, readouts })), browserChecks }, null, 2)}\n`);
console.table(details.map(item => ({ id: item.id, specBytes: item.specBytes, p50Ms: item.timing.cpuP50Ms.toFixed(2), p95Ms: item.timing.cpuP95Ms.toFixed(2) })));

async function captureBrowser() {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? "/usr/bin/google-chrome" });
  try {
    const results = [];
    for (const width of [380, 728]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const errors: string[] = [];
      page.on("pageerror", error => errors.push(error.message));
      try {
        await page.goto(pathToFileURL(matchedPath).href);
        const view = await page.locator("svg[role=img]").evaluateAll(figures => ({
          figures: figures.map(figure => ({
            width: figure.getBoundingClientRect().width,
            marks: figure.querySelectorAll("polygon,polyline,circle").length,
          })),
          height: document.documentElement.scrollHeight,
          horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
        }));
        assert.deepEqual(errors, []);
        assert.equal(view.figures.length, matched.length);
        assert.ok(view.figures.every(figure => figure.width > 0 && figure.marks > 0));
        assert.equal(view.horizontalOverflow, false);
        if (width === 728) {
          for (const [i, lab] of labs.entries()) {
            await page.locator("main > section").nth(i).screenshot({ path: join(out, `matched-${lab.id}.png`) });
          }
        }
        results.push({ chromium: browser.version(), width, ...view });
      } finally {
        await page.close();
      }
    }
    return results;
  } finally {
    await browser.close();
  }
}
