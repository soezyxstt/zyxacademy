import type { Scene3dSpec } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import type {
  CampusLab, CampusLinked2d, CampusReadout, CampusSceneData, MaterialPreset, SolidPrimitive, SurfacePrimitive,
  Vec3, VectorField,
} from "../../contract";
import { heatExchangerInputs, solveHeatExchanger, type HeatExchanger } from "./model";

const { examWaterMassFlow, oilInlet, waterInlet, overallCoefficient } = heatExchangerInputs;
const defaults = { flowMode: 0, sliceX: 0.5, mc: examWaterMassFlow, cutawayDeg: 135 };
const tau = 2 * Math.PI;
const deg = Math.PI / 180;
const halfLength = 2.2;
const shellRadius = 0.76;
const shellBore = 0.69;
const copperRadius = 0.37;
const copperBore = 0.303;
const openingCenter = -20 * deg;
const temperatureRange: [number, number] = [25, 85];
const temperatureTicks = [25, 40, 55, 70, 85];
const hotColor = "#de553b";
const coldColor = "#178ebc";
const inspectionColor = "#28a9a4";
const oilArrowColor = "#f8b553";
const waterArrowColor = "#49cef1";
const massFlowFormat = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 5 });
const decimal = (value: number, digits: number) => value.toFixed(digits).replace(".", ",");
const temp = (value: number) => decimal(value, 2);

function bounded(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

function resolveState(state: Record<string, number>) {
  const sliceX = bounded(state.sliceX, 0, 1, defaults.sliceX);
  const cutaway = deg * bounded(state.cutawayDeg, 60, 210, defaults.cutawayDeg);
  const massFlow = bounded(state.mc, 0.8, 3, defaults.mc);
  const solution = solveHeatExchanger(massFlow, state.flowMode === 1 ? "parallel" : "counterflow");
  return { sliceX, cutaway, solution };
}

const axialPosition = (x: number) => halfLength * (2 * x - 1);

// A cylinder aligned from local +Y to world +X maps local +X to world -Y.
function radialPoint(x: number, radius: number, angle: number): Vec3 {
  return [x, -radius * Math.sin(angle), radius * Math.cos(angle)];
}

function cutCylinder(id: string, extent: number, outer: number, inner: number, opening: number, center: number, material: MaterialPreset): SolidPrimitive {
  return {
    id, kind: "cylinder", from: [-extent, 0, 0], to: [extent, 0, 0],
    radiusTop: outer, innerRadius: inner, openEnded: true,
    thetaStart: center + opening / 2, thetaLength: tau - opening, radialSegments: 96, material,
  };
}

function buildSolids(cutaway: number, sliceX: number): SolidPrimitive[] {
  const shellMaterial = { color: "#a9bfca", metalness: 0.68, roughness: 0.29, opacity: 0.38 };
  const traceMaterial = { color: inspectionColor, emissive: inspectionColor, emissiveIntensity: 0.32, roughness: 0.32 };
  const sliceCenter: Vec3 = [axialPosition(sliceX), 0, 0];
  const solids: SolidPrimitive[] = [
    cutCylinder("steel-shell", halfLength, shellRadius, shellBore, cutaway, openingCenter, shellMaterial),
    cutCylinder("copper-tube", 2.43, copperRadius, copperBore, cutaway - 12 * deg, openingCenter + 8 * deg, "copper"),
    { id: "inspection-ring", kind: "torus", center: sliceCenter, normal: [1, 0, 0], radius: 0.96, tube: 0.016, material: traceMaterial },
    { id: "inspection-bore", kind: "torus", center: sliceCenter, normal: [1, 0, 0], radius: copperBore - 0.016, tube: 0.01, material: traceMaterial },
  ];

  for (const side of [-1, 1]) {
    const end = side === -1 ? "left" : "right";
    const nozzleX = side * 1.94;
    const nozzleDirection = -side;
    const supportX = side * 1.28;
    solids.push(
      { id: end + "-shell-collar", kind: "annulus", center: [nozzleX, 0, 0], normal: [1, 0, 0], innerRadius: shellBore - 0.006, outerRadius: 0.785, thickness: 0.27, material: "steel" },
      { id: end + "-gasket", kind: "annulus", center: [side * 2.105, 0, 0], normal: [1, 0, 0], innerRadius: copperRadius, outerRadius: 0.874, thickness: 0.035, material: "rubber" },
      { id: end + "-shell-flange", kind: "annulus", center: [side * 2.19, 0, 0], normal: [1, 0, 0], innerRadius: copperRadius, outerRadius: 0.92, thickness: 0.135, material: "steel" },
      { id: end + "-water-coupling", kind: "annulus", center: [side * 2.42, 0, 0], normal: [1, 0, 0], innerRadius: copperBore, outerRadius: 0.41, thickness: 0.13, material: "copper" },
      {
        id: end + "-oil-nozzle", kind: "cylinder", from: [nozzleX, nozzleDirection * 0.73, 0], to: [nozzleX, nozzleDirection * 1.26, 0],
        radiusTop: 0.172, innerRadius: 0.126, material: "steel",
      },
      {
        id: end + "-nozzle-flange", kind: "annulus", center: [nozzleX, nozzleDirection * 1.23, 0], normal: [0, 1, 0],
        innerRadius: 0.126, outerRadius: 0.233, thickness: 0.086, material: "darkSteel",
      },
      { id: end + "-support", kind: "box", center: [supportX, -0.95, -0.11], size: [0.19, 0.42, 0.4], material: "darkSteel" },
      { id: end + "-support-foot", kind: "box", center: [supportX, -1.19, -0.11], size: [0.44, 0.085, 0.71], material: "steel" },
    );
    for (let index = 0; index < 10; index++) {
      const angle = tau * (index + 0.5) / 10;
      solids.push({
        id: end + "-bolt-" + index, kind: "sphere", center: radialPoint(side * 2.265, 0.843, angle),
        radius: 0.047, material: "darkSteel",
      });
    }
  }
  return solids;
}

function thermalSurface(
  id: string, radius: number, opening: number, center: number, temperatures: number[], opacity: number,
): SurfacePrimitive {
  const uCount = temperatures.length;
  const vCount = 49;
  const positions = new Float32Array(uCount * vCount * 3);
  const scalars = new Float32Array(uCount * vCount);

  for (let v = 0; v < vCount; v++) {
    const angle = center + opening / 2 + (tau - opening) * v / (vCount - 1);
    const [, y, z] = radialPoint(0, radius, angle);
    for (let u = 0; u < uCount; u++) {
      const index = v * uCount + u;
      positions[index * 3] = axialPosition(u / (uCount - 1));
      positions[index * 3 + 1] = y;
      positions[index * 3 + 2] = z;
      scalars[index] = temperatures[u];
    }
  }
  return {
    id, uCount, vCount, positions, scalars, opacity,
    colormap: "coolwarm", scalarRange: temperatureRange, unlitScalar: true,
  };
}

function flowArrows(
  id: string, direction: number, phase: number, radius: number, angle: number, defaultColor: string,
): VectorField {
  const length = 0.32;
  const travel = 2 * halfLength - length - 0.2;
  return {
    id, defaultColor, shaftRadius: 0.026, headRadius: 0.054, headLengthRatio: 0.36,
    vectors: Array.from({ length: 8 }, (_, i) => {
      const progress = i / 8 + phase;
      const x = direction * ((progress - Math.floor(progress) - 0.5) * travel - length / 2);
      return { origin: radialPoint(x, radius, angle), dir: [direction, 0, 0], length };
    }),
  };
}

function heatFluxArrows(solution: HeatExchanger, cutaway: number): VectorField {
  const wallMidpoint = (copperRadius + copperBore) / 2;
  const maximumFlux = overallCoefficient * (oilInlet - waterInlet);
  const angles = [openingCenter - cutaway * 0.28, openingCenter + cutaway * 0.28];
  return {
    id: "radial-heat-flux", colormap: "turbo", scalarRange: [0, maximumFlux / 1000],
    shaftRadius: 0.016, headRadius: 0.039, headLengthRatio: 0.37,
    vectors: Array.from({ length: 7 }, (_, i) => {
      const x = 0.1 + 0.8 * i / 6;
      const { heatFlux } = solution.at(x);
      const length = 0.16 + 0.43 * heatFlux / maximumFlux;
      // Center each glyph on the tube wall so even small fluxes span both interfaces.
      return angles.map((angle) => ({
        origin: radialPoint(axialPosition(x), wallMidpoint + length / 2, angle),
        dir: radialPoint(0, -1, angle),
        length, scalar: heatFlux / 1000,
      }));
    }).flat(),
  };
}

function buildPlot(solution: HeatExchanger, sliceX: number, profile: ReturnType<HeatExchanger["at"]>[]): CampusLinked2d {
  const counterflow = solution.flowMode === "counterflow";
  const modeLabel = counterflow ? "Aliran berlawanan" : "Aliran searah";
  const left = 47, right = 459, top = 32, bottom = 171;
  const xAt = (x: number) => left + (right - left) * x;
  const yAt = (temperature: number) =>
    bottom - (bottom - top) * (temperature - temperatureRange[0]) / (temperatureRange[1] - temperatureRange[0]);
  const line = (x1: number, y1: number, x2: number, y2: number, style: string) =>
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${style}/>`;
  const curve = (key: "oilTemperature" | "waterTemperature", color: string) => {
    const points = profile.map((sample, i) =>
      `${xAt(i / (profile.length - 1)).toFixed(2)},${yAt(sample[key]).toFixed(2)}`).join(" ");
    return `<polyline points="${points}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
  };
  const dot = (x: number, y: number, color: string, radius: number) =>
    `<circle cx="${x}" cy="${y}" r="${radius}" fill="${color}"/>`;

  const oilOutlet = yAt(solution.oilOutlet);
  const waterOutlet = yAt(solution.waterOutlet);
  const waterOutletX = counterflow ? left : right;
  const outletDifference = solution.waterOutlet - solution.oilOutlet;
  const relation = Math.abs(outletDifference) < 1e-9 ? "=" : outletDifference > 0 ? "&gt;" : "&lt;";
  const outletText = `Air keluar ${temp(solution.waterOutlet)} °C ${relation} minyak keluar ${temp(solution.oilOutlet)} °C`;
  const local = solution.at(sliceX);
  const cursor = xAt(sliceX);
  const oilY = yAt(local.oilTemperature);
  const waterY = yAt(local.waterTemperature);
  const bracketX = cursor + (sliceX < 0.70 ? 13 : -13);
  const bracket = `M${bracketX - 4},${oilY}h8 M${bracketX},${oilY}V${waterY} M${bracketX - 4},${waterY}h8`;
  const ariaLabel = `Profil suhu ${modeLabel.toLowerCase()} dengan irisan pada x ${temp(sliceX)}. `
    + `Minyak masuk ${oilInlet} °C dan keluar ${temp(solution.oilOutlet)} °C. `
    + `Air masuk ${waterInlet} °C dan keluar ${temp(solution.waterOutlet)} °C. `
    + `Selisih suhu pada irisan ${temp(local.temperatureDifference)} K.`;
  const gridY = temperatureTicks.map((tick) => {
    const y = yAt(tick);
    return line(left, y, right, y, 'stroke="currentColor" opacity=".19"')
      + `<text x="${left - 8}" y="${y + 4}" text-anchor="end">${tick}</text>`;
  }).join("");
  const gridX = [0, 0.25, 0.5, 0.75, 1].map((tick) => {
    const x = xAt(tick);
    return line(x, bottom, x, bottom + 4, 'stroke="currentColor" opacity=".52"')
      + `<text x="${x}" y="${bottom + 19}" text-anchor="middle">${String(tick).replace(".", ",")}</text>`;
  }).join("");

  return {
    title: "Profil suhu sepanjang pipa",
    ariaLabel,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 238" role="img" aria-label="${ariaLabel}">
      <g fill="currentColor" font-family="inherit" font-size="13">
        <text x="13" y="20">T (°C)</text>
        ${line(163, 15, 186, 15, `stroke="${hotColor}" stroke-width="3"`)}<text x="193" y="20">Minyak</text>
        ${line(270, 15, 293, 15, `stroke="${coldColor}" stroke-width="3"`)}<text x="300" y="20">Air</text>
        ${gridY}${gridX}
        <path d="M${left} ${top}V${bottom}H${right}" fill="none" stroke="currentColor" opacity=".52"/>
        ${line(left, oilOutlet, right, oilOutlet, `stroke="${hotColor}" opacity=".54" stroke-dasharray="5 4"`)}
        ${line(left, waterOutlet, right, waterOutlet, `stroke="${coldColor}" opacity=".54" stroke-dasharray="5 4"`)}
        ${line(cursor, top, cursor, bottom, `stroke="${inspectionColor}" stroke-width="1.5" stroke-dasharray="4 3"`)}
        ${curve("oilTemperature", hotColor)}
        ${curve("waterTemperature", coldColor)}
        ${dot(right, oilOutlet, hotColor, 4)}${dot(waterOutletX, waterOutlet, coldColor, 4)}
        ${dot(cursor, oilY, hotColor, 4.5)}${dot(cursor, waterY, coldColor, 4.5)}
        <path d="${bracket}" stroke="currentColor" stroke-width="1.2" fill="none"/>
        <text x="${bracketX + (sliceX < 0.70 ? 8 : -8)}" y="${(oilY + waterY) / 2 + 4}" text-anchor="${sliceX < 0.70 ? "start" : "end"}">ΔT</text>
        <text x="${(left + right) / 2}" y="207" text-anchor="middle">x = Aₓ/A</text>
        <text x="${(left + right) / 2}" y="230" text-anchor="middle" font-weight="600">${outletText}</text>
      </g>
    </svg>`,
  };
}

const metrics = [
  { label: "Laju perpindahan kalor", tex: "q", unit: "kW", digits: 3, emphasis: true, value: (hx: HeatExchanger) => hx.heatRate / 1000 },
  { label: "Suhu minyak keluar", tex: "T_{h,o}", unit: "°C", digits: 2, value: (hx: HeatExchanger) => hx.oilOutlet },
  { label: "Suhu air keluar", tex: "T_{c,o}", unit: "°C", digits: 2, value: (hx: HeatExchanger) => hx.waterOutlet },
  { label: "Beda suhu rerata logaritmik", tex: "\\Delta T_{\\mathrm{lm}}", unit: "K", digits: 4, value: (hx: HeatExchanger) => hx.lmtd },
  { label: "Efektivitas", tex: "\\varepsilon", digits: 4, value: (hx: HeatExchanger) => hx.effectiveness },
  { label: "Jumlah satuan perpindahan", tex: "\\mathrm{NTU}", digits: 3, value: (hx: HeatExchanger) => hx.ntu },
];

function readouts(solution: HeatExchanger, sliceX: number): CampusReadout[] {
  const local = solution.at(sliceX);
  return [
    ...metrics.map(({ label, tex, unit, digits, emphasis, value }) =>
      ({ label, tex, unit, emphasis, value: decimal(value(solution), digits) })),
    { label: "Suhu minyak pada irisan", tex: "T_h(x)", value: temp(local.oilTemperature), unit: "°C" },
    { label: "Suhu air pada irisan", tex: "T_c(x)", value: temp(local.waterTemperature), unit: "°C" },
    { label: "Beda suhu pada irisan", tex: "\\Delta T(x)", value: temp(local.temperatureDifference), unit: "K" },
    { label: "Fluks kalor pada irisan", tex: "q''(x)", value: decimal(local.heatFlux / 1000, 3), unit: "kW/m²", emphasis: true },
  ];
}

function sample(state: Record<string, number>, phaseRad: number): CampusSceneData {
  const { sliceX, cutaway, solution } = resolveState(state);
  const counterflow = solution.flowMode === "counterflow";
  const phase = Number.isFinite(phaseRad) ? (phaseRad % tau) / tau : 0;
  const profile = Array.from({ length: 65 }, (_, i) => solution.at(i / 64));
  return {
    bounds: { min: [-2.67, -1.49, -1], max: [2.67, 1.49, 1] },
    solids: buildSolids(cutaway, sliceX),
    curves: [],
    surfaces: [
      thermalSurface("oil-temperature", shellBore - 0.021, cutaway + 14 * deg, openingCenter, profile.map((point) => point.oilTemperature), 0.94),
      thermalSurface("water-temperature", copperBore - 0.018, cutaway + 5 * deg, openingCenter + 8 * deg, profile.map((point) => point.waterTemperature), 1),
    ],
    vectorFields: [
      flowArrows("oil-flow", 1, phase, 0.55, openingCenter - cutaway * 0.17, oilArrowColor),
      flowArrows("water-flow", counterflow ? -1 : 1, phase + 0.18, 0.11, openingCenter + cutaway * 0.12, waterArrowColor),
      heatFluxArrows(solution, cutaway),
    ],
    coordFrames: [],
    angleArcs: [],
    labels: [
      { id: "oil-inlet", position: [-2.01, 1.43, 0.07], text: `Minyak masuk ${oilInlet} °C`, tone: "warning" },
      { id: "oil-outlet", position: [1.7, -1.04, 0.16], text: `Minyak keluar ${temp(solution.oilOutlet)} °C`, tone: "warning" },
      { id: "water-left", position: [-2.02, 0.26, 0.28], text: counterflow ? `Air keluar ${temp(solution.waterOutlet)} °C` : `Air masuk ${waterInlet} °C`, tone: "primary" },
      { id: "water-right", position: [1.93, 0.47, 0.4], text: counterflow ? `Air masuk ${waterInlet} °C` : `Air keluar ${temp(solution.waterOutlet)} °C`, tone: "primary" },
    ],
    readouts: readouts(solution, sliceX),
    linked2d: buildPlot(solution, sliceX, profile),
    colorbar: { label: "Suhu", unit: "°C", colormap: "coolwarm", min: temperatureRange[0], max: temperatureRange[1], ticks: temperatureTicks },
  };
}

function buildBaselineSpec(state: Record<string, number>, phaseRad: number): Scene3dSpec {
  const { sliceX, solution } = resolveState(state);
  const local = solution.at(sliceX);
  const direction = solution.flowMode === "counterflow" ? -1 : 1;
  const phase = Number.isFinite(phaseRad) ? (phaseRad % tau) / tau : 0;
  const flows = [
    { field: flowArrows("oil-flow", 1, phase, 0.82, 0, oilArrowColor), color: "warning" },
    { field: flowArrows("water-flow", direction, phase + 0.18, 0.45, 0, waterArrowColor), color: "primary" },
  ] as const;
  const vectors = flows.flatMap(({ field, color }) => field.vectors.map(({ origin, dir, length }) => ({
    from: origin,
    to: [origin[0] + dir[0] * length, origin[1], origin[2]] as Vec3,
    color,
  })));

  return {
    summary: "Penukar kalor pipa konsentris. Bandingkan suhu minyak dan air pada irisan yang sama.",
    showAxes: false,
    objects: [
      { type: "cylinder", center: [0, 0, 0], radius: shellRadius, height: 2 * halfLength, axis: "x", color: "muted" },
      { type: "cylinder", center: [0, 0, 0], radius: copperRadius, height: 4.86, axis: "x", color: "secondary" },
    ],
    thermalFields: [{
      mode: "convection", shape: "rod", center: [axialPosition(sliceX), 1.2, 0], axis: "z",
      hot: local.oilTemperature, cold: local.waterTemperature, thickness: 0.24, area: 1,
      coefficient: overallCoefficient, temperatureUnit: "°C", label: "Irisan, bidang acuan 1 m²",
    }],
    vectors,
    readouts: [
      ...metrics.map(({ label, unit, digits, value }) => ({ label, unit, digits, expression: String(value(solution)), format: "decimal" as const })),
      { label: "Beda suhu pada irisan", expression: String(local.temperatureDifference), unit: "K", digits: 2 },
    ],
  };
}

export const ms3103HxLab: CampusLab = {
  id: "ms3103-hx",
  courseCode: "MS3103",
  courseName: "Perpindahan Panas dan Massa",
  discipline: "Teknik Mesin",
  sourceRef: "ITB UP 3 No. 2, Bab 11",
  title: "Penukar kalor pipa konsentris minyak-air",
  subtitle: "Aliran berlawanan dan searah",
  prompt: "Pada soal UP 3 No. 2, minyak masuk pada 82 °C dan air pada 27 °C. Penukar kalor memiliki luas 28 m² dan koefisien perpindahan kalor menyeluruh 570 W/(m² K). Minyak mengalir 2,5 kg/s dengan kalor jenis 2.100 J/(kg K), sedangkan kalor jenis air 4.175 J/(kg K). Pada kondisi awal, air mengalir 1,52051 kg/s. Bandingkan suhu keluar kedua fluida pada aliran berlawanan dan searah. Geser irisan untuk memeriksa arah dan besar fluks kalor di sepanjang pipa.",
  modelNotes: "Model tunak ε-NTU dengan U dan kalor jenis konstan serta selubung terisolasi. Posisi x = Aₓ/A diukur dari sisi masuk minyak. Panjang dan diameter pipa digambar secara skematis. Panjang panah radial bertambah sesuai fluks kalor setempat.",
  camera: { position: [3.54, 2.64, 7.22], target: [0, 0.02, 0], fov: 36 },
  defaults,
  controls: [
    {
      id: "flowMode", kind: "select", label: "Arah aliran",
      options: [{ value: 0, label: "Aliran berlawanan (counterflow)" }, { value: 1, label: "Aliran searah (parallel flow)" }],
    },
    { id: "sliceX", kind: "slider", label: "Posisi irisan", min: 0, max: 1, step: 0.02, format: temp },
    { id: "mc", kind: "slider", label: "Laju aliran massa air", min: 0.8, max: 3, step: 0.02, unit: "kg/s", format: (value) => massFlowFormat.format(value) + " kg/s" },
    { id: "cutawayDeg", kind: "slider", label: "Sudut bukaan", min: 60, max: 210, step: 15, unit: "°" },
  ],
  animation: { defaultPlaying: true, speedRadPerSec: 1.4, label: "Aliran fluida" },
  legend: [
    { label: "Aliran minyak", color: oilArrowColor },
    { label: "Aliran air", color: waterArrowColor },
    { label: "Fluks kalor", color: "#2fe2b0" },
    { label: "Irisan", color: inspectionColor },
  ],
  challenge: {
    question: "Pada laju aliran massa air 1,52051 kg/s, bagaimana suhu air keluar dibandingkan dengan suhu minyak keluar pada aliran berlawanan?",
    choices: [
      { id: "higher", label: "Air keluar lebih panas, 63,39 °C dibandingkan 38,00 °C." },
      { id: "lower", label: "Air keluar lebih dingin, 27,00 °C dibandingkan 38,00 °C." },
      { id: "equal", label: "Keduanya keluar pada suhu yang sama karena laju kalor kedua fluida sama besar." },
    ],
    correctId: "higher",
    explanation: "Air mencapai 63,39 °C saat meninggalkan pipa di sisi tempat minyak masuk pada 82 °C. Minyak mencapai 38,00 °C di sisi lain, tempat air masuk pada 27 °C. Pada setiap irisan, minyak lebih panas daripada air sehingga kalor mengalir ke dalam menuju air.",
  },
  sample,
  buildBaselineSpec,
};
