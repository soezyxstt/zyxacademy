import type { Mark, SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { triTable } from "three/addons/objects/MarchingCubes.js";
import { add, clamp, lerp, mul, norm, type Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import type { AdvancedLab, Values } from "./contract";
import { vortexFrameStep, vortexGrid, vortexIndex, vortexLastTime, vortexSnapshot, vortexViscosity, type VortexFrame } from "./vortex-model";

export const vortexIsoLevel = 0.6;
export const vortexStretchScale = 0.16;
export const vortexProbes: { name: string; point: Vec3 }[] = [
  { name: "A", point: [3, 1, 2] },
  { name: "B", point: [3, 1, 6] },
];
const initialTime = 0.5;
const initialSlice = 4;
const spacing = 2 * Math.PI / vortexGrid;
const world = (x: number, y: number, z: number): Vec3 => [x * spacing - Math.PI, y * spacing - Math.PI, z * spacing - Math.PI];
const corners: Vec3[] = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
const domain = corners.map(([x, y, z]) => world(x * vortexGrid, y * vortexGrid, z * vortexGrid));
const box: Mark[] = domain.flatMap((from, i) => [1, 2, 4].filter(bit => !(i & bit)).map(bit => ({
  kind: "line", points: [from, domain[i | bit]], paint: "muted", width: 1.1, opacity: 0.63,
})));
const shellResolution = 12;
const marchingCorners = [0, 1, 3, 2, 4, 5, 7, 6].map(index => corners[index]);
const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
// The dependency's declaration types the flattened Int32Array as a nested array.
const triangleEdges = triTable as unknown as ArrayLike<number>;
const shellFrames = new Map<number, Mark[]>();

function sampleMagnitude(magnitude: Float64Array, size: number, x: number, y: number, z: number) {
  const left = Math.floor(x);
  const bottom = Math.floor(y);
  const near = Math.floor(z);
  const sample = (dx: number, dy: number, dz: number) => magnitude[vortexIndex(size, left + dx, bottom + dy, near + dz)];
  const row = (dy: number, dz: number) => lerp(sample(0, dy, dz), sample(1, dy, dz), x - left);
  const plane = (dz: number) => lerp(row(0, dz), row(1, dz), y - bottom);
  return lerp(plane(0), plane(1), z - near);
}

function shell(frame: VortexFrame) {
  const cached = shellFrames.get(frame.time);
  if (cached) return cached;
  const { size, vorticity: [wx, wy, wz] } = frame;
  const magnitude = wx.map((x, i) => Math.hypot(x, wy[i], wz[i]));
  const faces: Mark[] = [];
  const stride = size / shellResolution;
  for (let z = 0; z < shellResolution; z++) {
    for (let y = 0; y < shellResolution; y++) {
      for (let x = 0; x < shellResolution; x++) {
        // Render from a lighter display grid. Trilinear sampling wraps at all six faces.
        const points = marchingCorners.map(([dx, dy, dz]): Vec3 => [(x + dx) * stride, (y + dy) * stride, (z + dz) * stride]);
        const samples = points.map(point => sampleMagnitude(magnitude, size, ...point));
        const mask = samples.reduce((bits, value, vertex) => value < vortexIsoLevel ? bits | (1 << vertex) : bits, 0);
        if (mask === 0 || mask === 255) continue;
        const crossing = (edge: number): Vec3 => {
          const [a, b] = edges[edge];
          const fraction = (vortexIsoLevel - samples[a]) / (samples[b] - samples[a]);
          return world(lerp(points[a][0], points[b][0], fraction), lerp(points[a][1], points[b][1], fraction), lerp(points[a][2], points[b][2], fraction));
        };
        for (let i = 16 * mask; triangleEdges[i] !== -1; i += 3) {
          faces.push({ kind: "face", points: [crossing(triangleEdges[i]), crossing(triangleEdges[i + 1]), crossing(triangleEdges[i + 2])], paint: "primary" });
        }
      }
    }
  }
  shellFrames.set(frame.time, faces);
  return faces;
}

function section(frame: VortexFrame, slice: number) {
  const marks: Mark[] = [];
  const { size } = frame;
  // Color tiles are centered on solver nodes so a probe reads the quantity drawn beneath it.
  for (let y = 0; y <= size; y++) {
    for (let x = 0; x <= size; x++) {
      const left = Math.max(0, x - 0.5);
      const right = Math.min(size, x + 0.5);
      const bottom = Math.max(0, y - 0.5);
      const top = Math.min(size, y + 0.5);
      const stretching = frame.stretching[vortexIndex(size, x, y, slice)];
      const temperature = Math.round(24 * (1 + clamp(stretching / vortexStretchScale, -1, 1))) / 48;
      marks.push({ kind: "face", points: [world(left, bottom, slice), world(right, bottom, slice), world(right, top, slice), world(left, top, slice)],
        paint: { temperature } });
    }
  }
  marks.push({ kind: "line", points: [world(0, 0, slice), world(size, 0, slice), world(size, size, slice), world(0, size, slice), world(0, 0, slice)],
    paint: "foreground", width: 1.5 });
  for (let y = 1; y < size; y += 3) {
    for (let x = 1; x < size; x += 3) {
      const i = vortexIndex(size, x, y, slice);
      const xy: Vec3 = [frame.velocity[0][i], frame.velocity[1][i], 0];
      if (norm(xy) < 0.05) continue;
      const start = world(x, y, slice + 0.025);
      marks.push({ kind: "line", points: [start, add(start, mul(xy, 0.95))], paint: "foreground", width: 1.7, arrow: true });
    }
  }
  return marks;
}

function current(values: Values) {
  return {
    frame: vortexSnapshot(values.time),
    slice: Math.min(vortexGrid, Math.max(0, Math.round(values.slice))),
    showShell: values.layer !== 2,
    showSlice: values.layer !== 1,
  };
}

function vortexFrame(values: Values): SceneFrame {
  const { frame, slice, showShell, showSlice } = current(values);
  const marks = [...box];
  if (showShell) marks.push(...shell(frame));
  if (showSlice) marks.push(...section(frame, slice));
  const stations = vortexProbes.map(({ point }) => world(...point));
  marks.push({ kind: "line", points: stations, paint: "muted", width: 1.2, dashed: true });
  for (const [{ name, point }, center] of vortexProbes.map((probe, i) => [probe, stations[i]] as const)) {
    const active = showSlice && point[2] === slice;
    marks.push({ kind: "ball", center, radius: 0.085, paint: active ? "warning" : "muted" },
      { kind: "text", position: center, label: name, paint: "foreground" });
  }
  return { marks, fit: domain, axes: ["x", "y", "z"], verticalAxis: "z" };
}

function signed(value: number) {
  if (Math.abs(value) < 0.0005) return "0.000";
  return `${value > 0 ? "+" : ""}${value.toFixed(3)}`;
}

function vortexReadouts(values: Values) {
  const { frame, slice, showSlice, showShell } = current(values);
  return [
    ...(showShell ? [{ label: "Vorticity surface", value: `|ω| = ${vortexIsoLevel.toFixed(2)}` }] : []),
    ...(showSlice ? [
      { label: "XY slice", value: `z = ${(2 * slice / vortexGrid).toFixed(3)}π` },
      ...vortexProbes.filter(({ point }) => point[2] === slice).flatMap(({ name, point }) => {
        const i = vortexIndex(frame.size, ...point);
        return [
          { label: `Probe ${name} · ω·Sω`, value: signed(frame.stretching[i]) },
          { label: `Probe ${name} · vertical velocity`, value: signed(frame.velocity[2][i]) },
        ];
      }),
    ] : []),
    { label: "Mean kinetic energy", value: frame.energy.toFixed(4) },
    { label: "Viscous dissipation rate", value: (2 * vortexViscosity * frame.enstrophy).toFixed(4) },
  ];
}

export const vortexCase: AdvancedLab = {
  id: "vortex",
  title: "Taylor-Green vortex decay",
  prompt: "Orbit to locate probes A and B, which have the same x and y but different heights. Move the XY slice through each probe at t = 0 and t = 1. Compare the local stretching signs while the kinetic energy of the entire box falls.",
  model: "Unforced incompressible flow in a periodic cube of side 2π. A 16³ Fourier grid with fourth-order time stepping follows the early evolution at Re = 20 through t = 4. All quantities are nondimensional. The slice shows ω·Sω, the local enstrophy production from strain, with in-plane velocity arrows.",
  legend: [
    { label: "Vorticity surface |ω| = 0.60", color: "var(--brand-primary)" },
    { label: "Compression (−0.16)", color: "#2275b5" },
    { label: "Zero", color: "#f4d8a0" },
    { label: "Stretching (+0.16)", color: "#b52a2d" },
  ],
  camera: { yaw: 0.68, pitch: -0.62, zoom: 1 },
  controls: [
    { id: "time", label: "Nondimensional time", min: 0, max: vortexLastTime, step: vortexFrameStep, initial: initialTime },
    { id: "slice", label: "XY slice height (grid index)", min: 0, max: vortexGrid, step: 1, initial: initialSlice },
    { id: "layer", label: "Layers", initial: 0, choices: [
      { value: 0, label: "Vorticity and slice" }, { value: 1, label: "Vorticity only" }, { value: 2, label: "XY slice only" },
    ] },
  ],
  frame: vortexFrame,
  readouts: vortexReadouts,
  challenge: {
    question: "Which probes show positive stretching at t = 0 and at t = 1, respectively?",
    choices: [
      { id: "a-then-both", label: "A only, then both" },
      { id: "b-then-both", label: "B only, then both" },
      { id: "both-then-a", label: "Both, then A only" },
      { id: "both-then-b", label: "Both, then B only" },
    ],
    correct: "b-then-both",
    explanation: "At z = π/4, A changes from −0.088 to +0.103. At z = 3π/4, B starts at +0.088 and has +0.120 at t = 1. Positive ω·Sω means strain locally adds to enstrophy. Viscosity dissipates kinetic energy across the cube as a whole.",
  },
  source: { label: "Brachet et al. (1983), Taylor-Green initial velocity and spectral formulation", url: "https://www.lps.ens.fr/~brachet/files/Publications_%26_Reprints_files/TYGStatPhys.pdf" },
};
