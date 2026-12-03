import type {
  AngleArc, CampusLabel, CampusLab, CampusLinked2d, CampusSceneData, CurvePrimitive, FieldVector,
  MaterialPreset, ScalarRange, SolidPrimitive, SurfacePrimitive, Vec3, VectorField,
} from "../../contract";
import { colormapHex } from "../../engine/colormaps";
import {
  AIR_GAP_TESLA_PER_AMP, airGapField, fixtureMm, PEAK_CURRENT_A, PEAK_FIELD_T, PHASE_AXES,
  phaseAirGapFields, phaseCurrents, radial, rotorPoles, type Sequence, statorDefaults, type StatorFrame,
  sampleStatorModel, TAU,
} from "./model";

const mmPerUnit = 50;
const outer = fixtureMm.statorOuter / (2 * mmPerUnit);
const bore = fixtureMm.statorBore / (2 * mmPerUnit);
const rotor = 0.64; // Exaggerate the radial clearance so the field fits between the rotor and bore.
const halfStack = fixtureMm.stack / (2 * mmPerUnit);
const fieldZ = 1.28;
const gapMidpoint = (bore + rotor) / 2;
const gapWidth = bore - rotor;
const scalarRange: ScalarRange = [-PEAK_FIELD_T, PEAK_FIELD_T];
const bounds = { min: [-1.43, -1.55, -1.31], max: [1.43, 1.43, 1.60] } satisfies CampusSceneData["bounds"];
const zAxis: Vec3 = [0, 0, 1];
const xAxis: Vec3 = [1, 0, 0];

const north = "#ef6e55";
const south = "#628cff";
const resultantColor = "#efc652";
const mechanicalColor = "#b095ff";
const electricalColor = "#45c8dc";
const phases = [
  { name: "a", color: "#fa806c", plotColor: "var(--destructive)", material: "coilA", baselineColor: "error" },
  { name: "b", color: "#43d7a2", plotColor: "var(--status-success)", material: { color: "#16966e", metalness: 0.57, roughness: 0.31 }, baselineColor: "success" },
  { name: "c", color: "#64baff", plotColor: "var(--primary)", material: "coilC", baselineColor: "primary" },
] as const satisfies Array<{ name: string; color: string; plotColor: string; material: MaterialPreset; baselineColor: string }>;

const slotCount = 12;
const slotPitch = TAU / slotCount;
const cutStart = Math.PI / 18;
const keepStart = cutStart + Math.PI / 2;
const keepSpan = 3 * Math.PI / 2;
const yokeInner = 1.07;
const windingRadius = 0.98;
const slotAngle = (slot: number) => slot * slotPitch;
const degrees = (angle: number) => angle * 180 / Math.PI;
const displayDegrees = (angle: number) => Number(degrees(angle).toFixed(1)) % 360;

function decimal(value: number, digits: number) {
  const rounded = value.toFixed(digits);
  return (Number(rounded) === 0 ? (0).toFixed(digits) : rounded).replace(".", ",");
}

const laminations: SolidPrimitive[] = Array.from({ length: 15 }, (_, layer) => {
  const pitch = 2 * halfStack / 15;
  const z = -halfStack + layer * pitch;
  return {
    id: `stator-lamination-${layer}`, kind: "cylinder", material: layer % 3 === 0 ? "steel" : "darkSteel",
    from: [0, 0, z + (layer === 0 ? 0 : 0.009)],
    to: [0, 0, z + pitch - (layer === 14 ? 0 : 0.009)],
    radiusTop: outer, innerRadius: yokeInner,
    thetaStart: keepStart + Math.PI / 2, thetaLength: keepSpan, radialSegments: 60,
    castShadow: layer === 14,
  };
});

const teeth: SolidPrimitive[] = Array.from({ length: slotCount }, (_, slot) => slotAngle(slot)).flatMap((angle, slot) => {
  if (angle > cutStart && angle < keepStart) return [];
  return [{
    id: `stator-tooth-${slot}`, kind: "box", material: "darkSteel",
    center: radial((bore + yokeInner + 0.06) / 2, angle), rotation: [0, 0, angle],
    size: [yokeInner + 0.06 - bore, 0.20, 2 * halfStack],
  }, {
    id: `tooth-shoe-${slot}`, kind: "ring", material: "steel", normal: zAxis,
    center: [0, 0, 0], innerRadius: bore, outerRadius: bore + 0.064, thickness: 2 * halfStack,
    thetaStart: angle - 0.17, thetaLength: 0.34,
  }];
});

const mounting: SolidPrimitive[] = [
  { id: "baseplate", kind: "box", center: [0, -1.47, -0.015], size: [2.72, 0.13, 1.94], material: "darkSteel", receiveShadow: true },
  ...[-1, 1].flatMap((side): SolidPrimitive[] => [
    { id: `foot-${side}`, kind: "box", center: [side * 0.85, -1.235, 0], size: [0.44, 0.35, 1.62], material: "darkSteel", castShadow: true },
    ...[-1, 1].map((end): SolidPrimitive => ({
      id: `foot-bolt-${side}-${end}`, kind: "cylinder", material: "steel",
      from: [side * 1.18, -1.405, end * 0.78], to: [side * 1.18, -1.342, end * 0.78], radiusTop: 0.067, radialSegments: 6,
    })),
  ]),
];

const rotorHardware: SolidPrimitive[] = [
  { id: "rotor-core", kind: "cylinder", from: [0, 0, -halfStack], to: [0, 0, halfStack], radiusTop: rotor, material: "darkSteel", castShadow: true },
  { id: "rotor-end-ring", kind: "ring", center: [0, 0, halfStack + 0.012], normal: zAxis, innerRadius: 0.165, outerRadius: 0.40, thickness: 0.024, material: "steel" },
  { id: "shaft", kind: "cylinder", from: [0, 0, -1.24], to: [0, 0, 1.19], radiusTop: 0.113, material: "steel" },
  { id: "shaft-shoulder", kind: "cylinder", from: [0, 0, 0.67], to: [0, 0, 0.91], radiusTop: 0.165, material: "steel" },
  { id: "shaft-tip", kind: "cylinder", from: [0, 0, 1.19], to: [0, 0, 1.23], radiusTop: 0.092, radiusBottom: 0.113, material: "aluminum" },
];

function buildWindings(polePairs: number) {
  const bars: SolidPrimitive[] = [];
  const endTurns: CurvePrimitive[] = [];
  const sides: { phase: number; angle: number; axialSign: number }[] = [];
  const lanes = 2 / polePairs;
  for (const [phase, axis] of PHASE_AXES.entries()) {
    const { name, material } = phases[phase];
    for (let pair = 0; pair < polePairs; pair++) {
      for (let lane = 0; lane < lanes; lane++) {
        // The two sides sit half an electrical turn apart. Their axial currents have opposite signs.
        const positive = (axis + Math.PI / 2 + pair * TAU) / polePairs + (lane - (lanes - 1) / 2) * slotPitch;
        const negative = positive - Math.PI / polePairs;
        const coil = `coil-${name}-${pair}-${lane}`;
        for (const [angle, axialSign] of [[positive, 1], [negative, -1]]) sides.push({ phase, angle, axialSign });

        for (const strand of [-1, 1]) {
          const radius = windingRadius + strand * 0.034;
          for (const [side, angle] of [positive, negative].entries()) {
            bars.push({
              id: `${coil}-bar-${strand}-${side}`, kind: "cylinder", material,
              from: radial(radius, angle, -halfStack), to: radial(radius, angle, halfStack),
              radiusTop: 0.026, radialSegments: 12,
            });
          }
          for (const end of [-1, 1]) {
            const layer = 0.12 + phase * 0.075 + lane * 0.044;
            const points = Array.from({ length: 25 }, (_, index) => {
              const u = index / 24;
              const arch = Math.sin(Math.PI * u);
              return radial(radius + arch * (0.10 + phase * 0.046), positive + (negative - positive) * u, end * (halfStack + arch * layer));
            });
            endTurns.push({ id: `${coil}-turn-${strand}-${end}`, kind: "tube3d", material, points, radius: 0.026 });
          }
        }
      }
    }
  }
  return { bars, endTurns, sides };
}

const windings = { 2: buildWindings(1), 4: buildWindings(2) };

function fluxSurface(frame: StatorFrame): SurfacePrimitive {
  const uCount = 121;
  const vCount = 6;
  const positions = new Float32Array(uCount * vCount * 3);
  const scalars = new Float32Array(uCount * vCount);
  for (let u = 0; u < uCount; u++) {
    const angle = TAU * u / (uCount - 1);
    const field = airGapField(angle, frame);
    const radius = gapMidpoint + 0.38 * gapWidth * field / PEAK_FIELD_T;
    const [x, y] = radial(radius, angle);
    for (let v = 0; v < vCount; v++) {
      const index = v * uCount + u;
      positions.set([x, y, 0.43 + 0.46 * v / (vCount - 1)], 3 * index);
      scalars[index] = field;
    }
  }
  return {
    id: "air-gap-lobes", uCount, vCount, positions, scalars,
    colormap: "coolwarm", scalarRange, doubleSided: true, unlitScalar: true, opacity: 0.92,
  };
}

function radialFieldArrow(angle: number, scalar: number, radius: number, z: number, length: number): FieldVector {
  const sign = scalar < 0 ? -1 : 1;
  return { origin: radial(radius - sign * length / 2, angle, z), dir: radial(sign, angle), scalar, length };
}

function airGapArrows(frame: StatorFrame): VectorField {
  return {
    id: "air-gap-flux", colormap: "coolwarm", scalarRange, shaftRadius: 0.007, headRadius: 0.017, headLengthRatio: 0.35,
    vectors: Array.from({ length: 32 }, (_, sample) => {
      const angle = TAU * sample / 32;
      const field = airGapField(angle, frame);
      return radialFieldArrow(angle, field, gapMidpoint, 0.925, gapWidth * 0.95 * Math.abs(field) / PEAK_FIELD_T);
    }),
  };
}

const fieldVectorScale = 3.6;

function phaseAndResultant(frame: StatorFrame) {
  return {
    phaseVectors: frame.showPhaseVectors ? phases.map(({ name, color, baselineColor }, phase) => {
      const axis = PHASE_AXES[phase] / frame.polePairs;
      const amplitude = AIR_GAP_TESLA_PER_AMP * frame.currents[phase];
      const vectors: FieldVector[] = frame.poles === 2
        ? [{ origin: [0, 0, fieldZ], dir: radial(Math.sign(amplitude), axis), length: Math.abs(amplitude) * fieldVectorScale, color }]
        : Array.from({ length: frame.poles }, (_, pole) => {
          const angle = axis + TAU * pole / frame.poles;
          const field = phaseAirGapFields(angle, frame)[phase];
          const radius = 0.26 + phase * 0.117;
          return {
            ...radialFieldArrow(angle, field, radius, fieldZ, 1.48 * Math.abs(field)), color,
          };
        });
      return { name, baselineColor, field: { id: `phase-field-${name}`, shaftRadius: 0.008, headRadius: 0.022, vectors } satisfies VectorField };
    }) : [],
    resultant: frame.resultant && {
      id: "resultant-field", shaftRadius: 0.014, headRadius: 0.035,
      vectors: [{ origin: [0, 0, fieldZ + 0.075], dir: radial(1, frame.mechanicalAngle), length: PEAK_FIELD_T * fieldVectorScale, color: resultantColor }],
    } satisfies VectorField,
  };
}

function vectorTip({ origin, dir, length }: FieldVector, extension = 0): Vec3 {
  return [origin[0] + dir[0] * (length + extension), origin[1] + dir[1] * (length + extension), origin[2] + dir[2] * (length + extension)];
}

const chartX = (psi: number) => 43 + 279 * psi / TAU;
const chartY = (current: number) => 106 - 25 * current;

function currentTrace(sequence: Sequence, phase: number) {
  return Array.from({ length: 97 }, (_, index) => {
    const psi = TAU * index / 96;
    return `${chartX(psi).toFixed(2)},${chartY(phaseCurrents(psi, sequence)[phase]).toFixed(2)}`;
  }).join(" ");
}

const traces = {
  1: phases.map((_, phase) => currentTrace(1, phase)),
  [-1]: phases.map((_, phase) => currentTrace(-1, phase)),
};
const svgGrid = [
  ...[-2, 0, 2].map((tick) => {
    const y = chartY(tick);
    return `<path d="M${chartX(0)} ${y}H${chartX(TAU)}"/><text x="36" y="${y + 4}" text-anchor="end" stroke="none">${tick}</text>`;
  }),
  ...Array.from({ length: 5 }, (_, index) => {
    const x = chartX(TAU * index / 4);
    return `<path d="M${x} 56V156"/><text x="${x}" y="176" text-anchor="middle" stroke="none">${90 * index}°</text>`;
  }),
].join("");

function linkedDiagram(frame: StatorFrame): CampusLinked2d {
  const psi = frame.electricalAngle;
  const x = chartX(psi);
  const currents = phases.map(({ name, plotColor }, index) => `
    <polyline points="${traces[frame.sequence][index]}" fill="none" stroke="${plotColor}" stroke-width="2"/>
    <text x="${226 + 38 * index}" y="28" fill="${plotColor}">i<tspan baseline-shift="sub" font-size="0.8em">${name}</tspan></text>`).join("");
  const cursor = frame.currents.map((current, phase) =>
    `<circle cx="${x}" cy="${chartY(current)}" r="4" fill="${phases[phase].plotColor}" stroke="var(--surface)" stroke-width="1.4"/>`).join("");
  const [cx, cy] = [174, 111];
  const endPoint = (angle: number, distance: number) => [cx + distance * Math.cos(angle), cy - distance * Math.sin(angle)];
  const contour = Array.from({ length: 97 }, (_, index) => {
    const angle = TAU * index / 96;
    const scalar = airGapField(angle, frame);
    return { point: endPoint(angle, 50 + 12 * scalar / PEAK_FIELD_T).map((value) => value.toFixed(2)), scalar };
  });
  const lobes = contour.slice(1).map(({ point, scalar }, index) =>
    `<path d="M${contour[index].point}L${point}" stroke="${colormapHex("coolwarm", scalar, scalarRange)}"/>`).join("");
  const poles = rotorPoles(frame).map(({ angle, north: isNorth }) => {
    const [x, y] = endPoint(angle, 65);
    return `<circle cx="${x}" cy="${y}" r="10" fill="${isNorth ? north : south}"/><text x="${x}" y="${y + 4}" fill="#101c2b" font-weight="700" text-anchor="middle">${isNorth ? "N" : "S"}</text>`;
  }).join("");
  let arrow = "";
  if (frame.resultant) {
    const angle = frame.mechanicalAngle;
    const tip = endPoint(angle, 40);
    const [dx, dy] = [Math.cos(angle), -Math.sin(angle)];
    const head = [tip, [tip[0] - 9 * dx - 4 * dy, tip[1] - 9 * dy + 4 * dx], [tip[0] - 9 * dx + 4 * dy, tip[1] - 9 * dy - 4 * dx]];
    arrow = `<path d="M${cx},${cy}L${tip}" stroke="var(--status-warning)" stroke-width="3"/><polygon points="${head.join(" ")}" fill="var(--status-warning)"/>`;
  }
  const sequence = frame.sequence === 1 ? "ABC" : "ACB";
  const direction = frame.sequence === 1 ? "berlawanan arah jarum jam" : "searah jarum jam";
  const ariaLabel = `Arus tiga fasa pada ${decimal(displayDegrees(psi), 1)}° listrik dan pola ${frame.poles} kutub dilihat dari +z. Urutan ${sequence}, ${direction}.`;
  return {
    title: "Arus fasa dan medan putar",
    ariaLabel,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="100%" viewBox="0 0 348 430" role="img" aria-label="${ariaLabel}" font-family="inherit" font-size="14" fill="var(--muted-foreground)">
      <rect x="1" y="1" width="346" height="208" rx="10" fill="var(--surface)" stroke="var(--border)"/>
      <text x="15" y="28" fill="var(--foreground)" font-size="16" font-weight="600">Arus fasa (A)</text>
      <g stroke="var(--border)" stroke-width="1">${svgGrid}</g>
      <text x="${chartX(Math.PI)}" y="197" text-anchor="middle">Sudut listrik ψ</text>
      ${currents}
      <path d="M${x} 50V161" stroke="var(--foreground)" stroke-width="1.1" stroke-dasharray="3 3"/>
      ${cursor}
      <g transform="translate(0 220)">
        <rect x="1" y="1" width="346" height="208" rx="10" fill="var(--surface)" stroke="var(--border)"/>
        <text x="15" y="28" fill="var(--foreground)" font-size="16" font-weight="600">Medan dari +z</text>
        <text x="333" y="28" text-anchor="end">${frame.poles} kutub · ${sequence}</text>
        <circle cx="${cx}" cy="${cy}" r="50" fill="var(--muted)" stroke="var(--muted-foreground)" stroke-opacity=".55" stroke-dasharray="3 4"/>
        <path d="M${cx - 52} ${cy}h104 M${cx} ${cy - 52}v104" stroke="var(--border)"/>
        <g stroke-width="4" stroke-linecap="round">${lobes}</g>
        ${poles}${arrow}
        <text x="${cx}" y="197" text-anchor="middle">${direction}</text>
      </g>
    </svg>`,
  };
}

function sample(state: Record<string, number>, phaseRad: number): CampusSceneData {
  const frame = sampleStatorModel(state, phaseRad);
  const { bars, endTurns, sides } = windings[frame.poles];
  const { phaseVectors, resultant } = phaseAndResultant(frame);
  const labels: CampusLabel[] = phaseVectors.flatMap(({ name, field }) => {
    const vector = field.vectors[0];
    if (vector.length <= 0.005) return [];
    const [x, y] = vectorTip(vector);
    const angle = Math.atan2(y, x);
    // Set the phase labels beside their radial lines, clear of the pole markers.
    return [{ id: `phase-label-${name}`, tex: `B_{${name}}`, position: radial(1.2, angle - Math.PI / 20, fieldZ - 0.13) }];
  });
  if (resultant) {
    const [x, y, z] = vectorTip(resultant.vectors[0], 0.34);
    labels.push({ id: "resultant-label", tex: "\\mathbf{B}_{\\mathrm{net}}", position: [x, y, z + 0.44] });
  }

  const mechanicalSweep = (frame.sequence * frame.psi / frame.polePairs) % TAU;
  const electricalSweep = frame.electricalAngle;
  const angleArcs: AngleArc[] = [
    { id: "mechanical-angle", angleRad: mechanicalSweep, radius: 0.71, color: mechanicalColor },
    { id: "electrical-angle", angleRad: electricalSweep, radius: 0.86, color: electricalColor },
  ].map((arc) => ({ ...arc, center: [0, 0, fieldZ], normal: zAxis, startDir: xAxis, arrowEnd: true }));

  if (Math.abs(mechanicalSweep) > 1e-8) {
    const midpoint = mechanicalSweep / 2;
    // The reversed sweep and four-pole view need more clearance from the pole labels.
    const position = frame.sequence === -1
      ? radial(0.97, midpoint - 0.07, 0.68)
      : frame.poles === 4
        ? radial(0.94, midpoint - 0.46, 0.84)
        : radial(0.72, midpoint - 0.23, fieldZ);
    labels.push({ id: "mechanical-angle:label", text: "φₘ", tone: "secondary", position });
  }
  if (Math.abs(electricalSweep) > 1e-8) {
    labels.push({
      id: "electrical-angle:label", text: "ψ", tone: "secondary",
      position: radial(1.07, electricalSweep / 2 - 0.35, 0.94),
    });
  }

  const poleMarkers = rotorPoles(frame).map(({ angle, north: isNorth }, index): SolidPrimitive => {
    const color = isNorth ? north : south;
    labels.push({ id: `pole-label-${index}`, position: radial(0.515, angle, halfStack + 0.051), text: isNorth ? "N" : "S", tone: isNorth ? "error" : "primary" });
    const span = TAU / frame.poles * 0.69;
    return {
      id: `rotor-pole-${index}`, kind: "ring", normal: zAxis, center: [0, 0, halfStack + 0.017], thickness: 0.034,
      innerRadius: 0.415, outerRadius: rotor - 0.012, thetaStart: angle - span / 2, thetaLength: span,
      material: { color, metalness: 0.52, roughness: 0.32, emissive: color, emissiveIntensity: 0.16 },
    };
  });

  const currentArrows: VectorField = {
    id: "winding-currents", shaftRadius: 0.009, headRadius: 0.023, headLengthRatio: 0.31,
    vectors: sides.map(({ angle, phase, axialSign }) => {
      const current = frame.currents[phase] * axialSign;
      const length = 0.28 * Math.abs(current) / PEAK_CURRENT_A;
      const direction = Math.sign(current);
      return { origin: radial(windingRadius, angle, 1.18 - direction * length / 2), dir: [0, 0, direction], length, color: phases[phase].color };
    }),
  };

  return {
    bounds, solids: [...mounting, ...laminations, ...teeth, ...bars, ...rotorHardware, ...poleMarkers], curves: endTurns,
    surfaces: [fluxSurface(frame)],
    vectorFields: [airGapArrows(frame), currentArrows, ...phaseVectors.map(({ field }) => field), ...(resultant ? [resultant] : [])],
    coordFrames: [],
    angleArcs,
    labels,
    readouts: [
      { label: "Kecepatan sinkron", tex: "n_s", value: String(frame.synchronousRpm), unit: "rpm", emphasis: true },
      { label: "Kerapatan fluks puncak", tex: "B_{puncak}", value: decimal(PEAK_FIELD_T, 2), unit: "T", emphasis: true },
      { label: "Sudut listrik", tex: "\\psi", value: decimal(displayDegrees(frame.electricalAngle), 1), unit: "°" },
      { label: "Sudut mekanis", tex: "\\varphi_m", value: decimal(displayDegrees(frame.mechanicalAngle), 1), unit: "°" },
      { label: "Waktu listrik", tex: "t", value: decimal(frame.elapsedMs, 2), unit: "ms" },
      ...phases.map(({ name }, index) => ({ label: `Arus fasa ${name.toUpperCase()}`, tex: `i_{${name}}`, value: decimal(frame.currents[index], 2), unit: "A" })),
      { label: "Diameter luar stator", tex: "D_o", value: String(fixtureMm.statorOuter), unit: "mm" },
      { label: "Diameter lubang stator", tex: "D_i", value: String(fixtureMm.statorBore), unit: "mm" },
      { label: "Diameter rotor", tex: "D_r", value: String(fixtureMm.rotor), unit: "mm" },
      { label: "Panjang inti", tex: "L", value: String(fixtureMm.stack), unit: "mm" },
    ],
    linked2d: linkedDiagram(frame),
    colorbar: { label: "Kerapatan fluks radial", unit: "T", colormap: "coolwarm", min: scalarRange[0], max: scalarRange[1], ticks: [-0.15, -0.075, 0, 0.075, 0.15] },
  };
}

const baselineRing = [-halfStack, halfStack].flatMap((z) => [bore, outer].flatMap((radius) =>
  Array.from({ length: 12 }, (_, index) => ({
    from: radial(radius, TAU * index / 12, z), to: radial(radius, TAU * (index + 1) / 12, z), color: "muted" as const,
  })),
));

export const eeStatorLab: CampusLab = {
  id: "ee-stator",
  discipline: "Teknik Elektro",
  courseCode: "EP3001",
  courseName: "Mesin Listrik",
  sourceRef: "ITB EP3001 Mesin-Mesin Listrik · Chapman, Electric Machinery Fundamentals ed. 5, bab 3 · UM Jobsheet 4 dan Modul Praktikum Mesin Listrik UPNVJ",
  title: "Medan Putar Stator Tiga Fasa",
  subtitle: "Urutan fasa, jumlah kutub, dan kecepatan sinkron",
  prompt: "Sebelum memutar animasi, atur sudut listrik awal ke 90°. Amati medan dari +z, lalu tukar urutan ABC menjadi ACB. Pada 50 Hz, bandingkan sudut mekanis dan kecepatan sinkron untuk 2 dan 4 kutub.",
  modelNotes: "Arus puncak tiap fasa 2 A dan koefisien fundamental 0,05 T/A. Puncak medan total 0,15 T. Rotor mengikuti puncak medan pada kondisi sinkron. Celah radial sebenarnya 1 mm dan diperbesar pada gambar. Animasi diperlambat.",
  camera: { position: [3.55, 2.75, 5.85], target: [0, -0.15, 0.09], fov: 35 },
  defaults: statorDefaults,
  controls: [
    { id: "sequence", kind: "select", label: "Urutan fasa", options: [
      { value: 1, label: "ABC (CCW)" }, { value: -1, label: "ACB (CW)" },
    ] },
    { id: "poles", kind: "select", label: "Jumlah kutub", options: [
      { value: 2, label: "2 kutub (3000 rpm pada 50 Hz)" }, { value: 4, label: "4 kutub (1500 rpm pada 50 Hz)" },
    ] },
    { id: "freqHz", kind: "slider", label: "Frekuensi", min: 25, max: 60, step: 5, unit: "Hz" },
    { id: "phaseDeg", kind: "slider", label: "Sudut listrik awal", min: 0, max: 360, step: 15, unit: "°" },
    { id: "showPhaseVectors", kind: "toggle", label: "Medan tiap fasa" },
  ],
  animation: { defaultPlaying: false, speedRadPerSec: Math.PI / 3, label: "Sudut listrik" },
  legend: [
    ...phases.map(({ name, color }) => ({ label: `Fasa ${name.toUpperCase()}`, color })),
    { label: "Resultan (2 kutub)", color: resultantColor },
    { label: "Sudut mekanis", color: mechanicalColor },
    { label: "Sudut listrik", color: electricalColor },
  ],
  challenge: {
    question: "Pada 50 Hz dan 90° listrik, bagaimana pertukaran ABC menjadi ACB mengubah arah medan (dilihat dari +z)? Berapa kecepatan sinkron untuk 2 dan 4 kutub?",
    choices: [
      { id: "reverse", label: "Berbalik dari CCW ke CW. 2 kutub 3000 rpm dan 4 kutub 1500 rpm." },
      { id: "same", label: "Tetap CCW. 2 kutub 3000 rpm dan 4 kutub 1500 rpm." },
      { id: "swapped", label: "Berbalik dari CCW ke CW. 2 kutub 1500 rpm dan 4 kutub 3000 rpm." },
      { id: "equal", label: "Berbalik dari CCW ke CW. Keduanya 3000 rpm." },
    ],
    correctId: "reverse",
    explanation: "Jika urutan berubah dari ABC ke ACB, bacaan sudut mekanis berubah dari 90° ke 270° untuk 2 kutub dan dari 45° ke 315° untuk 4 kutub. Pada ACB, medan berputar searah jarum jam. Rumus nₛ = 120f/p memberi 3000 rpm untuk 2 kutub dan 1500 rpm untuk 4 kutub.",
  },
  sample,
  buildBaselineSpec(state, phaseRad) {
    const frame = sampleStatorModel(state, phaseRad);
    const { phaseVectors, resultant } = phaseAndResultant(frame);
    return {
      summary: "Penampang stator tiga fasa, poros, dan medan pada sudut listrik yang dipilih.",
      showAxes: false,
      objects: [
        { type: "cylinder", axis: "z", center: [0, 0, 0], radius: rotor, height: 2 * halfStack, color: "muted", label: "Rotor" },
        { type: "cylinder", axis: "z", center: [0, 0, 0], radius: 0.113, height: 2.46, color: "primary", label: "Poros" },
      ],
      segments: baselineRing,
      vectors: [
        ...phaseVectors.flatMap(({ name, baselineColor, field }) => field.vectors.filter(({ length }) => length > 1e-8)
          .map((vector, index) => ({ from: vector.origin, to: vectorTip(vector), label: index === 0 ? `B${name}` : undefined, color: baselineColor }))),
        ...(resultant
          ? resultant.vectors.map((vector) => ({ from: vector.origin, to: vectorTip(vector), label: "B total", color: "warning" as const }))
          : airGapArrows(frame).vectors.filter(({ length }, index) => index % 4 === 0 && length > 1e-8)
            .map((vector) => ({ from: vector.origin, to: vectorTip(vector), color: vector.scalar! > 0 ? "error" as const : "primary" as const }))),
      ],
      points: rotorPoles(frame).map(({ angle, north: isNorth }) => ({
        position: radial(0.52, angle, halfStack + 0.024), label: isNorth ? "N" : "S", color: isNorth ? "error" : "primary",
      })),
      readouts: [
        { label: "Kecepatan sinkron", expression: String(frame.synchronousRpm), format: "integer", unit: "rpm" },
        { label: "Kerapatan fluks puncak", expression: String(PEAK_FIELD_T), digits: 2, unit: "T" },
        { label: "Sudut listrik", expression: String(displayDegrees(frame.electricalAngle)), digits: 1, unit: "°" },
        { label: "Sudut mekanis", expression: String(displayDegrees(frame.mechanicalAngle)), digits: 1, unit: "°" },
        ...phases.map(({ name }, index) => ({ label: `Arus fasa ${name.toUpperCase()}`, expression: String(frame.currents[index]), digits: 2, unit: "A" })),
      ],
    };
  },
};
