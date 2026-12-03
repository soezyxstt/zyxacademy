import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import type { CampusLab, CampusLinked2d, CampusSceneData, CurvePrimitive, SolidPrimitive, SurfacePrimitive, Vec2, Vec3 } from "../../contract";
import {
  domainEnd, outerProfile, revolutionDefaults, revolutionMethods, revolutionSliders, solveRevolution,
  type RevolutionSolution,
} from "./model";

const outerColor = "#079482";
const innerColor = "#507ccb";
const activeColor = "#e78b38";
const exactColor = "#37a699";
const partitionMaterials = [
  { color: "#5597ac", metalness: 0.35, roughness: 0.31, opacity: 0.46 },
  { color: "#84bec6", metalness: 0.27, roughness: 0.37, opacity: 0.54 },
];
const activeMaterial = {
  color: activeColor, metalness: 0.46, roughness: 0.26, opacity: 0.88,
  emissive: "#d46424", emissiveIntensity: 0.22,
};
const volumeUnit = "satuan³";
const fullTurn = 2 * Math.PI;
const format = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const outerTex = "R(x)=\\sqrt{x}";

function meridianPoint(shell: boolean, x: number, y: number, angle: number): Vec3 {
  // The angular convention matches cylinder geometry after aligning its local +Y.
  return shell
    ? [x * Math.sin(angle), y, x * Math.cos(angle)]
    : [x, -y * Math.sin(angle), y * Math.cos(angle)];
}

function sweepSurface(
  id: string,
  profile: (t: number) => Vec2,
  angular: { thetaStart: number; thetaLength: number },
  shell: boolean,
  uCount: number,
): SurfacePrimitive {
  const vCount = 65;
  const positions = new Float32Array(uCount * vCount * 3);
  const scalars = new Float32Array(uCount * vCount);
  const points = Array.from({ length: uCount }, (_, u) => profile(u / (uCount - 1)));
  for (let v = 0; v < vCount; v++) {
    const angle = angular.thetaStart + angular.thetaLength * v / (vCount - 1);
    for (const [u, [x, y]] of points.entries()) {
      const i = v * uCount + u;
      positions.set(meridianPoint(shell, x, y, angle), i * 3);
      scalars[i] = shell ? x : y;
    }
  }
  return {
    id, uCount, vCount, positions, scalars, colormap: "viridis",
    scalarRange: [0, shell ? domainEnd : outerProfile(domainEnd)],
    opacity: 0.26, doubleSided: true,
    material: { color: exactColor, metalness: 0.2, roughness: 0.37 },
  };
}

function linkedProfile(solution: RevolutionSolution): CampusLinked2d {
  const { slice, inner, exactVolume, riemannVolume, partitions, activeSlice, method } = solution;
  const plotLeft = 34;
  const plotRight = 297;
  const plotBottom = 123;
  const px = (x: number) => plotLeft + (plotRight - plotLeft) * x / domainEnd;
  const py = (y: number) => plotBottom - 46 * y;
  const samples = Array.from({ length: 49 }, (_, i) => domainEnd * (i / 48) ** 2);
  const plotPoint = (x: number, y: number) => `${px(x).toFixed(2)},${py(y).toFixed(2)}`;
  const outer = samples.map(x => plotPoint(x, outerProfile(x)));
  const lower = samples.map(x => plotPoint(x, inner(x)));
  const region = [...outer, ...lower.slice().reverse()].join(" ");
  const barMax = Math.max(exactVolume, riemannVolume);
  const exact = format.format(exactVolume);
  const estimate = format.format(riemannVolume);
  const lowerLabel = method.method === "disk" ? "r(x) = 0" : "r(x) = x/2";
  const axis = method.axis;

  return {
    title: "Daerah pembentuk dan konvergensi",
    ariaLabel: `Daerah pembentuk pada bidang x dan y, dengan sumbu putar ${axis}. Partisi ${activeSlice} dari ${partitions} disorot. Volume Riemann ${estimate} dan volume eksak ${exact} satuan kubik.`,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 204" aria-hidden="true" focusable="false">
  <g font-family="inherit" font-size="12" fill="currentColor">
    <path d="M${plotLeft} ${py(2)}H${plotRight} M${plotLeft} ${py(1)}H${plotRight}" stroke="currentColor" stroke-opacity="0.16" />
    <polygon points="${region}" fill="${outerColor}" fill-opacity="0.16" />
    <rect x="${px(slice.from)}" y="${py(slice.outer)}" width="${px(slice.to) - px(slice.from)}" height="${py(slice.inner) - py(slice.outer)}"
      fill="${activeColor}" fill-opacity="0.48" stroke="${activeColor}" stroke-width="1.5" />
    <path d="M${plotLeft} 20V${plotBottom}H307" fill="none" stroke="currentColor" stroke-opacity="0.58" />
    <path d="${axis === "x" ? `M${plotLeft} ${plotBottom}H307` : `M${plotLeft} 20V${plotBottom}`}" fill="none" stroke="currentColor" stroke-width="1.4" />
    <polyline points="${outer.join(" ")}" fill="none" stroke="${outerColor}" stroke-width="2.2" />
    <polyline points="${lower.join(" ")}" fill="none" stroke="${innerColor}" stroke-width="2" />
    <circle cx="${px(slice.sample)}" cy="${py(slice.outer)}" r="3" fill="${activeColor}" />
    <text x="23" y="17">y</text><text x="306" y="139">x</text>
    ${[0, 1, 2, 3, 4].map(x => `<text x="${px(x)}" y="140" text-anchor="middle">${x}</text>`).join("")}
    ${[1, 2].map(y => `<text x="24" y="${py(y) + 4}" text-anchor="end">${y}</text>`).join("")}
    <text x="100" y="32">R(x) = √x</text>
    <text x="209" y="${method.method === "disk" ? 114 : 106}">${lowerLabel}</text>
    <path d="M${plotLeft} 151H${plotRight}" stroke="currentColor" stroke-opacity="0.16" />
    <text x="${plotLeft}" y="171">Riemann (${partitions})</text>
    <text x="${plotLeft}" y="192">Eksak</text>
    <rect x="130" y="163" width="99" height="8" rx="2" fill="currentColor" fill-opacity="0.10" />
    <rect x="130" y="184" width="99" height="8" rx="2" fill="currentColor" fill-opacity="0.10" />
    <rect x="130" y="163" width="${(99 * riemannVolume / barMax).toFixed(3)}" height="8" rx="2" fill="${activeColor}" />
    <rect x="130" y="184" width="${(99 * exactVolume / barMax).toFixed(3)}" height="8" rx="2" fill="${exactColor}" />
    <text x="${plotRight}" y="171" text-anchor="end">${estimate}</text>
    <text x="${plotRight}" y="192" text-anchor="end">${exact}</text>
  </g>
</svg>`,
  };
}

function sample(state: Record<string, number>): CampusSceneData {
  const solution = solveRevolution(state);
  const { method, inner, activeSlice, cutawayDeg, slice, dx, exactVolume, riemannVolume, absoluteError } = solution;
  const shell = method.method === "shell";
  const disk = method.method === "disk";
  const thetaLength = fullTurn * cutawayDeg / 360;
  const thetaStart = shell ? Math.PI / 2 : -Math.PI / 2 - thetaLength;
  const angular = { thetaStart, thetaLength };
  const solids = solution.slices.map((part, i): SolidPrimitive => {
    const active = i + 1 === activeSlice;
    return {
      id: `partition-${i + 1}`,
      kind: "cylinder",
      from: shell ? [0, part.inner, 0] : [part.from, 0, 0],
      to: shell ? [0, part.outer, 0] : [part.to, 0, 0],
      radiusTop: shell ? part.to : part.outer,
      innerRadius: shell ? part.from : part.inner,
      ...angular, radialSegments: 64,
      material: active ? activeMaterial : partitionMaterials[i % partitionMaterials.length],
    };
  });
  const sectionProfile = (profile: (x: number) => number) => (t: number): Vec2 => {
    const x = domainEnd * t ** 2;
    return [x, profile(x)];
  };
  const surfaces = [
    sweepSurface("outer-exact", sectionProfile(outerProfile), angular, shell, 49),
    disk
      ? sweepSurface("disk-end-exact", t => [domainEnd, outerProfile(domainEnd) * t], angular, false, 17)
      : sweepSurface("inner-exact", sectionProfile(inner), angular, shell, 49),
  ];
  const profileCurve = (id: string, profile: (x: number) => number, color: string): CurvePrimitive => {
    const point = sectionProfile(profile);
    return {
      id, kind: "tube3d", material: { color, unlit: true }, radius: 0.023,
      points: Array.from({ length: 49 }, (_, i): Vec3 => [...point(i / 48), 0]),
    };
  };
  const rimX = shell ? slice.to + 0.014 : slice.to - 0.012;
  const rimY = slice.outer + 0.014;
  const rim: CurvePrimitive = {
    id: "active-rim", kind: "tube3d", radius: 0.022,
    material: { color: "#ffb968", emissive: activeColor, emissiveIntensity: 0.36, metalness: 0.35, roughness: 0.28 },
    points: Array.from({ length: 65 }, (_, i) => meridianPoint(shell, rimX, rimY, thetaStart + thetaLength * i / 64)),
  };
  const bracketY = shell ? -0.22 : -2.17;
  const bracket: CurvePrimitive = {
    id: "active-width", kind: "curve3d", radius: 0.012, material: { color: activeColor, unlit: true },
    points: [
      [slice.from, bracketY + 0.07, 0], [slice.from, bracketY, 0],
      [slice.to, bracketY, 0], [slice.to, bracketY + 0.07, 0],
    ],
  };

  return {
    bounds: shell ? { min: [-4.05, -0.45, -4.05], max: [4.25, 2.5, 4.05] } : { min: [-0.22, -2.55, -2.05], max: [4.25, 2.5, 2.05] },
    solids,
    curves: [profileCurve("outer-profile", outerProfile, outerColor), profileCurve("inner-profile", inner, innerColor), rim, bracket],
    surfaces,
    vectorFields: [],
    coordFrames: [{ id: "axes", origin: [0, 0, 0], xAxis: [1, 0, 0], yAxis: [0, 1, 0], zAxis: [0, 0, 1], size: 0.66, labels: ["x", "y", "z"] }],
    angleArcs: [],
    labels: [
      { id: "outer-label", position: [0.84, outerProfile(0.84) + 0.24, 0], tex: outerTex, tone: "success" },
      { id: "inner-label", position: [3.16, inner(3.16) - 0.22, 0], tex: disk ? "r(x)=0" : "r(x)=x/2", tone: "primary" },
      { id: "slice-width", position: [(slice.from + slice.to) / 2, bracketY - 0.14, 0], tex: "\\Delta x", tone: "secondary" },
      { id: "active-volume", position: [slice.sample, slice.outer + 0.35, 0], tex: `\\Delta V_{${activeSlice}}`, tone: "secondary" },
    ],
    readouts: [
      { label: "Volume eksak", tex: `V=${method.exactTex}`, value: format.format(exactVolume), unit: volumeUnit, emphasis: true },
      { label: "Volume Riemann", tex: "V_N", value: format.format(riemannVolume), unit: volumeUnit, emphasis: true },
      { label: "Galat absolut", tex: "|V_N - V|", value: format.format(absoluteError), unit: volumeUnit },
      { label: "Volume partisi aktif", tex: `\\Delta V_{${activeSlice}}`, value: format.format(slice.volume), unit: volumeUnit, emphasis: true },
      { label: "Jari-jari luar", tex: "R_k", value: format.format(shell ? slice.to : slice.outer), unit: "satuan" },
      { label: "Jari-jari dalam", tex: "r_k", value: format.format(shell ? slice.from : slice.inner), unit: "satuan" },
      { label: "Lebar partisi", tex: "\\Delta x", value: format.format(dx), unit: "satuan" },
      ...(shell ? [{ label: "Tinggi kulit tabung", tex: "h_k", value: format.format(slice.outer - slice.inner), unit: "satuan" }] : []),
    ],
    linked2d: linkedProfile(solution),
    colorbar: { label: "Jari-jari permukaan eksak", unit: "satuan", colormap: "viridis", min: 0, max: shell ? domainEnd : outerProfile(domainEnd) },
  };
}

function buildBaselineSpec(state: Record<string, number>) {
  const { method, partitions, activeSlice } = solveRevolution(state);
  return scene3dSpecSchema.parse({
    revolution: {
      fn: "sqrt(x)",
      ...(method.method === "disk"
        ? { diskTeaching: { sampleRule: method.sampleRule, activeSlice } }
        : { innerFn: "x/2" }),
      range: [0, domainEnd],
      axis: method.axis,
      method: method.method,
      slices: partitions,
      sampleRule: method.sampleRule,
      color: "primary",
    },
    readouts: [{ label: "Volume eksak", expression: `${method.exactFactor} * pi`, unit: volumeUnit, digits: 4 }],
    view2d: { plane: "profile", title: "Daerah pembentuk", showSliceControl: true },
    summary: `${method.label}. Bandingkan volume hasil penjumlahan partisi dengan nilai integral eksak.`,
  });
}

export const mathRevolutionLab: CampusLab = {
  id: "math-revolution",
  courseCode: "MA1201",
  courseName: "Kalkulus II",
  discipline: "Matematika",
  sourceRef: "ITB MA1201 Kalkulus II",
  title: "Volume Benda Putar dan Partisi Integral 3D",
  subtitle: "Cakram, cincin, dan kulit tabung",
  prompt: "Pada $0\\le x\\le 4$, putar daerah di antara $y=\\sqrt{x}$ dan $y=x/2$ terhadap sumbu $x$, lalu terhadap sumbu $y$. Pada metode cakram, ganti batas bawah dengan $y=0$. Ubah jumlah partisi dan bandingkan volume Riemann dengan volume eksak.",
  modelNotes: "Metode cakram mengambil titik ujung kanan. Metode cincin dan kulit tabung mengambil titik tengah. Sudut potongan hanya mengubah tampilan. Volume dihitung untuk satu putaran penuh.",
  camera: { position: [6.25, 4.6, 11.5], target: [0.55, 0.2, 0], fov: 36 },
  controls: [
    { id: "method", kind: "select", label: "Metode", options: revolutionMethods.map(({ value, label }) => ({ value, label })) },
    { id: "partitions", kind: "slider", label: "Jumlah partisi", ...revolutionSliders.partitions },
    { id: "activeSlice", kind: "slider", label: "Partisi aktif", ...revolutionSliders.activeSlice },
    { id: "cutawayDeg", kind: "slider", label: "Sudut permukaan yang terlihat", ...revolutionSliders.cutawayDeg, unit: "°" },
  ],
  defaults: revolutionDefaults,
  legend: [
    { label: "Kurva atas", color: outerColor },
    { label: "Kurva bawah", color: innerColor },
    { label: "Partisi Riemann", color: partitionMaterials[0].color },
    { label: "Partisi aktif", color: activeColor },
  ],
  challenge: {
    question: "Berapa volume daerah di antara $y=\\sqrt{x}$ dan $y=x/2$ pada $[0,4]$ setelah diputar terhadap sumbu $x$?",
    choices: [
      { id: "disk", label: "$8\\pi$ satuan³" },
      { id: "washer", label: "$\\frac{8\\pi}{3}$ satuan³" },
      { id: "shell", label: "$\\frac{64\\pi}{15}$ satuan³" },
      { id: "inner", label: "$\\frac{16\\pi}{3}$ satuan³" },
    ],
    correctId: "washer",
    explanation: "Luas penampang cincin adalah $\\pi[(\\sqrt{x})^2-(x/2)^2]=\\pi(x-x^2/4)$. Jadi, $V=\\pi[x^2/2-x^3/12]_0^4=8\\pi/3$ satuan³.",
  },
  sample,
  buildBaselineSpec,
};
