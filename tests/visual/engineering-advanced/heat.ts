import type { Mark, SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { add, axisPoint, clamp, mul, norm, type Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import type { AdvancedLab, Values } from "./contract";

export const heatBoxMetres: Vec3 = [0.12, 0.10, 0.08];
export const bathCelsius = 20;
export const volumetricHeatCapacity = 2.4e6; // J/(m³·K)
export const conductivities: [Vec3, Vec3] = [[42, 12, 3], [3, 12, 42]]; // W/(m·K), x, y, z
export const probeA: Vec3 = [0.03, 0.035, 0.06];
export const probeB: Vec3 = [0.09, 0.065, 0.02];

// Fourier coefficients in kelvin for the authored initial temperature above the bath.
// The two off-center lobes come from the first and third y modes. The second
// x and z modes make the lobes asymmetric and decay at different rates.
const modes: { index: Vec3; kelvin: number }[] = [
  { index: [1, 1, 1], kelvin: 108 },
  { index: [2, 1, 1], kelvin: 23 },
  { index: [1, 1, 2], kelvin: 18 },
  { index: [1, 2, 1], kelvin: 1.5 },
  { index: [1, 3, 1], kelvin: 22 },
];

export function heatSolution(seconds: number, material: number) {
  const conductivity = conductivities[material === 1 ? 1 : 0];
  // Constant, axis-aligned conductivity preserves the box's sine eigenfunctions.
  // Each mode decays at (kx wx² + ky wy² + kz wz²) / (rho c), in s⁻¹.
  const terms = modes.map(({ index, kelvin }) => {
    const waveNumber = index.map((n, axis) => n * Math.PI / heatBoxMetres[axis]) as Vec3;
    const rate = waveNumber.reduce((sum, wave, axis) => sum + conductivity[axis] * wave ** 2, 0) / volumetricHeatCapacity;
    const amplitude = kelvin * Math.exp(-seconds * rate);
    const modeVolume = waveNumber.reduce((volume, wave, axis) => volume * (index[axis] % 2 ? 2 / wave : 0), 1);
    return { waveNumber, amplitude, rate, modeVolume };
  });

  function temperature(point: Vec3) {
    return terms.reduce((value, { amplitude, waveNumber: [x, y, z] }) => (
      value + amplitude * Math.sin(x * point[0]) * Math.sin(y * point[1]) * Math.sin(z * point[2])
    ), bathCelsius);
  }

  function flux(point: Vec3): Vec3 {
    const gradient: Vec3 = [0, 0, 0];
    for (const { amplitude, waveNumber: [x, y, z] } of terms) {
      const a = x * point[0], b = y * point[1], c = z * point[2];
      gradient[0] += amplitude * x * Math.cos(a) * Math.sin(b) * Math.sin(c);
      gradient[1] += amplitude * y * Math.sin(a) * Math.cos(b) * Math.sin(c);
      gradient[2] += amplitude * z * Math.sin(a) * Math.sin(b) * Math.cos(c);
    }
    return gradient.map((component, axis) => -conductivity[axis] * component) as Vec3;
  }

  const excessJoules = volumetricHeatCapacity * terms.reduce((sum, term) => sum + term.amplitude * term.modeVolume, 0);
  const outwardWatts = volumetricHeatCapacity * terms.reduce((sum, term) => sum + term.amplitude * term.modeVolume * term.rate, 0);
  return { temperature, flux, excessJoules, outwardWatts, conductivity };
}

const axisNames = ["x", "y", "z"] as const;
const worldUnitsPerMetre = 40;
const fluxMetresPerWattPerSquareMetre = 2.5e-7;
const world = (point: Vec3) => point.map((coordinate, axis) => (coordinate - heatBoxMetres[axis] / 2) * worldUnitsPerMetre) as Vec3;
const points = Array.from({ length: 8 }, (_, i) => world(heatBoxMetres.map((length, axis) => i & (1 << axis) ? length : 0) as Vec3));
const line = (from: Vec3, to: Vec3, options: Pick<Extract<Mark, { kind: "line" }>, "paint" | "width" | "arrow" | "dashed" | "opacity">): Mark =>
  ({ kind: "line", points: [from, to], ...options });
const cubeEdges = points.flatMap((from, index) => [1, 2, 4].filter(mask => !(index & mask)).map(mask => (
  line(from, points[index | mask], { paint: "muted", width: 1.3, opacity: 0.55 })
)));
const probes = [
  { label: "A", point: probeA, paint: "success" },
  { label: "B", point: probeB, paint: "secondary" },
] as const;

function heatFrame(values: Values): SceneFrame {
  const solution = heatSolution(values.time, values.material);
  const axis = axisNames[values.axis];
  const at = values.slice / 100 * heatBoxMetres[values.axis];
  const [width, height] = heatBoxMetres.filter((_, index) => index !== values.axis);
  const sample = (s: number, t: number) => axisPoint(axis, at, s * width, t * height);
  const marks: Mark[] = [...cubeEdges];

  const steps = 16;
  for (let row = 0; row < steps; row++) {
    for (let column = 0; column < steps; column++) {
      const [s, t, right, top] = [column, row, column + 1, row + 1].map(index => index / steps);
      const fraction = clamp((solution.temperature(sample((s + right) / 2, (t + top) / 2)) - bathCelsius) / 110, 0, 1);
      marks.push({ kind: "face", points: [sample(s, t), sample(right, t), sample(right, top), sample(s, top)].map(world),
        paint: { temperature: Math.round(fraction * 36) / 36 } });
    }
  }
  marks.push({ kind: "line", points: [sample(0, 0), sample(1, 0), sample(1, 1), sample(0, 1), sample(0, 0)].map(world),
    paint: "primary", width: 2 });

  if (values.overlay === 1) {
    for (const s of [0.22, 0.5, 0.78]) {
      for (const t of [0.22, 0.5, 0.78]) {
        const point = sample(s, t);
        const vector = mul(solution.flux(point), fluxMetresPerWattPerSquareMetre);
        if (norm(vector) < 0.00025) continue;
        marks.push(line(world(point), world(add(point, vector)), { paint: "foreground", width: 1.8, arrow: true }));
      }
    }
  }

  for (const { label, point, paint } of probes) {
    const projected = [...point] as Vec3;
    projected[values.axis] = at;
    const center = world(point);
    const foot = world(projected);
    if (Math.abs(point[values.axis] - at) > 1e-8) {
      marks.push(line(center, foot, { paint, width: 1.3, dashed: true, opacity: 0.75 }));
    }
    marks.push({ kind: "ball", center, radius: 0.064, paint }, { kind: "text", position: center, label, paint });
  }

  for (const [index, axisName] of axisNames.entries()) {
    const end = axisPoint(axisName, heatBoxMetres[index] + 0.008);
    const tip = world(end);
    marks.push(line(points[0], tip, { paint: "foreground", width: 1.6, arrow: true, opacity: 0.75 }),
      { kind: "text", position: tip, label: axisName, paint: "foreground" });
  }

  return { marks, fit: points, axes: ["x", "y", "z"], verticalAxis: "z" };
}

function heatReadouts(values: Values) {
  const solution = heatSolution(values.time, values.material);
  const cutCm = heatBoxMetres[values.axis] * values.slice;
  const cuts = probes.map(({ point, label }) => {
    const probeCm = point[values.axis] * 100;
    const probePercent = point[values.axis] / heatBoxMetres[values.axis] * 100;
    const onSlice = Math.abs(cutCm - probeCm) < 1e-8;
    return {
      label: `Probe ${label}`,
      value: onSlice ? `${solution.temperature(point).toFixed(2)} °C` : `Slice at ${probePercent.toFixed(0)}% (${probeCm.toFixed(1)} cm)`,
    };
  });
  return [
    { label: "Slice coordinate", value: `${axisNames[values.axis]} = ${cutCm.toFixed(1)} cm` },
    ...cuts,
    { label: "Conductivity (x, y, z)", value: `${solution.conductivity.join(", ")} W/(m·K)` },
    { label: "Excess thermal energy", value: `${(solution.excessJoules / 1000).toFixed(1)} kJ` },
    { label: "Heat loss through all faces", value: `${solution.outwardWatts.toFixed(0)} W` },
    ...(values.overlay === 1 ? [{ label: "Flux arrow scale", value: "1 mm of model length per 4 kW/m²" }] : []),
  ];
}

export const heatLab: AdvancedLab = {
  id: "heat",
  title: "Transient heat conduction",
  prompt: "Slide the interior cut through probes A and B at 0 s and 30 s. Then swap the x and z conductivities and compare the same cuts at 30 s.",
  model: "The 12 × 10 × 8 cm solid has a uniform volumetric heat capacity of 2.4 MJ/(m³·K). All six faces stay at 20 °C. No heat is generated inside. Each flux component points down its temperature gradient and scales with conductivity along that axis.",
  legend: [{ label: "20 °C", color: "#2275b5" }, { label: "75 °C", color: "#f4d8a0" }, { label: "130 °C", color: "#b52a2d" }],
  camera: { yaw: 0.55, pitch: -0.67, zoom: 1.05 },
  controls: [
    { id: "time", label: "Elapsed time", min: 0, max: 120, step: 1, initial: 0, unit: "s" },
    { id: "slice", label: "Slice position", min: 0, max: 100, step: 5, initial: 40, unit: "%" },
    { id: "axis", label: "Slice plane", choices: [
      { value: 2, label: "XY (move along z)" }, { value: 1, label: "XZ (move along y)" }, { value: 0, label: "YZ (move along x)" },
    ], initial: 2 },
    { id: "material", label: "Conductivity", choices: [
      { value: 0, label: "Original" }, { value: 1, label: "Swap x and z" },
    ], initial: 0 },
    { id: "overlay", label: "Show", choices: [
      { value: 0, label: "Temperature" }, { value: 1, label: "Temperature and heat flux" },
    ], initial: 0 },
  ],
  frame: heatFrame,
  readouts: heatReadouts,
  challenge: {
    question: "Which probe is warmer at 30 s for the original solid and after swapping the x and z conductivities?",
    choices: [
      { id: "A-then-B", label: "A in the original, B after the swap" },
      { id: "B-then-A", label: "B in the original, A after the swap" },
      { id: "A-both", label: "A in both cases" },
      { id: "B-both", label: "B in both cases" },
    ],
    correct: "B-then-A",
    explanation: "A starts at 70.15 °C and B at 62.64 °C. After 30 s in the original solid, B is warmer (49.43 °C versus 44.63 °C). The temperature mode favoring A varies more along x and decays faster. Swapping the conductivities makes the mode varying more along z decay faster, leaving A warmer (42.59 °C versus 33.01 °C). The six faces read 20 °C in both cases.",
  },
  source: { label: "University of Toronto, PDE textbook: rectangular box eigenfunctions", url: "https://www.math.toronto.edu/ivrii/PDE-textbook/Chapter13/S13.2.html" },
};
