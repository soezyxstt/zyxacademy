import type { Scene3dSpec } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import type {
  CampusLabel, CampusLab, CampusLinked2d, CampusSceneData, SolidPrimitive, SurfacePrimitive, Vec3,
} from "../../contract";
import { colormapHex } from "../../engine/colormaps";
import {
  dopplerDefaults, dopplerSliders, machConeTangent, solveDoppler, SOUND_SPEED, TAU, type DopplerSolution,
} from "./model";

const frontColor = "#d65b35";
const rearColor = "#327eb9";
const shockColor = "#de4d48";
const motionColor = "#158a95";
const xAxis: Vec3 = [1, 0, 0];
const zAxis: Vec3 = [0, 0, 1];
const observers = [
  { id: "front", name: "Pengamat depan", letter: "A", x: 5.1, inward: -1, color: frontColor, tone: "secondary", subscript: "depan" },
  { id: "rear", name: "Pengamat belakang", letter: "B", x: -6.2, inward: 1, color: rearColor, tone: "primary", subscript: "belakang" },
] as const;

const decimal = (value: number, digits: number) => value.toFixed(digits).replace(".", ",");
const frequencyLabel = (frequency: number) => `${decimal(frequency, 1)} Hz`;

function aheadStatus(mach: number) {
  return mach === 1 ? "Muka gelombang bertumpuk" : "Sumber mendahului bunyi";
}

function measurements(solution: DopplerSolution) {
  const { mach, freq0, sourceSpeed, lambda0, forwardFrequency, rearFrequency, forwardWavelength, rearWavelength, machAngleRad } = solution;
  return [
    { label: "Cepat rambat bunyi", tex: "c", value: SOUND_SPEED, unit: "m/s", digits: 0 },
    { label: "Laju sumber", tex: "v_s", value: sourceSpeed, unit: "m/s", digits: 0 },
    { label: "Panjang gelombang sumber diam", tex: "\\lambda_0", value: lambda0, unit: "m", digits: 4 },
    { label: "Frekuensi depan", tex: "f_{\\text{depan}}", value: forwardFrequency, status: aheadStatus(mach), unit: "Hz", digits: 1, emphasis: true },
    { label: "Frekuensi belakang", tex: "f_{\\text{belakang}}", value: rearFrequency, unit: "Hz", digits: 1, emphasis: true },
    { label: "Panjang gelombang depan", tex: "\\lambda_{\\text{depan}}", value: forwardWavelength, unit: "m", digits: 4 },
    { label: "Panjang gelombang belakang", tex: "\\lambda_{\\text{belakang}}", value: rearWavelength, unit: "m", digits: 4 },
    { label: "Frekuensi pada sudut emisi 90°", tex: "f(90^\\circ)", value: freq0, unit: "Hz", digits: 1 },
    { label: "Setengah sudut Mach", tex: "\\theta_M", value: machAngleRad === null ? null : 360 * machAngleRad / TAU, unit: "°", digits: 3, emphasis: true },
  ];
}

function buildWavefronts(solution: DopplerSolution) {
  const { wavefronts, sceneScale, cutaway } = solution;
  const uCount = 33;
  const vCount = cutaway ? 15 : 25;
  const solids: SolidPrimitive[] = [];
  const surfaces: SurfacePrimitive[] = [];

  for (const { index, agePeriods, centerX, radius } of wavefronts) {
    if (radius === 0) continue;
    const x = centerX * sceneScale;
    const r = radius * sceneScale;
    const strength = 1 - agePeriods / wavefronts.length;
    const fade = Math.min(1, agePeriods * 3, wavefronts.length - agePeriods);
    const color = colormapHex("viridis", 0.2 + strength * 0.66);
    const positions = new Float32Array(uCount * vCount * 3);
    for (let v = 0; v < vCount; v++) {
      // The longitudinal cut lies in XY. The rear half stays visible from +z.
      const azimuth = (v / (vCount - 1) - 1) * (cutaway ? Math.PI : TAU);
      const radialY = Math.cos(azimuth);
      const radialZ = Math.sin(azimuth);
      for (let u = 0; u < uCount; u++) {
        const polar = Math.PI * u / (uCount - 1);
        const crossSection = r * Math.sin(polar);
        const offset = (v * uCount + u) * 3;
        positions[offset] = x + r * Math.cos(polar);
        positions[offset + 1] = crossSection * radialY;
        positions[offset + 2] = crossSection * radialZ;
      }
    }
    surfaces.push({
      id: `wavefront-${index}`, uCount, vCount, positions, doubleSided: true,
      material: { color, roughness: 0.34, metalness: 0.08, emissive: color, emissiveIntensity: 0.18 },
      opacity: (0.085 + 0.1 * strength) * fade,
    });
    solids.push({
      id: `wavefront-rim-${index}`, kind: "torus", center: [x, 0, 0], normal: zAxis, radius: r,
      tube: Math.min(0.016, r * 0.12),
      material: { color, emissive: color, emissiveIntensity: 0.55, roughness: 0.29, opacity: (0.46 + 0.36 * strength) * fade },
    });
  }

  return { solids, surfaces };
}

function buildEmitter(x: number): SolidPrimitive[] {
  const housing = { color: "#6e95aa", metalness: 0.72, roughness: 0.29 };
  return [
    { id: "emitter-body", kind: "cylinder", from: [x - 0.92, 0, 0], to: [x - 0.22, 0, 0], radiusBottom: 0.18, radiusTop: 0.27, material: housing },
    { id: "emitter-nose", kind: "cylinder", from: [x - 0.22, 0, 0], to: [x, 0, 0], radiusBottom: 0.27, radiusTop: 0.09, material: "aluminum" },
    { id: "emitter-trim", kind: "torus", center: [x - 0.26, 0, 0], normal: xAxis, radius: 0.264, tube: 0.028, material: "brass" },
    { id: "emitter-port", kind: "cylinder", from: [x - 0.022, 0, 0], to: [x + 0.009, 0, 0], radiusTop: 0.092, innerRadius: 0.055, material: "darkSteel" },
    { id: "emitter-diaphragm", kind: "sphere", center: [x - 0.014, 0, 0], radius: 0.054,
      material: { color: "#55bbc3", metalness: 0.35, roughness: 0.31, emissive: "#36c0cd", emissiveIntensity: 0.44 } },
  ];
}

function buildObserver({ id, x, inward, color }: typeof observers[number]): SolidPrimitive[] {
  return [
    { id: `${id}-base`, kind: "cylinder", from: [x, -1.12, 0], to: [x, -0.99, 0], radiusBottom: 0.37, radiusTop: 0.31, material: "darkSteel" },
    { id: `${id}-stand`, kind: "cylinder", from: [x, -0.99, 0], to: [x, 0, 0], radiusTop: 0.052, material: "steel" },
    { id: `${id}-mic`, kind: "cylinder", from: [x - inward * 0.28, 0, 0], to: [x, 0, 0],
      radiusBottom: 0.096, radiusTop: 0.13, material: { color, metalness: 0.44, roughness: 0.32 } },
    { id: `${id}-mesh`, kind: "cylinder", from: [x, 0, 0], to: [x + inward * 0.27, 0, 0],
      radiusTop: 0.125, material: "darkSteel" },
    ...[0.115, 0.19, 0.26].map((offset, index): SolidPrimitive => ({
      id: `${id}-grille-${index}`, kind: "torus", center: [x + inward * offset, 0, 0], normal: xAxis,
      radius: 0.126, tube: 0.012, material: "aluminum",
    })),
  ];
}

function shockGeometry(solution: DopplerSolution) {
  const { mach, sourceX, sceneScale, historyRadius, showMachCone, machAngleRad } = solution;
  if (!showMachCone || mach <= 1 || machAngleRad === null) return;
  const apex: Vec3 = [sourceX * sceneScale, 0, 0];
  const { axialOffset, radialDistance } = machConeTangent(mach, historyRadius * sceneScale);
  const base: Vec3 = [apex[0] - axialOffset, 0, 0];
  const rim: Vec3 = [base[0], radialDistance, 0];
  const tipRadius = Math.min(0.01, radialDistance * 0.25);
  // Truncate the tip along the cone so the remaining surface is still tangent.
  const tip: Vec3 = [apex[0] - tipRadius * axialOffset / radialDistance, 0, 0];
  const arcRadius = Math.min(1.45, Math.hypot(axialOffset, radialDistance) * 0.65);
  return { apex, base, rim, tip, tipRadius, radius: radialDistance, angle: machAngleRad, arcRadius };
}

function linkedDiagram({ mach, forwardFrequency, rearFrequency }: DopplerSolution): CampusLinked2d {
  const left = 53;
  const right = 365;
  const width = right - left;
  const seconds = Math.min(0.01, 8 / (forwardFrequency ?? rearFrequency));
  const lastMs = 1000 * seconds;
  const waveform = (frequency: number, y: number) => Array.from({ length: 193 }, (_, index) => {
    const t = index / 192;
    return `${(left + t * width).toFixed(2)},${(y - 15 * Math.sin(TAU * frequency * seconds * t)).toFixed(2)}`;
  }).join(" ");

  const row = (name: string, frequency: number | null, color: string, y: number) => `
    <text x="${left}" y="${y - 25}" font-weight="600">${name}</text>
    <text x="${right}" y="${y - 25}" text-anchor="end">${frequency === null ? "" : frequencyLabel(frequency)}</text>
    <path d="M${left} ${y}H${right}" stroke="currentColor" stroke-opacity=".24"/>
    ${frequency === null
      ? `<text x="${(left + right) / 2}" y="${y - 7}" text-anchor="middle">${aheadStatus(mach)}</text>`
      : `<polyline points="${waveform(frequency, y)}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`}`;

  const top = 210;
  const bottom = 325;
  const maxRatio = 20;
  const minRatio = 0.4;
  const endMach = dopplerSliders.mach.max;
  const plotX = (m: number) => (left + width * m / endMach).toFixed(2);
  const plotY = (ratio: number) => (bottom - (bottom - top) * Math.log(ratio / minRatio) / Math.log(maxRatio / minRatio)).toFixed(2);
  const curve = (sign: number, end: number) => Array.from({ length: 97 }, (_, index) => {
    const m = end * index / 96;
    return `${plotX(m)},${plotY(1 / (1 - sign * m))}`;
  }).join(" ");
  const ratioFront = mach < 1 ? 1 / (1 - mach) : null;

  return {
    title: "Sinyal pada kedua pengamat",
    ariaLabel: `Gelombang tekanan pada skala waktu bersama. Di depan, ${forwardFrequency === null ? aheadStatus(mach).toLowerCase() : frequencyLabel(forwardFrequency)}. Di belakang, ${frequencyLabel(rearFrequency)}. Grafik rasio frekuensi terhadap bilangan Mach.`,
    caption: "Tekanan dinormalisasi. Grafik rasio memakai skala logaritmik. Garis vertikal putus-putus menandai $M = 1$.",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 383 374" aria-hidden="true" focusable="false">
  <g fill="currentColor" font-family="inherit" font-size="13">
    ${row("Pengamat depan", forwardFrequency, frontColor, 47)}
    ${row("Pengamat belakang", rearFrequency, rearColor, 112)}
    <path d="M${left} 135H${right} M${left} 135v5 M${(left + right) / 2} 135v5 M${right} 135v5" fill="none" stroke="currentColor" stroke-opacity=".45"/>
    <text x="${left}" y="156" text-anchor="middle">0</text>
    <text x="${(left + right) / 2}" y="156" text-anchor="middle">${decimal(lastMs / 2, lastMs >= 1 ? 1 : 2)}</text>
    <text x="${right}" y="156" text-anchor="end">${decimal(lastMs, lastMs >= 1 ? 1 : 2)} ms</text>
    <text x="${left}" y="186" font-weight="600">Rasio frekuensi f/f₀</text>
    ${[0.5, 1, 2, 4, 10, 20].map(ratio => `
    <path d="M${left} ${plotY(ratio)}H${right}" stroke="currentColor" stroke-opacity=".17"/>
    <text x="40" y="${Number(plotY(ratio)) + 4}" text-anchor="end">${String(ratio).replace(".", ",")}</text>`).join("")}
    <path d="M${left} ${top}V${bottom}H${right}" fill="none" stroke="currentColor" stroke-opacity=".45"/>
    <path d="M${plotX(1)} ${top}V${bottom}" stroke="currentColor" stroke-opacity=".45" stroke-dasharray="4 4"/>
    <path d="M${plotX(mach)} ${top}V${bottom}" stroke="currentColor" stroke-opacity=".32"/>
    <polyline points="${curve(1, 1 - 1 / maxRatio)}" fill="none" stroke="${frontColor}" stroke-width="2.2"/>
    <polyline points="${curve(-1, endMach)}" fill="none" stroke="${rearColor}" stroke-width="2.2"/>
    <circle cx="${plotX(mach)}" cy="${plotY(1 / (1 + mach))}" r="4" fill="${rearColor}"/>
    ${ratioFront !== null && ratioFront <= maxRatio
      ? `<circle cx="${plotX(mach)}" cy="${plotY(ratioFront)}" r="5.5" fill="none" stroke="${frontColor}" stroke-width="2"/>`
      : ""}
    ${[0, 0.5, 1, 1.5].map(m => `<text x="${plotX(m)}" y="346" text-anchor="middle">${String(m).replace(".", ",")}</text>`).join("")}
    <text x="${right}" y="366" text-anchor="end">Bilangan Mach M</text>
  </g>
</svg>`,
  };
}

function sample(state: Record<string, number>, phaseRad: number): CampusSceneData {
  const solution = solveDoppler(state, phaseRad);
  const x = solution.sourceX * solution.sceneScale;
  const waves = buildWavefronts(solution);
  const shock = shockGeometry(solution);
  const arrowLength = Math.min(1.9, 1.43 * solution.mach);
  const labels: CampusLabel[] = observers.map(({ id, name, letter, x: observerX, tone, subscript }) => ({
    id: `${id}-observer`, position: [observerX, 0.85, 0],
    text: `${name} ${letter}`,
    tex: `\\mathrm{${letter}}\\quad f_{\\text{${subscript}}},\\ \\lambda_{\\text{${subscript}}}`, tone,
  }));
  if (arrowLength > 0) labels.push({ id: "source-velocity", position: [x + 0.15 + arrowLength / 2, 0.95, 0], tex: "\\mathbf{v}_s", tone: "primary" });
  if (shock) {
    labels.push({
      id: "mach-angle-label", tex: "\\theta_M", tone: "error",
      position: [x - 1.29 * shock.arcRadius * Math.cos(shock.angle / 2), 1.29 * shock.arcRadius * Math.sin(shock.angle / 2) + 0.11, 0],
    });
  }

  return {
    bounds: { min: [-11.2, -5.8, -5.8], max: [6.5, 5.8, 5.8] },
    solids: [
      ...waves.solids, ...buildEmitter(x), ...observers.flatMap(buildObserver),
      ...(shock ? [{
        id: "mach-shock-cone", kind: "cylinder" as const, from: shock.base, to: shock.tip,
        radiusBottom: shock.radius, radiusTop: shock.tipRadius, openEnded: true, radialSegments: 64,
        material: { color: shockColor, roughness: 0.31, opacity: 0.24, emissive: shockColor, emissiveIntensity: 0.43 },
      }] : []),
    ],
    curves: [
      { id: "receiver-axis", points: [[observers[1].x, 0, 0], [observers[0].x, 0, 0]],
        radius: 0.011, dashed: true, material: { color: "#688599", opacity: 0.61, unlit: true } },
      ...(shock ? [{
        id: "mach-generator", points: [shock.apex, shock.rim], radius: 0.017,
        material: { color: shockColor, unlit: true },
      }] : []),
    ],
    surfaces: waves.surfaces,
    vectorFields: arrowLength > 0 ? [{
      id: "source-motion", shaftRadius: 0.027, headRadius: 0.084,
      vectors: [{ origin: [x + 0.15, 0.48, 0], dir: xAxis, length: arrowLength, color: motionColor }],
    }] : [],
    coordFrames: [],
    angleArcs: shock ? [{
      id: "mach-half-angle", center: shock.apex, normal: [0, 0, -1], startDir: [-1, 0, 0],
      angleRad: shock.angle, radius: shock.arcRadius, color: shockColor,
    }] : [],
    labels,
    readouts: measurements(solution).flatMap(({ value, digits, status, unit, ...reading }) => {
      if (value !== null) return [{ ...reading, value: decimal(value, digits), unit }];
      return status ? [{ ...reading, value: status }] : [];
    }),
    linked2d: linkedDiagram(solution),
  };
}

function buildBaselineSpec(state: Record<string, number>, phaseRad: number): Scene3dSpec {
  const solution = solveDoppler(state, phaseRad);
  const { sceneScale, sourceX, wavefronts, mach } = solution;
  const x = sourceX * sceneScale;
  const shock = shockGeometry(solution);
  const summary = mach < 1
    ? "Muka gelombang merapat di depan sumber dan merenggang di belakang."
    : mach === 1 ? "Muka gelombang bertumpuk di posisi sumber saat lajunya sama dengan cepat rambat bunyi."
      : "Muka gelombang dari emisi sebelumnya menyinggung selubung kerucut Mach.";
  return {
    defaultView: "3d",
    objects: [
      { type: "cylinder", center: [x - 0.57, 0, 0], height: 0.7, radius: 0.18, topRadius: 0.27, axis: "x", color: "muted" },
      { type: "cylinder", center: [x - 0.11, 0, 0], height: 0.22, radius: 0.27, topRadius: 0.09, axis: "x", color: "primary" },
    ],
    spheres: wavefronts.filter(wave => wave.radius > 0).map(({ index, radius, centerX }) => ({
      id: `wave_${index}`, position: [centerX * sceneScale, 0, 0], radius: radius * sceneScale,
      opacity: 0.1, color: index < 4 ? "success" : "primary",
    })),
    points: observers.map(({ name, letter, x: observerX, tone }) => ({
      position: [observerX, 0, 0], label: `${letter} · ${name}`, color: tone,
    })),
    vectors: mach > 0 ? [{ from: [x + 0.15, 0.48, 0], to: [x + 0.15 + Math.min(1.9, 1.43 * mach), 0.48, 0], label: "$v_s$", color: "primary" }] : [],
    segments: shock ? [
      { from: shock.apex, to: shock.rim, color: "error", label: "$\\theta_M$" },
      { from: shock.apex, to: [shock.base[0], -shock.radius, 0], color: "error" },
    ] : [],
    readouts: measurements(solution).flatMap(({ label, value, unit, digits }) => value === null ? [] : [{
      label, expression: value.toFixed(12), unit, digits, format: "decimal" as const,
    }]),
    view2d: { plane: "xy", title: "Penampang sepanjang lintasan sumber", caption: "Pusat lingkaran menandai posisi sumber saat muka gelombang itu dipancarkan." },
    showAxes: false,
    summary,
  };
}

export const physDopplerLab: CampusLab = {
  id: "phys-doppler",
  courseCode: "FI1101/FI1201",
  courseName: "Fisika Dasar I & II",
  discipline: "Fisika",
  sourceRef: "Konteks ITB FI1101/FI1201. OpenStax University Physics §17.7 dan §17.8",
  title: "Efek Doppler 3D dan kerucut Mach",
  subtitle: "Muka gelombang bunyi dari sumber bergerak",
  prompt: "Bayangkan kamu berdiri di depan sirene yang mendekat. Coba geser bilangan Mach dari 0 ke 0,50. Bandingkan jarak antara muka gelombang di depan dan belakang. Lanjutkan dari 1,00 ke 1,40 untuk melihat kapan kerucut Mach terbentuk.",
  modelNotes: "Kedua mikrofon diam dalam udara tenang dengan $c = 340$ m/s. Untuk satu urutan kedatangan gelombang, $f(\\theta)=f_0/(1-M\\cos\\theta)$, dengan $\\theta$ diukur dari arah gerak saat emisi. Animasi memperlambat dan mengulang satu selang emisi. Skala ruang menyesuaikan agar jejak gelombang tetap terlihat.",
  camera: { position: [0.6, 5.1, 24], target: [-1, 0, 0], fov: 44 },
  controls: [
    { id: "mach", kind: "slider", label: "Bilangan Mach", ...dopplerSliders.mach, format: value => decimal(value, 2) },
    { id: "freq0", kind: "slider", label: "Frekuensi sumber", ...dopplerSliders.freq0, unit: "Hz" },
    { id: "cutaway", kind: "toggle", label: "Potongan muka gelombang" },
    { id: "showMachCone", kind: "toggle", label: "Tampilkan kerucut Mach" },
  ],
  defaults: dopplerDefaults,
  animation: { speedRadPerSec: TAU / 3, defaultPlaying: false, label: "Putar emisi gelombang" },
  legend: [
    { label: "Pengamat depan", color: frontColor },
    { label: "Pengamat belakang", color: rearColor },
    { label: "Muka gelombang", color: "#2c8c80" },
    { label: "Kerucut Mach", color: shockColor },
  ],
  challenge: {
    question: "Sirene memancarkan bunyi 440 Hz dan bergerak dengan laju $0{,}5c$. Berapa frekuensi di depan dan belakang, dan pada bilangan Mach berapa kerucut terbentuk?",
    choices: [
      { id: "a", label: "880 Hz di depan, 293,3 Hz di belakang, dan kerucut saat $M > 1$" },
      { id: "b", label: "293,3 Hz di depan, 880 Hz di belakang, dan kerucut saat $M > 1$" },
      { id: "c", label: "880 Hz di depan, 293,3 Hz di belakang, dan kerucut saat $M < 1$" },
      { id: "d", label: "440 Hz di depan dan belakang, dan kerucut saat $M = 1$" },
    ],
    correctId: "a",
    explanation: "Di depan, muka gelombang merapat sehingga kita bagi 440 Hz dengan $1-0{,}5$ dan mendapat 880 Hz. Di belakang, kita bagi 440 Hz dengan $1+0{,}5$ dan mendapat sekitar 293,3 Hz. Saat $M=1$, muka gelombang bertumpuk di sumber. Saat $M>1$, sumber mendahului bunyinya dan muka gelombang menyinggung kerucut Mach.",
  },
  sample,
  buildBaselineSpec,
};
