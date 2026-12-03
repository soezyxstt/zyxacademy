import type { Scene3dSpec } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import type {
  CampusLab, CampusLinked2d, CampusSceneData, CurvePrimitive, ScalarRange, SolidPrimitive,
  SurfacePrimitive, Vec2, Vec3, VectorField,
} from "../../contract";
import { envelopeRatio, fieldsAt, solveMode, te01CutoffGhz, WR90, type WaveguideMode } from "./model";

const controls: CampusLab["controls"] = [
  { id: "mode", kind: "select", label: "Mode", options: [{ value: 1, label: "TE₁₀" }, { value: 2, label: "TE₂₀" }] },
  { id: "freqGhz", kind: "slider", label: "Frekuensi", min: 5, max: 14.5, step: 0.1, unit: "GHz" },
  { id: "probeZmm", kind: "slider", label: "Posisi probe", min: 0, max: 120, step: 2, unit: "mm" },
  { id: "showH", kind: "toggle", label: "Medan magnet" },
];
const defaults = { mode: 1, freqGhz: 10, probeZmm: 20, showH: 1 };

const scale = 40;
const halfWidth = WR90.a * scale / 2;
const halfHeight = WR90.b * scale / 2;
const halfLength = WR90.length * scale / 2;
const flangeHalf = 0.041275 * scale / 2;
const flangeDepth = 0.00729 * scale;
const wall = 0.00127 * scale;
const fieldHeight = halfHeight * 0.65;
const fieldRange: ScalarRange = [-WR90.peakE, WR90.peakE];
const probeColor = "#6c5bc2";
const magneticColor = "#087d69";
const powerColor = "#ac7813";
const bounds: CampusSceneData["bounds"] = {
  min: [-0.88, -flangeHalf, -halfLength - 0.13],
  max: [1.29, 1.04, halfLength + 0.13],
};

const worldX = (x: number) => x * scale - halfWidth;
const worldZ = (z: number) => z * scale - halfLength;
const fieldY = (ey: number) => fieldHeight * ey / WR90.peakE;
const spaced = (count: number, length: number) =>
  Array.from({ length: count }, (_, i) => i * length / (count - 1));
const clampOr = (value: number, min: number, max: number, fallback: number) =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;

function configuration(state: Record<string, number>, phaseRad: number) {
  const frequency = clampOr(state.freqGhz, 5, 14.5, defaults.freqGhz);
  const probeMm = clampOr(state.probeZmm, 0, WR90.length * 1000, defaults.probeZmm);
  return {
    wave: solveMode(state.mode === 2 ? 2 : 1, frequency),
    probeMm,
    probeZ: probeMm / 1000,
    phase: Number.isFinite(phaseRad) ? phaseRad : 0,
    showH: (state.showH ?? defaults.showH) === 1,
  };
}

type GuideWall = Extract<SolidPrimitive, { kind: "box" }>;
const wallLength = 2 * (halfLength - flangeDepth);
const lipHeight = halfHeight * 0.31;
const guideWalls: GuideWall[] = [
  {
    id: "guide-floor", kind: "box", material: "copper", receiveShadow: true,
    center: [0, -halfHeight - wall / 2, 0], size: [2 * (halfWidth + wall), wall, wallLength],
  },
  {
    id: "guide-back", kind: "box", material: "copper", receiveShadow: true,
    center: [-halfWidth - wall / 2, -wall / 2, 0], size: [wall, 2 * halfHeight - wall, wallLength],
  },
  {
    id: "guide-lip", kind: "box", material: "copper", receiveShadow: true,
    center: [halfWidth + wall / 2, -halfHeight + lipHeight / 2, 0], size: [wall, lipHeight, wallLength],
  },
];
const cutFace: GuideWall = {
  id: "machined-cut", kind: "box", material: "brass",
  center: [-halfWidth - wall / 2, halfHeight - wall / 2, 0], size: [wall, wall, wallLength],
};

function flangeHardware(port: "in" | "out"): SolidPrimitive[] {
  const direction = port === "in" ? -1 : 1;
  const face = direction * halfLength;
  const innerFace = face - direction * flangeDepth;
  const s = flangeHalf;
  const chamfer = 0.093;
  const outline: Vec2[] = [
    [-s + chamfer, -s], [s - chamfer, -s], [s, -s + chamfer], [s, s - chamfer],
    [s - chamfer, s], [-s + chamfer, s], [-s, s - chamfer], [-s, -s + chamfer],
  ];
  const bore: Vec2[] = [
    [-halfWidth, -halfHeight], [-halfWidth, halfHeight], [halfWidth, halfHeight], [halfWidth, -halfHeight],
  ];
  // UG-39/U cover pattern, Pasternack drawing PE-W90SF005-12, page 4.
  const bolts = [-1, 1].flatMap((xSign) => [-1, 1].map((ySign): Vec2 =>
    [xSign * 0.032512 * scale / 2, ySign * 0.030988 * scale / 2],
  ));
  const clearance = 0.004318 * scale / 2;
  const boltHoles = bolts.map(([x, y]) => Array.from({ length: 16 }, (_, i): Vec2 => {
    const angle = -2 * Math.PI * i / 16;
    return [x + clearance * Math.cos(angle), y + clearance * Math.sin(angle)];
  }));

  return [
    {
      id: `flange-${port}`, kind: "polygonPrism", points2d: outline, holes2d: [bore, ...boltHoles],
      position: [0, 0, Math.min(face, innerFace)], depth: flangeDepth, material: "brass", receiveShadow: true,
    },
    ...bolts.flatMap(([x, y], i): SolidPrimitive[] => {
      const at = (offset: number): Vec3 => [x, y, face + direction * offset];
      return [
        {
          id: `shank-${port}-${i}`, kind: "cylinder", from: at(-flangeDepth), to: at(0.028),
          material: "brass", radiusTop: 0.073, radialSegments: 14,
        },
        {
          id: `washer-${port}-${i}`, kind: "annulus", center: at(0.014), normal: [0, 0, direction],
          innerRadius: 0.074, outerRadius: 0.128, thickness: 0.028, material: "darkSteel",
        },
        {
          id: `bolt-${port}-${i}`, kind: "cylinder", from: at(0.028), to: at(0.118),
          material: { color: "#ddba72", metalness: 0.87, roughness: 0.25 },
          radiusTop: 0.116, radiusBottom: 0.126, radialSegments: 6,
        },
      ];
    }),
  ];
}

const solids = [...guideWalls, cutFace, ...flangeHardware("in"), ...flangeHardware("out")];

const inputZ = -halfLength - 0.014;
const dimensionMaterial = { color: "#344252", unlit: true };
const dimensions: CurvePrimitive[] = [
  {
    id: "dimension-a", material: dimensionMaterial, radius: 0.005,
    points: [
      [-halfWidth, -0.34, inputZ], [-halfWidth, -0.28, inputZ], [-halfWidth, -0.31, inputZ],
      [halfWidth, -0.31, inputZ], [halfWidth, -0.28, inputZ], [halfWidth, -0.34, inputZ],
    ],
  },
  {
    id: "dimension-b", material: dimensionMaterial, radius: 0.005,
    points: [
      [-0.57, -halfHeight, inputZ], [-0.51, -halfHeight, inputZ], [-0.54, -halfHeight, inputZ],
      [-0.54, halfHeight, inputZ], [-0.51, halfHeight, inputZ], [-0.57, halfHeight, inputZ],
    ],
  },
];

const surfaceXs = spaced(25, WR90.a);
const surfaceZs = spaced(85, WR90.length);
const plotXs = spaced(49, WR90.a);
const plotZs = spaced(61, WR90.length);
function electricSurface(wave: WaveguideMode, phase: number): SurfacePrimitive {
  const count = surfaceXs.length * surfaceZs.length;
  const positions = new Float32Array(count * 3);
  const scalars = new Float32Array(count);
  let i = 0;
  for (const z of surfaceZs) {
    // The field separates into a transverse sine and a longitudinal factor evaluated at an antinode.
    const peak = fieldsAt(wave, WR90.a / (2 * wave.mode), z, phase).ey;
    for (const x of surfaceXs) {
      const ey = peak * Math.sin(wave.kc * x);
      positions[i * 3] = worldX(x);
      positions[i * 3 + 1] = fieldY(ey);
      positions[i * 3 + 2] = worldZ(z);
      scalars[i++] = ey;
    }
  }
  return {
    id: "electric-surface", uCount: surfaceXs.length, vCount: surfaceZs.length, positions, scalars,
    colormap: "coolwarm", scalarRange: fieldRange, unlitScalar: true, opacity: 0.86,
  };
}

function electricVectors(wave: WaveguideMode, phase: number, axialSamples: number[]): VectorField {
  const vectors = axialSamples.flatMap((z) => [0.25, 0.5, 0.75].map((fraction) => {
    const x = WR90.a * fraction;
    const { ey } = fieldsAt(wave, x, z, phase);
    const height = fieldY(ey);
    return { origin: [worldX(x), 0, worldZ(z)] as Vec3, dir: [0, Math.sign(ey), 0] as Vec3, length: 1.34 * Math.abs(height), scalar: ey };
  }));
  return { id: "electric-vectors", vectors, colormap: "coolwarm", scalarRange: fieldRange, shaftRadius: 0.006, headRadius: 0.017 };
}

function magneticVectors(wave: WaveguideMode, phase: number, axialSamples: number[]): VectorField {
  const referenceH = WR90.peakE / (WR90.mu0 * WR90.c);
  const vectors = axialSamples.flatMap((z) => [0.16, 0.38, 0.62, 0.84].map((fraction) => {
    const x = WR90.a * fraction;
    const { hx, hz } = fieldsAt(wave, x, z, phase);
    const magnitude = Math.hypot(hx, hz);
    return {
      origin: [worldX(x), halfHeight * 0.9, worldZ(z)] as Vec3,
      dir: [hx, 0, hz] as Vec3,
      length: 0.112 * magnitude / referenceH,
    };
  }));
  return { id: "magnetic-vectors", vectors, defaultColor: magneticColor, shaftRadius: 0.007, headRadius: 0.017 };
}

function powerVectors(wave: WaveguideMode, positions: number[]): VectorField[] {
  if (wave.beta === 0) return [];
  return [{
    id: "power-vectors", defaultColor: powerColor, shaftRadius: 0.011, headRadius: 0.03,
    vectors: positions.map((z) => ({
      origin: [0.68, -0.035, worldZ(z)], dir: [0, 0, 1], length: 0.25 + 100 * wave.powerW,
    })),
  }];
}

const electricZs = spaced(15, 0.112).map((z) => z + 0.004);
const magneticZs = spaced(12, 0.11).map((z) => z + 0.005);

function linkedPlots(profile: number[], wave: WaveguideMode, probeZ: number): CampusLinked2d {
  const xAt = (fraction: number) => 48 + fraction * 264;
  const envelopeY = (ratio: number) => 104 - ratio * 62;
  const profileY = (ey: number) => 194 - ey / WR90.peakE * 39;
  const envelopePath = plotZs.map((z) => `${xAt(z / WR90.length).toFixed(2)},${envelopeY(envelopeRatio(wave, z)).toFixed(2)}`).join(" ");
  const cursor = xAt(probeZ / WR90.length).toFixed(2);
  const cursorY = envelopeY(envelopeRatio(wave, probeZ)).toFixed(2);
  const profilePath = (start: number, end: number) => profile.slice(start, end + 1)
    .map((ey, i) => `${xAt((start + i) / (profile.length - 1)).toFixed(2)},${profileY(ey).toFixed(2)}`).join(" ");
  const strokeFor = (ey: number) => ey < 0 ? "#506fde" : "#c34933";
  const last = profile.length - 1;
  const middle = last / 2;
  const secondLobe = wave.mode === 2
    ? `<polyline points="${profilePath(middle, last)}" stroke="${strokeFor(profile[3 * last / 4])}"/>
       <path d="M180 155V233" stroke="currentColor" opacity=".45" stroke-width="1" stroke-dasharray="3 4"/>
       <circle cx="180" cy="194" r="3" fill="${probeColor}" stroke="currentColor" stroke-width="1"/>`
    : "";
  const ariaLabel = "Selubung medan listrik sepanjang pandu dan profil medan listrik melintang pada posisi probe";
  return {
    title: "Medan listrik di probe",
    ariaLabel,
    caption: "Selubung menunjukkan amplitudo puncak. Profil menunjukkan medan sesaat di bidang probe.",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 336 265" role="img" aria-label="${ariaLabel}">
      <title>${ariaLabel}</title>
      <g fill="currentColor" font-family="inherit" font-size="12">
        <text x="48" y="23" font-weight="600">Selubung |Eᵧ| / Eₚ</text>
        <text x="48" y="141" font-weight="600">Profil Eᵧ (V/m)</text>
        <g text-anchor="end">
          <text x="41" y="46">1</text><text x="41" y="108">0</text>
          <text x="41" y="159">100</text><text x="41" y="198">0</text><text x="41" y="237">-100</text>
        </g>
        <g text-anchor="middle">
          <text x="48" y="122">0</text><text x="180" y="122">60</text><text x="312" y="122">120</text>
          <text x="48" y="253">0</text><text x="180" y="253">11,43</text><text x="312" y="253">22,86</text>
          <text x="257" y="23">z (mm)</text><text x="257" y="141">x (mm)</text>
        </g>
      </g>
      <g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5">
        <path d="M48 42H312 M48 42V104H312 M48 155H312 M48 155V233H312 M48 194H312"
          stroke="currentColor" stroke-width="1" opacity=".32"/>
        <polyline points="${envelopePath}" stroke="${magneticColor}"/>
        <path d="M${cursor} 42V104" stroke="${probeColor}" stroke-width="1.25" stroke-dasharray="3 3"/>
        <circle cx="${cursor}" cy="${cursorY}" r="3.8" fill="${probeColor}" stroke="currentColor" stroke-width="1"/>
        <polyline points="${profilePath(0, wave.mode === 2 ? middle : last)}" stroke="${strokeFor(profile[last / 4])}"/>
        ${secondLobe}
      </g>
    </svg>`,
  };
}

const regimeLabel = (wave: WaveguideMode) => wave.beta > 0 ? "Merambat" : wave.alpha > 0 ? "Evanesen" : "Tepat di cutoff";
const decimal = (value: number, digits: number) => value.toFixed(digits).replace(".", ",");

function sample(state: Record<string, number>, phaseRad: number): CampusSceneData {
  const { wave, probeZ, probeMm, phase, showH } = configuration(state, phaseRad);
  const z = worldZ(probeZ);
  const profile = plotXs.map((x) => fieldsAt(wave, x, probeZ, phase).ey);
  const corners: Vec3[] = [
    [-halfWidth, -halfHeight, z], [halfWidth, -halfHeight, z],
    [-halfWidth, halfHeight, z], [halfWidth, halfHeight, z],
  ];
  const probeMaterial = { color: probeColor, unlit: true };
  return {
    bounds, solids,
    curves: [
      ...dimensions,
      {
        id: "probe-outline", points: [corners[0], corners[1], corners[3], corners[2], corners[0]],
        radius: 0.009, material: probeMaterial,
      },
      {
        id: "probe-zero", points: [[-halfWidth, 0, z], [halfWidth, 0, z]],
        radius: 0.004, material: probeMaterial, dashed: true,
      },
      {
        id: "probe-profile", points: plotXs.map((x, i) => [worldX(x), fieldY(profile[i]), z]),
        radius: 0.012, material: probeMaterial,
      },
    ],
    surfaces: [
      electricSurface(wave, phase),
      {
        id: "probe-plane", uCount: 2, vCount: 2, positions: corners.flat(),
        material: probeMaterial, opacity: 0.19, doubleSided: true,
      },
    ],
    vectorFields: [
      electricVectors(wave, phase, electricZs),
      ...(showH ? [magneticVectors(wave, phase, magneticZs)] : []),
      ...powerVectors(wave, [0.013, 0.035, 0.057, 0.079, 0.101]),
    ],
    coordFrames: [{
      id: "guide-axes", origin: [0.84, -0.58, 1.36], size: 0.41,
      xAxis: [1, 0, 0], yAxis: [0, 1, 0], zAxis: [0, 0, 1],
      labels: ["x", "y", "+z"],
    }],
    angleArcs: [],
    labels: [
      { id: "input", position: [0, 0.97, -halfLength], text: "Masuk" },
      { id: "output", position: [0, 0.97, halfLength], text: "Keluar" },
      { id: "a", position: [0, -0.46, inputZ], tex: "a = 22{,}86\\,\\mathrm{mm}" },
      { id: "b", position: [-0.73, 0, inputZ], tex: "b" },
      { id: "probe", position: [halfWidth, halfHeight + 0.115, z], tex: `z = ${decimal(probeMm, 0)}\\,\\mathrm{mm}`, tone: "primary" },
    ],
    readouts: [
      { label: "Keadaan mode", value: regimeLabel(wave), emphasis: true },
      { label: "Frekuensi cutoff", tex: "f_c", value: decimal(wave.cutoff, 6), unit: "GHz" },
      { label: "Konstanta fase", tex: "\\beta", value: decimal(wave.beta, 3), unit: "rad/m" },
      { label: "Konstanta peluruhan", tex: "\\alpha", value: decimal(wave.alpha, 3), unit: "m⁻¹" },
      {
        label: "Panjang gelombang pandu", tex: "\\lambda_g",
        value: wave.wavelengthM === null ? "N/A" : decimal(wave.wavelengthM * 1000, 3),
        unit: wave.wavelengthM === null ? undefined : "mm",
      },
      { label: "Daya aksial rata-rata", tex: "P_z", value: decimal(wave.powerW * 1000, 6), unit: "mW", emphasis: true },
      { label: "Selubung di probe", value: decimal(envelopeRatio(wave, probeZ), 6) },
    ],
    linked2d: linkedPlots(profile, wave, probeZ),
    colorbar: { label: "Medan listrik Eᵧ", unit: "V/m", colormap: "coolwarm", min: -WR90.peakE, max: WR90.peakE, ticks: [-100, -50, 0, 50, 100] },
  };
}

const baselinePoint = ([x, y, z]: Vec3): Vec3 => [x, z, y];

function buildBaselineSpec(state: Record<string, number>, phaseRad: number): Scene3dSpec {
  const { wave, probeZ, phase, showH } = configuration(state, phaseRad);
  // Scene3dSpec surfaces draw height on their third coordinate. The second coordinate is physical z.
  const zM = `((y+${halfLength})/${scale})`;
  const xM = `((x+${halfWidth})/${scale})`;
  const fn = `${fieldHeight}*sin(${wave.kc}*${xM})*exp(-${wave.alpha}*${zM})*cos((${phase % (2 * Math.PI)})-${wave.beta}*${zM})`;
  const axialSamples = [0.012, 0.044, 0.076, 0.108];
  const baselineFields = [
    { field: electricVectors(wave, phase, axialSamples), color: "primary" as const },
    ...(showH ? [{ field: magneticVectors(wave, phase, [0.023, 0.087]), color: "secondary" as const }] : []),
    ...powerVectors(wave, [0.035, 0.078]).map((field) => ({ field, color: "success" as const })),
  ];
  const rectangle = (hx: number, hy: number, z: number) => {
    const corners: Vec3[] = [[-hx, -hy, z], [hx, -hy, z], [hx, hy, z], [-hx, hy, z]];
    return corners.map((from, i) => ({ from: baselinePoint(from), to: baselinePoint(corners[(i + 1) % 4]) }));
  };
  return {
    summary: `Pandu gelombang WR-90 berisi udara, mode ${wave.mode === 1 ? "TE₁₀" : "TE₂₀"}. ${regimeLabel(wave)}. Permukaan menyatakan medan listrik Eᵧ di sepanjang sumbu fisik +z.`,
    defaultView: "3d", showAxes: false,
    objects: [...guideWalls, cutFace].map((solid) => ({
      type: "box", center: baselinePoint(solid.center), size: baselinePoint(solid.size), color: "warning",
    })),
    segments: [
      ...[-halfLength, halfLength].flatMap((z) => [
        ...rectangle(flangeHalf, flangeHalf, z), ...rectangle(halfWidth, halfHeight, z),
      ]).map((segment) => ({ ...segment, color: "warning" as const })),
      ...rectangle(halfWidth, halfHeight, worldZ(probeZ)).map((segment) => ({ ...segment, color: "secondary" as const })),
    ],
    surface: { fn, xRange: [-halfWidth, halfWidth], yRange: [-halfLength, halfLength], steps: 18, color: "primary" },
    vectors: baselineFields.flatMap(({ field, color }) => field.vectors.flatMap(({ origin, dir, length }) => {
      if (length < 1e-6) return [];
      const normalizedLength = length / Math.hypot(...dir);
      const tip: Vec3 = [
        origin[0] + dir[0] * normalizedLength,
        origin[1] + dir[1] * normalizedLength,
        origin[2] + dir[2] * normalizedLength,
      ];
      return [{ from: baselinePoint(origin), to: baselinePoint(tip), color }];
    })),
    view2d: { plane: "xy", title: "Lebar x dan arah rambat z" },
    readouts: [
      { label: "Frekuensi cutoff", expression: String(wave.cutoff), unit: "GHz", digits: 6 },
      { label: "Konstanta fase", expression: String(wave.beta), unit: "rad/m", digits: 3 },
      { label: "Konstanta peluruhan", expression: String(wave.alpha), unit: "m⁻¹", digits: 3 },
      { label: "Daya aksial rata-rata", expression: String(wave.powerW * 1000), unit: "mW", digits: 6 },
      { label: "Selubung di probe", expression: envelopeRatio(wave, probeZ).toFixed(12), digits: 6 },
    ],
  };
}

export const eeWr90Lab: CampusLab = {
  id: "ee-wr90",
  discipline: "Teknik Elektro",
  courseCode: "ET2202 / ET3102 / TKE4134",
  courseName: "Medan elektromagnetik dan gelombang mikro",
  sourceRef: "ITB ET2202 dan ET3102, UB TKE4134, dan Elektromagnetika Telkom University",
  title: "Pandu gelombang persegi WR-90",
  subtitle: "Mode TE₁₀ dan TE₂₀",
  prompt: "Bandingkan daya aksial kedua mode pada 10 GHz dan baca selubung TE₂₀ di z = 20 mm. Pada 14 GHz, cari simpul TE₂₀ yang tetap saat fase berubah.",
  modelNotes: `Satu mode dieksitasi tanpa pantulan pada pandu berisi udara dengan dinding konduktor ideal. Dimensi dalam a = 22,86 mm, b = 10,16 mm, dan panjang 120 mm. Medan puncak masukan 100 V/m. Cutoff TE₀₁ adalah ${decimal(te01CutoffGhz, 6)} GHz.`,
  camera: { position: [4.8, 2.95, -2.5], target: [0, 0.03, -0.24], fov: 46 },
  controls, defaults,
  animation: { defaultPlaying: false, speedRadPerSec: 1.6, label: "Fase medan" },
  legend: [
    { label: "Medan listrik Eᵧ", color: "#c34933" },
    { label: "Medan magnet H", color: magneticColor },
    { label: "Daya aksial rata-rata", color: powerColor },
    { label: "Bidang probe", color: probeColor },
  ],
  challenge: {
    question: "Mode mana yang membawa daya aksial rata-rata pada 10 GHz, dan di mana letak simpul dalam profil TE₂₀ pada 14 GHz?",
    choices: [
      { id: "te10-center", label: "Hanya TE₁₀, dengan simpul TE₂₀ di x = a/2" },
      { id: "te20-center", label: "Hanya TE₂₀, dengan simpul TE₂₀ di x = a/2" },
      { id: "both-quarter", label: "Kedua mode, dengan simpul TE₂₀ di x = a/4" },
      { id: "neither-quarter", label: "Kedua mode evanesen, dengan simpul TE₂₀ di x = a/4" },
    ],
    correctId: "te10-center",
    explanation: "Pada 10 GHz, TE₁₀ berada di atas cutoff 6,557 GHz dan TE₂₀ masih di bawah cutoff 13,114 GHz. Pada 14 GHz, dua lobus TE₂₀ bertanda berlawanan dan bertemu di simpul x = a/2.",
  },
  sample,
  buildBaselineSpec,
};
