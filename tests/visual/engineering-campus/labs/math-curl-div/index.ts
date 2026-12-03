import type {
  AngleArc, CampusLabel, CampusLab, CampusLinked2d, CampusSceneData, CurvePrimitive, FieldVector,
  ScalarRange, SolidPrimitive, Vec3, VectorField,
} from "../../contract";
import { colormapHex } from "../../engine/colormaps";
import {
  coefficientLimit, defaults, fieldAt, normalFlux, presets, probeLimits, sampleModel, streamlineAt, TAU,
  type CurlDivFrame,
} from "./model";

const colormap = "viridis";
const magnitudeRange: ScalarRange = [0, 5];
const color = { outward: "#e05344", inward: "#327fea", circulation: "#ca8a24" };
const bounds = { min: [-2.15, -2.15, -1.5], max: [2.15, 2.15, 1.5] } satisfies CampusSceneData["bounds"];
const xAxis: Vec3 = [1, 0, 0];
const yAxis: Vec3 = [0, 1, 0];
const zAxis: Vec3 = [0, 0, 1];
const grid = [-1.5, -0.5, 0.5, 1.5];
const planes = [-0.95, 0, 0.95];
const lattice = planes.flatMap(z => grid.flatMap(y => grid.map((x): Vec3 => [x, y, z])));
const seeds: Vec3[] = [[0.6, 0, -0.62], [-0.75, 0, -0.32], [0.83, 0, 0.38], [-1.02, 0, 0.7]];
const fluxNormals: Vec3[] = [-0.65, 0, 0.65].flatMap((z, band) =>
  Array.from({ length: 6 }, (_, i): Vec3 => {
    const angle = TAU * (i + band / 3) / 6;
    const r = Math.sqrt(1 - z * z);
    return [r * Math.cos(angle), r * Math.sin(angle), z];
  }),
).concat([zAxis, [0, 0, -1]]);

function offset([x, y, z]: Vec3, [dx, dy, dz]: Vec3, length: number): Vec3 {
  return [x + length * dx, y + length * dy, z + length * dz];
}

function fieldArrow(frame: CurlDivFrame, origin: Vec3): FieldVector {
  const field = fieldAt(frame.field, origin);
  const scalar = Math.hypot(...field);
  if (scalar === 0) return { origin, dir: field, scalar, length: 0 };
  const [x, y, z] = field;
  return { origin, dir: [x / scalar, y / scalar, z / scalar], scalar, length: 0.11 + 0.46 * Math.sqrt(scalar / magnitudeRange[1]) };
}

function flowRibbons({ field, phase }: CurlDivFrame): CurvePrimitive[] {
  if (field.fieldType !== 3 && field.alpha === 0 && field.beta === 0) return [];
  return seeds.flatMap((seed, index) => {
    const halfDuration = field.fieldType === 3 ? 1.55 / seed[0] ** 2
      : 1 / Math.max(0.35, 3.2 * Math.abs(field.alpha), 0.43 * Math.abs(field.beta));
    const position = (u: number) => streamlineAt(field, seed, halfDuration * (2 * u - 1));
    const elapsed = phase / (2 * halfDuration) + index / seeds.length;
    const start = 0.86 * (elapsed - Math.floor(elapsed));
    const points = Array.from({ length: 41 }, (_, i) => position(i / 40));
    const ribbon = Array.from({ length: 9 }, (_, i) => position(start + 0.14 * i / 8));
    const scalars = (path: Vec3[]) => path.map(point => Math.hypot(...fieldAt(field, point)));
    return [
      { id: `streamline-${index}`, points, radius: 0.008, material: { color: "#749ba4", opacity: 0.56, unlit: true } },
      { id: `flow-ribbon-${index}`, points: ribbon, radius: 0.021, colormap, scalarRange: magnitudeRange, scalars: scalars(ribbon), arrowEnd: true },
    ];
  });
}

function paddlewheel({ center, radius, paddleAngle }: CurlDivFrame): SolidPrimitive[] {
  // A brass cap on a single blade makes even a partial turn visible.
  const radials = Array.from({ length: 4 }, (_, i) => {
    const angle = paddleAngle + i * Math.PI / 2;
    return { angle, direction: [Math.cos(angle), Math.sin(angle), 0] as Vec3 };
  });
  return [
    { id: "gaussian-sphere", kind: "sphere", center, radius, material: "glass" },
    {
      id: "paddle-hub", kind: "cylinder", from: offset(center, zAxis, -0.19 * radius),
      to: offset(center, zAxis, 0.19 * radius), radiusTop: 0.23 * radius, material: "brass",
    },
    ...radials.map(({ angle, direction }, i): SolidPrimitive => ({
      id: `paddle-${i}`, kind: "box", material: "steel", center: offset(center, direction, 0.45 * radius),
      size: [0.56 * radius, 0.085 * radius, 0.25 * radius], rotation: [0, 0, angle],
    })),
    {
      id: "paddle-marker", kind: "box", material: "brass",
      center: offset(offset(center, radials[0].direction, 0.67 * radius), zAxis, 0.12 * radius),
      size: [0.105 * radius, 0.097 * radius, 0.055 * radius], rotation: [0, 0, radials[0].angle],
    },
  ];
}

function curlArrow({ center, radius, curlZ }: CurlDivFrame): FieldVector[] {
  if (curlZ === 0) return [];
  const dir: Vec3 = [0, 0, Math.sign(curlZ)];
  return [{ origin: offset(center, dir, radius * 0.22), dir, length: radius + 0.1 * Math.abs(curlZ), color: color.circulation }];
}

function surfaceFlux({ field, center, radius }: CurlDivFrame): VectorField {
  return {
    id: "surface-flux", shaftRadius: 0.011, headRadius: 0.027, headLengthRatio: 0.36,
    vectors: fluxNormals.flatMap(normal => {
      const point = offset(center, normal, radius);
      const scalar = normalFlux(field, point, normal);
      if (Math.abs(scalar) < 1e-9) return [];
      const sign = Math.sign(scalar);
      const length = 0.065 + 0.17 * Math.sqrt(Math.abs(scalar));
      const dir: Vec3 = [sign * normal[0], sign * normal[1], sign * normal[2]];
      // Straddle the surface so both incoming and outgoing arrows remain visible.
      return [{ origin: offset(point, dir, -length / 2), dir, length, scalar, color: sign > 0 ? color.outward : color.inward }];
    }),
  };
}

function circulationLoop({ center, radius, circulation }: CurlDivFrame): AngleArc {
  const direction = Math.sign(circulation);
  return {
    id: "circulation-loop", center, normal: zAxis, startDir: xAxis, radius,
    angleRad: direction === 0 ? TAU : direction * TAU * 0.94,
    arrowEnd: direction !== 0, label: "Γ", color: color.circulation,
  };
}

const decimal = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 3 });
const format = (value: number) => decimal.format(Math.abs(value) < 0.0005 ? 0 : value);
const measurements = ({ divergence, curlZ, flux, circulation }: CurlDivFrame) => [
  { label: "Divergensi", tex: "\\nabla\\cdot\\mathbf F", value: divergence, emphasis: true },
  { label: "Curl sepanjang z", tex: "(\\nabla\\times\\mathbf F)_z", value: curlZ, emphasis: true },
  { label: "Fluks total", tex: "\\Phi", value: flux },
  { label: "Sirkulasi", tex: "\\Gamma", value: circulation },
];

const xyTitle = "Irisan XY pada z = 0";
function linkedDiagram(frame: CurlDivFrame, vectors: FieldVector[]): CampusLinked2d {
  const scale = 60;
  const px = (x: number) => 160 + scale * x;
  const py = (y: number) => 137 - scale * y;
  const coordinate = (value: number) => value.toFixed(2);
  const xy = (x: number, y: number) => `${coordinate(x)} ${coordinate(y)}`;
  const plotColor = "var(--status-warning)";
  const arrows = vectors.map(({ origin: [x, y], dir: [dx, dy], length, scalar }) => {
    if (!length) return "";
    const ink = colormapHex(colormap, scalar ?? 0, magnitudeRange);
    const ax = px(x + dx * length), ay = py(y + dy * length);
    const baseX = ax - 6 * dx, baseY = ay + 6 * dy;
    return `<path d="M${xy(px(x), py(y))}L${xy(baseX, baseY)}" stroke="${ink}" stroke-width="2" stroke-linecap="round"/>
      <path d="M${xy(ax, ay)}L${xy(baseX - 3 * dy, baseY - 3 * dx)}L${xy(baseX + 3 * dy, baseY + 3 * dx)}Z" fill="${ink}"/>`;
  }).join("");
  const { center, radius, divergence, curlZ, circulation, showProbes } = frame;
  const cx = px(center[0]), cy = py(0), r = radius * scale;
  const sign = Math.sign(circulation);
  const loop = showProbes ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${plotColor}" stroke-width="1.6" stroke-dasharray="3 3"/>
    ${sign === 0 ? "" : `<path d="M${xy(cx + sign * 5, cy - r + 4)}L${xy(cx - sign * 5, cy - r)}L${xy(cx + sign * 5, cy - r - 4)}Z" fill="${plotColor}"/>`}
    <circle cx="${cx}" cy="${cy}" r="3" fill="${plotColor}"/>
    <text x="${cx + 6}" y="${cy + 13}" fill="${plotColor}">P</text>
    <text x="${cx}" y="${cy - r - 10}" text-anchor="middle" fill="${plotColor}">Γ</text>` : "";

  const bar = (label: string, value: number, max: number, y: number, ink: string) => {
    const zero = 217;
    const end = zero + 66 * value / max;
    return `<text x="16" y="${y + 4}" fill="var(--foreground)">${label}</text>
      <path d="M151 ${y}H283" stroke="var(--border)" stroke-width="6" stroke-linecap="round"/>
      <path d="M${zero} ${y}H${end}" stroke="${ink}" stroke-width="6" stroke-linecap="round"/>
      <path d="M${zero} ${y - 6}v12" stroke="var(--muted-foreground)"/>
      <text x="306" y="${y + 4}" text-anchor="end" fill="var(--foreground)">${format(value)}</text>`;
  };
  const ariaLabel = `Potongan medan dari +z. Divergensi ${format(divergence)}, curl sepanjang z ${format(curlZ)}, sirkulasi ${format(circulation)}.`;
  return {
    title: xyTitle,
    ariaLabel,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 320 337" role="img" aria-label="${ariaLabel}" font-family="inherit" font-size="13" fill="var(--muted-foreground)">
      <rect x="1" y="1" width="318" height="335" rx="10" fill="var(--surface)" stroke="var(--border)"/>
      <path d="M26 ${py(0)}H294 M160 17V265" stroke="var(--border)"/>
      <path d="M294 ${py(0)}l-6 -3v6z M160 17l-3 6h6z" fill="var(--muted-foreground)"/>
      <text x="300" y="${py(0) + 4}">x</text><text x="168" y="25">y</text>
      ${arrows}${loop}
      <path d="M16 273H304" stroke="var(--border)"/>
      ${bar("Divergensi", divergence, 3 * coefficientLimit, 294, "var(--destructive)")}
      ${bar("Curl sepanjang z", curlZ, 2 * coefficientLimit, 319, plotColor)}
    </svg>`,
  };
}

function sample(state: Record<string, number>, phaseRad: number): CampusSceneData {
  const frame = sampleModel(state, phaseRad);
  const vectors = lattice.map(origin => fieldArrow(frame, origin));
  const curl = curlArrow(frame);
  const labels: CampusLabel[] = frame.showProbes && curl.length ? [{
    id: "curl-label", position: offset(curl[0].origin, curl[0].dir, curl[0].length + 0.16),
    tex: "\\nabla\\times\\mathbf F", tone: "warning",
  }] : [];
  return {
    bounds,
    solids: frame.showProbes ? paddlewheel(frame) : [],
    curves: flowRibbons(frame),
    surfaces: [],
    vectorFields: [
      { id: "vector-field", vectors, colormap, scalarRange: magnitudeRange, shaftRadius: 0.015, headRadius: 0.043, headLengthRatio: 0.39 },
      ...(frame.showProbes ? [
        surfaceFlux(frame),
        { id: "curl-axis", vectors: curl, shaftRadius: 0.028, headRadius: 0.081, headLengthRatio: 0.25 },
      ] : []),
    ],
    coordFrames: [{ id: "axes", origin: [-1.8, -1.7, -1.1], xAxis, yAxis, zAxis, size: 0.4, labels: ["x", "y", "z"] }],
    angleArcs: frame.showProbes ? [circulationLoop(frame)] : [],
    labels,
    readouts: measurements(frame).map(readout => ({ ...readout, value: format(readout.value) })),
    linked2d: linkedDiagram(frame, vectors.filter(({ origin }) => origin[2] === 0)),
    colorbar: { label: "Besar medan |F|", unit: "", colormap, min: magnitudeRange[0], max: magnitudeRange[1], ticks: [0, 1, 2, 3, 4, 5] },
  };
}

const fieldOptions = presets.map(({ value, label, alpha, beta }) => ({
  value, label, values: { coefficientPreset: value, alpha, beta },
}));
const animation = { defaultPlaying: true, speedRadPerSec: 1, label: "Aliran medan", continuous: true };

export const mathCurlDivLab: CampusLab = {
  id: "math-curl-div",
  courseCode: "MA2021/MA2151",
  courseName: "Kalkulus Peubah Banyak / Matematika Teknik",
  discipline: "Matematika",
  sourceRef: "OpenStax Calculus Volume 3, §6.5, §6.7 dan §6.8",
  title: "Curl dan divergensi medan vektor 3D",
  subtitle: "Kincir curl dan fluks melalui bola",
  prompt: "Pilih Spiral gabungan dan geser Jari-jari probe R dari $0{,}4$ ke $0{,}8$. Menurut kamu, berapa kali lipat fluks dan sirkulasi bertambah?",
  modelNotes: "Tiga preset linear memakai $\\mathbf F=\\alpha(x,y,z)+\\beta(-y,x,0)$. Aliran geser mengikuti rumus tetap $\\mathbf F=(0,x^2,0)$. Divergensi seragam di dalam bola, jadi $\\Phi=\\frac43\\pi R^3\\nabla\\cdot\\mathbf F$. Dari teorema Stokes, kita kalikan luas cakram dengan rata-rata komponen curl sepanjang $z$. Sirkulasi positif berlawanan arah jarum jam jika dilihat dari $+z$.",
  camera: { position: [3.45, -3.55, 5.3], target: [0, 0, 0], fov: 37 },
  defaults,
  controls: [
    { id: "fieldType", kind: "select", label: "Medan vektor", options: fieldOptions },
    { id: "alpha", kind: "slider", label: "Kekuatan radial α", min: -coefficientLimit, max: coefficientLimit, step: 0.05, disabledWhen: state => state.fieldType === 3 },
    { id: "beta", kind: "slider", label: "Kekuatan pusaran β", min: -coefficientLimit, max: coefficientLimit, step: 0.05, disabledWhen: state => state.fieldType === 3 },
    { id: "probeX", kind: "slider", label: "Pusat probe x₀", min: probeLimits.x[0], max: probeLimits.x[1], step: 0.2 },
    { id: "probeR", kind: "slider", label: "Jari-jari probe R", min: probeLimits.radius[0], max: probeLimits.radius[1], step: 0.05 },
    { id: "showProbes", kind: "toggle", label: "Kincir dan bola" },
  ],
  animation,
  legend: [
    { label: "Fluks keluar", color: color.outward },
    { label: "Fluks masuk", color: color.inward },
    { label: "Curl dan sirkulasi", color: color.circulation },
  ],
  challenge: {
    question: "Pilih aliran geser $\\mathbf F=(0,x^2,0)$ dan jaga jari-jari tetap. Apa yang berubah saat kamu menggeser pusat probe dari $0{,}6$ ke $-0{,}6$?",
    choices: [
      { id: "reverse", label: "Kincir berbalik arah dan fluks total tetap nol." },
      { id: "still", label: "Kincir diam di kedua titik dan fluks total tetap nol." },
      { id: "flux", label: "Kincir tetap searah dan fluks total berubah tanda." },
      { id: "both", label: "Kincir berbalik arah dan fluks total berubah tanda." },
    ],
    correctId: "reverse",
    explanation: "Panah sejajar, tetapi laju aliran berubah terhadap $x$. Turunan $\\partial F_y/\\partial x=2x$ membuat curl berubah dari $+1{,}2$ ke $-1{,}2$. Divergensi tetap nol karena $F_y$ tidak bergantung pada $y$. Jadi, menurut teorema divergensi, fluks total melalui bola tetap nol.",
  },
  sample,
  buildBaselineSpec(state, phaseRad) {
    const frame = sampleModel(state, phaseRad);
    const curl = frame.showProbes ? curlArrow(frame) : [];
    const arrows = lattice.filter((_, i) => (i + Math.floor(i / grid.length)) % 2 === 0)
      .map(origin => fieldArrow(frame, origin)).filter(({ length }) => length > 0)
      .slice(0, 24 - curl.length);
    return {
      summary: "Medan vektor, bola fluks, dan vektor curl pada titik probe.",
      showAxes: true,
      view2d: { plane: "xy", title: xyTitle },
      vectors: [
        ...arrows.map(({ origin, dir, length }) => ({ from: origin, to: offset(origin, dir, length), color: "primary" as const })),
        ...curl.map(({ origin, dir, length }) => ({ from: origin, to: offset(origin, dir, length), label: "Curl", color: "warning" as const })),
      ],
      spheres: frame.showProbes ? [{ position: frame.center, radius: frame.radius, opacity: 0.24, color: "secondary" }] : [],
      points: arrows.length || frame.showProbes ? [] : [{ position: frame.center, label: "Medan nol", color: "muted" }],
      readouts: measurements(frame).map(({ label, value }) => ({ label, expression: value.toFixed(8), digits: 3 })),
    };
  },
};
