import { add, cross, dot, mul, norm, sub, unit } from "../../../../../lib/assessment-ui-sdk/scene-3d-model";
import { scene3dSpecSchema, type Scene3dSpec } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import type { AngleArc, CampusLab, CampusLinked2d, CampusSceneData, CurvePrimitive, Vec2, Vec3 } from "../../contract";
import {
  COLLISION_TIME_SEC, DURATION_SEC, TRANSVERSE_AXIS, collisionDefaults, collisionSliders,
  collisionTime, solveCollision, type CollisionSolution,
} from "./model";

const steel = "#3185de";
const copper = "#cd6a2c";
const centerColor = "#23957c";
const impactColor = "#d29a28";
const sphereColors = [steel, copper];
const momentumScale = 0.22;
const number = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const angleNumber = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const degrees = (radians: number) => radians * 180 / Math.PI;

function trajectories(model: CollisionSolution, time: number): CurvePrimitive[] {
  const approach = model.bodiesAt(Math.min(time, COLLISION_TIME_SEC));
  const current = model.bodiesAt(time);
  return model.incoming.flatMap((body, i) => {
    const trails: CurvePrimitive[] = [];
    const color = sphereColors[i];
    if (norm(sub(approach[i].position, body.position)) > 1e-8) {
      trails.push({
        id: `incoming-${i}`, kind: "tube3d", points: [body.position, approach[i].position], radius: 0.022,
        material: { color, unlit: true, opacity: 0.58 },
      });
    }
    if (time > COLLISION_TIME_SEC && norm(model.outgoing[i].velocity) > 1e-8) {
      trails.push({
        id: `outgoing-${i}`, kind: "tube3d", points: [model.outgoing[i].position, current[i].position], radius: 0.030,
        material: { color, unlit: true },
      });
    }
    return trails;
  });
}

function scatteringArc(model: CollisionSolution, time: number): AngleArc[] {
  const { scatteringAngle, contactPoint, outgoing } = model;
  if (time < COLLISION_TIME_SEC || scatteringAngle === null || scatteringAngle < 1e-8) return [];

  const startDir = unit(outgoing[0].velocity);
  const normalCross = cross(startDir, unit(outgoing[1].velocity));
  const normal = norm(normalCross) > 1e-8 ? unit(normalCross) : unit(cross([1, 0, 0], TRANSVERSE_AXIS));
  return [{
    id: "scattering-angle", center: add(contactPoint, mul(normal, 0.38)), normal, startDir,
    angleRad: scatteringAngle, radius: 0.69, color: centerColor, label: `${angleNumber.format(degrees(scatteringAngle))}°`,
  }];
}

function diagramArrow(from: Vec2, to: Vec2, color: string, total = false) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const length = Math.hypot(dx, dy);
  if (length < 1e-8) return "";

  const head = Math.min(9, length / 2);
  const ux = dx / length;
  const uy = dy / length;
  const x = to[0] - ux * head;
  const y = to[1] - uy * head;
  const halfWidth = head * 0.44;
  const dash = total ? 'stroke-dasharray="4 4"' : "";
  return `<line x1="${from[0]}" y1="${from[1]}" x2="${x}" y2="${y}" stroke="${color}" stroke-width="${total ? 1.8 : 3}" stroke-linecap="round" ${dash}/>
    <polygon points="${to.join(",")} ${x - uy * halfWidth},${y + ux * halfWidth} ${x + uy * halfWidth},${y - ux * halfWidth}" fill="${color}"/>`;
}

function linkedDiagrams(model: CollisionSolution): CampusLinked2d {
  const toPlot = (p: Vec3): Vec2 => [109 + p[0] * 19, 57 - dot(p, TRANSVERSE_AXIS) * 19];
  const start = toPlot([0, 0, 0]);
  const elbow = toPlot(mul(model.outgoing[0].velocity, model.outgoing[0].mass));
  const end = toPlot(model.momentumFinal);
  const initialEnd = toPlot(model.momentumInitial);
  const bars = [
    { label: "Awal", value: model.energyInitial, color: steel },
    { label: "Akhir", value: model.energyFinal, color: centerColor },
    { label: "Hilang", value: model.energyLost, color: copper },
  ];
  const axisStart = 62;
  const axisWidth = 176;
  const energyBars = bars.map(({ label, value, color }, i) => {
    const y = 259 + i * 28;
    const width = axisWidth * value / model.energyInitial;
    return `<text x="${axisStart - 10}" y="${y + 4}" text-anchor="end">${label}</text>
      <rect x="${axisStart}" y="${y - 6}" width="${width}" height="12" rx="2" fill="${color}"/>
      <text x="${axisStart + width + 8}" y="${y + 4}" font-weight="600">${number.format(value)}</text>`;
  }).join("");
  const energyTicks = [0, 4, 8, 12, 16].map(value => {
    const x = axisStart + axisWidth * value / model.energyInitial;
    return `<path d="M${x} 245V330" stroke="currentColor" opacity=".18"/>
      <text x="${x}" y="351" text-anchor="middle">${value}</text>`;
  }).join("");
  const ariaLabel = `Penjumlahan momentum kedua bola setelah tumbukan menghasilkan ${number.format(norm(model.momentumFinal))} kilogram meter per sekon. Energi kinetik awal ${number.format(model.energyInitial)} joule, akhir ${number.format(model.energyFinal)} joule, dan hilang ${number.format(model.energyLost)} joule.`;

  return {
    title: "Momentum dan energi",
    ariaLabel,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 366" role="img" aria-label="${ariaLabel}">
      <g fill="currentColor" font-family="inherit" font-size="12">
        <text x="12" y="22" font-size="14" font-weight="600">Momentum setelah tumbukan</text>
        <path d="M24 57H276 M109 39V176" fill="none" stroke="currentColor" opacity=".18"/>
        <text x="276" y="47" text-anchor="end">pₓ</text>
        <text x="98" y="47" text-anchor="end">p⊥</text>
        ${diagramArrow(start, elbow, steel)}
        ${diagramArrow(elbow, end, copper)}
        ${diagramArrow(start, initialEnd, "currentColor", true)}
        <circle cx="${start[0]}" cy="${start[1]}" r="2.8"/>
        <path d="M15 196h14" stroke="${steel}" stroke-width="3"/><text x="35" y="200">p₁ akhir</text>
        <path d="M94 196h14" stroke="${copper}" stroke-width="3"/><text x="114" y="200">p₂ akhir</text>
        <path d="M174 196h15" stroke="currentColor" stroke-width="2" stroke-dasharray="4 3"/><text x="195" y="200">P total</text>
        <path d="M12 215H288" stroke="currentColor" opacity=".17"/>
        <text x="12" y="236" font-size="14" font-weight="600">Energi kinetik (J)</text>
        ${energyTicks}${energyBars}
      </g>
    </svg>`,
    caption: "Bidang tumbukan memuat sumbu $x$ dan arah simpangan awal $b$. Panah putus-putus menunjukkan momentum total sebelum tumbukan.",
  };
}

function sample(state: Record<string, number>, phaseRad: number): CampusSceneData {
  const time = collisionTime(state, phaseRad);
  const model = solveCollision(state);
  const bodies = model.bodiesAt(time);
  const center = model.centerOfMassAt(time);
  const momentumVectors = bodies.map(({ position, velocity, mass }, i) => ({
    origin: position, dir: unit(velocity), length: norm(velocity) * mass * momentumScale, color: sphereColors[i],
  }));
  const angle = model.scatteringAngle;
  const normalTip = add(model.contactPoint, mul(model.normal, 0.74));
  const trails = trajectories(model, time);
  const angleArcs = scatteringArc(model, time);
  const angleRays: CurvePrimitive[] = angleArcs.flatMap(arc => model.outgoing.map(({ velocity }, i) => ({
    id: `angle-ray-${i + 1}`, points: [arc.center, add(arc.center, mul(unit(velocity), arc.radius))],
    radius: 0.009, material: { color: centerColor, unlit: true, opacity: 0.65 },
  })));
  return {
    bounds: { min: [-4.5, -3, -2], max: [7.2, 3.5, 2.2] },
    solids: [
      ...bodies.map(({ position, radius }, i) => ({
        id: `sphere-${i + 1}`, kind: "sphere" as const, center: position, radius, castShadow: true,
        material: { color: sphereColors[i], metalness: i === 0 ? 0.84 : 0.91, roughness: i === 0 ? 0.27 : 0.18 },
      })),
      ...model.outgoing.map(({ position, radius }, i) => ({
        id: `contact-ghost-${i + 1}`, kind: "sphere" as const, center: position, radius,
        material: { color: sphereColors[i], emissive: sphereColors[i], emissiveIntensity: 0.45, roughness: 0.34, opacity: 0.25 },
      })),
      {
        id: "contact-ring", kind: "torus", center: model.contactPoint, normal: model.normal, radius: 0.16, tube: 0.017,
        material: { color: impactColor, emissive: "#ffbd45", emissiveIntensity: 0.9, roughness: 0.3 },
      },
      {
        id: "contact-halo", kind: "torus", center: model.contactPoint, normal: model.normal, radius: 0.205, tube: 0.009,
        material: { color: impactColor, unlit: true, opacity: 0.5 },
      },
      { id: "center-of-mass", kind: "sphere", center, radius: 0.077, material: { color: centerColor, unlit: true } },
    ],
    curves: [
      ...trails,
      ...angleRays,
      {
        id: "center-of-mass-path", kind: "tube3d", points: [model.centerOfMassAt(0), model.centerOfMassAt(DURATION_SEC)],
        radius: 0.019, dashed: true, material: { color: centerColor, unlit: true },
      },
    ],
    surfaces: [],
    vectorFields: [
      { id: "momentum", vectors: momentumVectors, shaftRadius: 0.034, headRadius: 0.073, headLengthRatio: 0.21 },
      {
        id: "contact-normal", vectors: [{ origin: model.contactPoint, dir: model.normal, length: 0.74, color: impactColor }],
        shaftRadius: 0.018, headRadius: 0.046,
      },
    ],
    coordFrames: [{ id: "lab-axes", origin: [-3.65, -1.16, 0], xAxis: [1, 0, 0], yAxis: [0, 1, 0], zAxis: [0, 0, 1], size: 0.63, labels: ["x", "y", "z"] }],
    angleArcs,
    labels: [
      { id: "steel-label", position: add(bodies[0].position, [0, 0.40, 0]), tex: "m_1", tone: "primary" },
      { id: "copper-label", position: add(bodies[1].position, [0, 0.40, 0]), tex: "m_2", tone: "warning" },
      { id: "normal-label", position: add(normalTip, [0, 0.17, 0]), tex: "\\hat{\\mathbf n}", tone: "warning" },
      { id: "center-label", position: add(center, [-0.52, -0.34, 0.13]), tex: "\\mathbf r_{\\mathrm{pm}}", tone: "success" },
      ...momentumVectors.flatMap(({ origin, dir, length }, i) => length > 0.4 ? [{
        id: `momentum-label-${i + 1}`, position: add(add(origin, mul(dir, length + 0.13)), [0, 0.08, 0]),
        tex: `\\mathbf p_${i + 1}`, tone: i === 0 ? "primary" as const : "warning" as const,
      }] : []),
    ],
    readouts: [
      { label: "Waktu", tex: "t", value: number.format(time), unit: "s" },
      { label: "Jarak simpang", tex: "b", value: number.format(model.impactParameter), unit: "m" },
      { label: "Impuls normal", tex: "J", value: number.format(model.impulse), unit: "N·s" },
      { label: "Momentum awal", tex: "|\\mathbf P_i|", value: number.format(norm(model.momentumInitial)), unit: "kg·m/s" },
      { label: "Momentum akhir", tex: "|\\mathbf P_f|", value: number.format(norm(model.momentumFinal)), unit: "kg·m/s" },
      { label: "Selisih vektor momentum", tex: "|\\mathbf P_f - \\mathbf P_i|", value: number.format(norm(sub(model.momentumFinal, model.momentumInitial))), unit: "kg·m/s", emphasis: true },
      { label: "Sudut hamburan", tex: "\\theta", value: angle === null ? "Tak terdefinisi" : `${angleNumber.format(degrees(angle))}°`, emphasis: true },
    ],
    linked2d: linkedDiagrams(model),
  };
}

function buildBaselineSpec(state: Record<string, number>, phaseRad: number): Scene3dSpec {
  const time = collisionTime(state, phaseRad);
  const model = solveCollision(state);
  const trails = trajectories(model, time);
  const remaining = DURATION_SEC - time;
  // The compare viewer draws at the start of the primitive's clock. Seed it with the scrubbed frame.
  return scene3dSpecSchema.parse({
    summary: "Bandingkan arah momentum kedua bola dan lintasan pusat massa. Tumbukan terjadi pada 1,00 s.",
    defaultView: "3d",
    view2d: { plane: "xz", title: "Tumbukan pada bidang XZ", caption: "Proyeksi ini menampilkan simpangan z. Orbitkan tampilan 3D untuk melihat simpangan y." },
    ...(remaining >= 1e-6 ? { animation: { min: 0, max: remaining, durationSec: Math.max(0.25, remaining) } } : {}),
    collision: { restitution: model.restitution, bodies: model.bodiesAt(time), vectors: "momentum", trails: false },
    segments: [
      ...trails.map(({ id, points }) => ({ from: points[0], to: points[1], color: id.endsWith("-0") ? "primary" : "warning" })),
      { from: model.centerOfMassAt(0), to: model.centerOfMassAt(DURATION_SEC), color: "success" },
    ],
    points: [{ position: model.centerOfMassAt(time), label: "Pusat massa", color: "success" }],
    showAxes: true,
  });
}

export const physCollisionLab: CampusLab = {
  id: "phys-collision",
  courseCode: "FI1101",
  courseName: "Fisika Dasar I",
  discipline: "Fisika",
  sourceRef: "FI1101 · Impuls dan momentum",
  title: "Tumbukan 3D dan konservasi momentum",
  subtitle: "Dua bola beradu pada 1,00 s. Amati arah hamburan, lintasan pusat massa, dan perubahan energi kinetik.",
  prompt: "Atur massa kedua bola ke 2 kg dan pertahankan $b/(R_1+R_2)=0{,}50$. Geser waktu melewati 1,00 s. Bandingkan sudut hamburan dan energi kinetik saat Koefisien restitusi diubah dari 1,00 ke 0,50.",
  modelNotes: String.raw`Bola baja bermassa 2 kg bergerak dengan kelajuan 4 m/s menuju bola tembaga yang semula diam. Jari-jari masing-masing 0,28 m. Simpangan $b$ membentuk sudut $30^\circ$ dari sumbu $y$ menuju $z$. Tanpa gaya luar dan gesekan, impuls hanya bekerja sepanjang garis penghubung pusat bola. Besarnya $J=(1+e)\mu v_n$, dengan $\mu=m_1m_2/(m_1+m_2)$ dan $v_n$ laju saling mendekat sepanjang normal. Energi kinetik yang hilang adalah $\tfrac12\mu(1-e^2)v_n^2$. Pada $e=0$, komponen normal kecepatan relatif sesudah tumbukan nol. Bola masih bisa saling bergeser pada arah tangensial.`,
  camera: { position: [1.7, 5.2, 10.8], target: [1.3, 0.1, 0], fov: 45 },
  controls: [
    { id: "restitution", kind: "slider", label: "Koefisien restitusi", ...collisionSliders.restitution, format: value => number.format(value) },
    { id: "mass2", kind: "slider", label: "Massa bola 2", ...collisionSliders.mass2, unit: "kg" },
    { id: "impactFrac", kind: "slider", label: "Rasio simpangan b/(R₁ + R₂)", ...collisionSliders.impactFrac, format: value => number.format(value) },
    { id: "timeSec", kind: "slider", label: "Waktu", ...collisionSliders.timeSec, unit: "s", resetsPhase: true, format: value => number.format(value) },
  ],
  defaults: collisionDefaults,
  animation: { defaultPlaying: false, speedRadPerSec: 2 * Math.PI / DURATION_SEC, label: "Putar tumbukan" },
  legend: [
    { label: "Bola baja", color: steel },
    { label: "Bola tembaga", color: copper },
    { label: "Pusat massa", color: centerColor },
    { label: "Kontak dan arah normal", color: impactColor },
  ],
  challenge: {
    question: "Apa yang terjadi pada momentum total dan arah gerak kedua bola setelah tumbukan?",
    choices: [
      { id: "a", label: String.raw`Momentum total kekal pada keduanya. Kedua bola bergerak saling tegak lurus saat $e=1$ dan membentuk sudut kurang dari $90^\circ$ saat $e=0{,}5$.` },
      { id: "b", label: String.raw`Momentum total berkurang saat $e=0{,}5$, tetapi sudut hamburan tetap $90^\circ$.` },
      { id: "c", label: "Energi kinetik kekal pada keduanya, tetapi momentum total berubah saat $e=0{,}5$." },
    ],
    correctId: "a",
    explanation: String.raw`Impuls pada kedua bola sama besar dan berlawanan arah. Momentum total tetap 8 kg·m/s sepanjang $+x$ pada kedua kasus. Untuk massa sama dengan bola kedua semula diam, kekekalan energi kinetik pada $e=1$ membuat $\mathbf v_{1f}\cdot\mathbf v_{2f}=0$. Pada $e=0{,}5$, energi kinetik berkurang 4,50 J dan sudut hamburan menjadi sekitar $66{,}6^\circ$.`,
  },
  sample,
  buildBaselineSpec,
};
