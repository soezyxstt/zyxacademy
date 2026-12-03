import type { Scene3dSpec } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import type { AngleArc, CampusLab, CampusLinked2d, CampusSceneData, SolidPrimitive, Vec3 } from "../../contract";
import {
  J1, SHAFT_END_X, SHAFT_LENGTH, SHAFT_RADIUS, SHAFT_START_X, TORSIONAL_STIFFNESS,
  baseCenter, baseSize, bearingCenters, buildHardware, flywheels, radialPoint, shaftStripe, shaftX,
  solveTorsion, torsionDefaults, torsionSliders, type TorsionSolution,
} from "./model";

const stripeColor = "#008b9e";
const torqueColor = "#bd631e";
const nodeColor = "#29936a";
const referenceRadius = SHAFT_RADIUS + 0.042;
const shaftAxis: Vec3 = [1, 0, 0];
const atRest = radialPoint(0, 1, 0);
const decimal = (value: number, digits: number) => value.toFixed(digits).replace(/^-0(?=\.0+$)/, "0").replace(".", ",");
const probeIsNearNode = ({ nodeS, probeS }: TorsionSolution) => nodeS !== null && Math.abs(probeS - nodeS) <= 0.015;

function probeRadius(solution: TorsionSolution) {
  const x = shaftX(solution.probeS);
  // Lift the indicator clear of the metal at sections that pass through hardware.
  const wheel = flywheels(solution).find(wheel => Math.abs(wheel.x - x) <= wheel.width / 2 + 0.035);
  if (wheel) return wheel.radius + 0.055;
  return bearingCenters.some(center => Math.abs(center - x) < 0.19) ? 0.43 : 0.29;
}

function readings(solution: TorsionSolution) {
  const angleState = solution.elastic ? "" : " tetap";
  return [
    { label: "Momen inersia cakram 2", tex: "J_2", value: solution.j2, unit: "kg·m²", digits: 2 },
    { label: "Frekuensi sudut", tex: solution.elastic ? "\\omega_2" : "\\omega_1", value: solution.omega, unit: "rad/s", digits: 6 },
    { label: "Frekuensi", tex: solution.elastic ? "f_2" : "f_1", value: solution.frequency, unit: "Hz", digits: 6 },
    { label: "Rasio bentuk modus", tex: "\\theta_2/\\theta_1", value: solution.modeRatio, digits: 3 },
    { label: `Sudut cakram 1${angleState}`, tex: "\\theta_1", value: solution.theta1, unit: "rad", digits: 3 },
    { label: `Sudut cakram 2${angleState}`, tex: "\\theta_2", value: solution.theta2, unit: "rad", digits: 3 },
    { label: `Sudut probe${angleState}`, tex: "\\theta(s)", value: solution.probeTheta, unit: "rad", digits: 3 },
    { label: "Simpul dari cakram 1", tex: "s_{\\mathrm{simpul}}", value: solution.nodeS, unit: "m", digits: 3, emphasis: probeIsNearNode(solution) },
    { label: "Torsi poros", tex: "T", value: solution.torque, unit: "N·m", digits: 2, emphasis: true },
  ];
}

function modeShapePlot(solution: TorsionSolution): CampusLinked2d {
  const { theta1, theta2, probeS, probeTheta, nodeS } = solution;
  const left = 63;
  const right = 385;
  const top = 38;
  const zero = 85;
  const bottom = 132;
  const amplitude = Math.max(solution.ampRad, Math.abs(solution.modeRatio) * solution.ampRad);
  const px = (s: number) => (left + (right - left) * s / SHAFT_LENGTH).toFixed(2);
  const py = (theta: number) => (zero - (zero - top) * theta / amplitude).toFixed(2);
  const probeX = px(probeS);
  const nodeX = nodeS === null ? null : px(nodeS);
  const nodeGuide = nodeX === null ? "" : `
    <path d="M${nodeX} 29V${zero}" fill="none" stroke="${nodeColor}" stroke-dasharray="3 4"/>
    <text x="${nodeX}" y="23" text-anchor="middle">Simpul</text>`;
  const nodeDot = nodeX === null ? "" : `<circle cx="${nodeX}" cy="${zero}" r="7" fill="none" stroke="${nodeColor}" stroke-width="2"/>`;

  return {
    title: "Bentuk modus poros",
    ariaLabel: `Sudut puntir terhadap jarak dari cakram 1. Probe pada ${decimal(probeS, 2)} m. ${nodeS === null ? `Pada modus kaku, sudut tetap ${decimal(theta1, 3)} rad di sepanjang poros.` : `Simpul pada ${decimal(nodeS, 3)} m.`}`,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 414 185" aria-hidden="true" focusable="false">
  <g fill="currentColor" font-family="inherit" font-size="14">
    <text x="${left}" y="20">θ(s) (rad)</text>
    <text x="53" y="${top + 4}" text-anchor="end">${decimal(amplitude, 2)}</text>
    <text x="53" y="${zero + 4}" text-anchor="end">0</text>
    <text x="53" y="${bottom + 4}" text-anchor="end">${decimal(-amplitude, 2)}</text>
    <text x="${left}" y="152" text-anchor="middle">0</text>
    <text x="${px(0.4)}" y="152" text-anchor="middle">0,4</text>
    <text x="${right}" y="152" text-anchor="middle">0,8</text>
    <text x="${left}" y="174" text-anchor="middle">Cakram 1</text>
    <text x="${right}" y="174" text-anchor="middle">Cakram 2</text>
    <text x="${px(0.4)}" y="174" text-anchor="middle">s (m)</text>
    <path d="M${left} ${top}H${right} M${left} ${bottom}H${right}" fill="none" stroke="currentColor" stroke-opacity="0.19"/>
    <path d="M${left} ${top - 5}V${bottom}H${right} M${left} ${zero}H${right}" fill="none" stroke="currentColor" stroke-opacity="0.42"/>
    <path d="M${probeX} ${top}V${bottom}" fill="none" stroke="${stripeColor}" stroke-width="1.5" stroke-dasharray="5 4"/>
    ${nodeGuide}
    <path d="M${left} ${py(theta1)}L${right} ${py(theta2)}" fill="none" stroke="${stripeColor}" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="${left}" cy="${py(theta1)}" r="4" fill="${stripeColor}"/>
    <circle cx="${right}" cy="${py(theta2)}" r="4" fill="${torqueColor}"/>
    ${nodeDot}
    <circle cx="${probeX}" cy="${py(probeTheta)}" r="3.5" fill="currentColor"/>
  </g>
</svg>`,
    caption: "Garis putus-putus biru menunjukkan posisi probe.",
  };
}

function sample(state: Record<string, number>, phaseRad: number): CampusSceneData {
  const solution = solveTorsion(state, phaseRad);
  const { nodeS, probeS, probeTheta, torque } = solution;
  const x = shaftX(probeS);
  const radius = probeRadius(solution);
  const nearNode = probeIsNearNode(solution);
  const probeColor = nearNode ? nodeColor : stripeColor;
  const torqueSweep = torque / TORSIONAL_STIFFNESS;
  const torqueStart = radialPoint(0, 1, Math.PI / 2);
  const wheels = flywheels(solution);
  const fixedNode: SolidPrimitive[] = nearNode && nodeS !== null ? [{
    id: "node-ring", kind: "torus", center: [shaftX(nodeS), 0, 0], normal: shaftAxis,
    radius: radius + 0.04, tube: 0.009, material: { color: nodeColor, unlit: true, opacity: 0.75 },
  }] : [];

  const wheelArcs = wheels.flatMap((wheel, i): AngleArc[] => {
    const center: Vec3 = [wheel.x + wheel.width / 2 + 0.057, 0, 0];
    return [
      {
        id: `${wheel.id}-twist-arc`, center, normal: shaftAxis, startDir: atRest,
        angleRad: wheel.theta, radius: wheel.radius * 0.84, color: stripeColor, arrowEnd: true,
      },
      {
        id: `${wheel.id}-torque-arc`, center, normal: shaftAxis, startDir: torqueStart,
        angleRad: i === 0 ? torqueSweep : -torqueSweep, radius: wheel.radius * 0.69,
        color: torqueColor, arrowEnd: true,
      },
    ];
  });

  return {
    bounds: { min: [-2.2, -1.36, -1.16], max: [2.2, 1.25, 1.24] },
    solids: [
      ...buildHardware(solution),
      {
        id: "probe-collar", kind: "ring", center: [x, 0, 0], normal: shaftAxis,
        innerRadius: radius - 0.04, outerRadius: radius, thickness: 0.035,
        material: { color: probeColor, emissive: probeColor, emissiveIntensity: 0.5, opacity: 0.48, roughness: 0.27 },
      },
      ...fixedNode,
    ],
    curves: [
      {
        id: "zero-reference", kind: "curve3d", dashed: true,
        points: [radialPoint(SHAFT_START_X, referenceRadius, 0), radialPoint(SHAFT_END_X, referenceRadius, 0)],
        material: { color: "#8394a6", unlit: true }, radius: 0.008,
      },
      {
        id: "painted-stripe", kind: "tube3d", points: shaftStripe(solution, 48),
        material: { color: stripeColor, unlit: true }, radius: 0.014,
      },
      {
        id: "probe-pointer", kind: "curve3d",
        points: [radialPoint(x, radius - 0.09, probeTheta), radialPoint(x, radius + 0.12, probeTheta)],
        material: { color: probeColor, unlit: true }, radius: 0.015, arrowEnd: true,
      },
    ],
    surfaces: [],
    vectorFields: [],
    coordFrames: [{
      id: "shaft-frame", origin: [SHAFT_START_X - 0.68, -0.73, 0.28],
      xAxis: shaftAxis, yAxis: [0, 1, 0], zAxis: [0, 0, 1], size: 0.31, labels: ["x", "y", "z"],
    }],
    angleArcs: [
      ...wheelArcs,
      {
        id: "probe-twist-arc", center: [x, 0, 0], normal: shaftAxis, startDir: atRest,
        angleRad: probeTheta, radius: radius + 0.075, color: probeColor, arrowEnd: true,
      },
      {
        id: "probe-torque-arc", center: [x, 0, 0], normal: shaftAxis, startDir: torqueStart,
        angleRad: torqueSweep, radius: radius + 0.075, color: torqueColor, arrowEnd: true,
      },
    ],
    labels: [
      ...wheels.flatMap((wheel, i) => [
        { id: wheel.id, tex: `J_${i + 1}`, position: [wheel.x, wheel.radius + 0.22, -0.09] as Vec3 },
        {
          id: `${wheel.id}-theta`, tex: `\\theta_${i + 1}`, tone: "primary" as const,
          position: radialPoint(wheel.x + wheel.width / 2 + 0.065, wheel.radius + 0.095, wheel.theta * 0.5 + 0.14),
        },
      ]),
      { id: "probe", tex: "s", position: [x, radius + 0.24, 0.14], tone: nearNode ? "success" : "primary" },
      { id: "base", tex: "\\text{Dudukan bantalan}", position: [0, -1.25, 1.12] },
    ],
    readouts: readings(solution).map(({ label, tex, value, unit, digits, emphasis }) => ({
      label, tex, value: value === null ? "Tidak ada" : decimal(value, digits),
      unit: value === null ? undefined : unit, emphasis,
    })),
    linked2d: modeShapePlot(solution),
  };
}

function buildBaselineSpec(state: Record<string, number>, phaseRad: number): Scene3dSpec {
  const solution = solveTorsion(state, phaseRad);
  const wheels = flywheels(solution);
  const stripe = shaftStripe(solution, 20);
  const x = shaftX(solution.probeS);
  const radius = probeRadius(solution);
  const probeTip = radialPoint(x, radius + 0.12, solution.probeTheta);
  return {
    objects: [
      { type: "box", center: baseCenter, size: baseSize, color: "muted" },
      { type: "cylinder", center: [0, 0, 0], axis: "x", height: 3.7, radius: SHAFT_RADIUS, color: "muted" },
      ...bearingCenters.map((center): NonNullable<Scene3dSpec["objects"]>[number] => ({
        type: "box", center: [center, -0.67, 0], size: [0.28, 1.02, 0.74], color: "muted",
      })),
      ...wheels.map((wheel, i): NonNullable<Scene3dSpec["objects"]>[number] => ({
        type: "cylinder", center: [wheel.x, 0, 0], axis: "x", radius: wheel.radius,
        height: wheel.width, color: i === 0 ? "primary" : "secondary",
      })),
    ],
    points: [
      ...wheels.map((wheel, i): NonNullable<Scene3dSpec["points"]>[number] => ({
        position: [wheel.x, wheel.radius + 0.14, 0], label: `J${i === 0 ? "₁" : "₂"}`,
        color: i === 0 ? "primary" : "secondary",
      })),
      { position: probeTip, color: "success", label: "s" },
    ],
    segments: [
      ...stripe.slice(1).map((to, i) => ({ from: stripe[i], to, color: "primary" as const })),
      ...wheels.flatMap(wheel => Array.from({ length: 4 }, (_, i) => {
        const faceX = wheel.x + wheel.width / 2 + 0.012;
        const angle = wheel.theta + i * Math.PI / 2;
        return {
          from: radialPoint(faceX, wheel.radius * 0.4, angle),
          to: radialPoint(faceX, wheel.radius * 0.82, angle),
          color: "warning" as const,
        };
      })),
      { from: radialPoint(x, radius - 0.09, solution.probeTheta), to: probeTip, arrow: true, color: "success" },
    ],
    readouts: readings(solution).flatMap(({ label, value, unit, digits }) => value === null ? [] : [{
      label, expression: value.toFixed(12), unit, digits, format: "decimal" as const,
    }]),
    showAxes: false,
    summary: solution.elastic
      ? "Modus elastis. Kedua cakram berputar berlawanan arah dan simpul membagi bagian poros yang berputar berlawanan."
      : "Pada modus kaku, kedua cakram dan seluruh poros tetap pada sudut awal. Torsi dan frekuensi alami bernilai nol.",
  };
}

export const ms3104TorsionLab: CampusLab = {
  id: "ms3104-torsion",
  courseCode: "MS3104",
  courseName: "Getaran Mekanik",
  discipline: "Teknik Mesin",
  sourceRef: "ITB MS3104, UTS 2 2025/2026, soal 3",
  title: "Poros Torsi Dua Cakram",
  subtitle: "Modus kaku, modus elastis, dan simpul puntir",
  prompt: `Dua cakram dengan momen inersia awal ${J1} dan 2 kg·m² dihubungkan oleh poros sepanjang 0,8 m dengan kekakuan torsi ${TORSIONAL_STIFFNESS} N·m/rad. Bandingkan gerak kedua cakram pada setiap modus. Pada modus elastis, cari penampang yang paling sedikit berputar sepanjang satu siklus, lalu bandingkan posisi probe dengan bacaan simpul.`,
  modelNotes: "Massa poros diabaikan sehingga sudut berubah linier antara cakram. Torsi positif mengikuti sumbu +x pada cakram 1. Pada modus kaku, kecepatan awal nol membuat kedua cakram tetap pada sudut awal dengan torsi nol. Pada modus elastis, animasi menyapu fase pada laju tetap.",
  camera: { position: [3.9, 2.45, 6.8], target: [0, -0.16, 0], fov: 32 },
  controls: [
    {
      id: "mode", kind: "select", label: "Modus",
      options: [{ value: 0, label: "Modus kaku (ω₁ = 0)" }, { value: 1, label: "Modus elastis (ω₂)" }],
    },
    { id: "jRatio", kind: "slider", label: "Rasio inersia J₂/J₁", ...torsionSliders.jRatio, format: value => decimal(value, 2) },
    { id: "probeS", kind: "slider", label: "Posisi probe dari cakram 1", ...torsionSliders.probeS, unit: "m", format: value => decimal(value, 2) },
    { id: "ampRad", kind: "slider", label: "Sudut awal cakram 1", ...torsionSliders.ampRad, unit: "rad", format: value => decimal(value, 2) },
  ],
  defaults: torsionDefaults,
  animation: { speedRadPerSec: Math.sqrt(6), defaultPlaying: false, label: "Putar fase" },
  legend: [
    { label: "Garis cat dan sudut puntir", color: stripeColor },
    { label: "Arah torsi", color: torqueColor },
    { label: "Posisi awal", color: "#8394a6" },
    { label: "Simpul", color: nodeColor },
  ],
  challenge: {
    question: "Untuk J₁ = 1 kg·m² dan J₂ = 2 kg·m², tentukan ω₂, rasio θ₁/θ₂, dan jarak simpul dari cakram 1 pada modus elastis.",
    choices: [
      { id: "a", label: "√6 rad/s, −2, dan 0,533 m" },
      { id: "b", label: "√6 rad/s, −½, dan 0,267 m" },
      { id: "c", label: "√2 rad/s, −2, dan 0,400 m" },
      { id: "d", label: "0 rad/s, 1, dan 0,533 m" },
    ],
    correctId: "a",
    explanation: "Frekuensi sudutnya memenuhi ω₂² = 4(1/1 + 1/2) = 6. Pada modus elastis, J₁θ₁ + J₂θ₂ = 0, sehingga θ₁/θ₂ = −2. Sudut penampang nol pada s = 2L/3 ≈ 0,533 m dari cakram 1. Saat θ₁ = 0,10 rad, θ₂ = −0,05 rad dan T = −0,60 N·m.",
  },
  sample,
  buildBaselineSpec,
};
