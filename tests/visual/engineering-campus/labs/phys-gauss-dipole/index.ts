import type { Scene3dSpec } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import type {
  CampusLab, CampusLinked2d, CampusSceneData, CurvePrimitive, FieldVector, ScalarRange, SurfacePrimitive, Vec3,
} from "../../contract";
import {
  add, CENTER_RANGE, CHARGE_RADIUS, defaults, dot, electricField, electricPotential, FIELD_LINE_LIMIT,
  pointCharges, RADIUS_RANGE, scale, solveGauss, surfacePoint, traceFieldLine, type GaussSolution,
} from "./model";

const controls: CampusLab["controls"] = [
  { id: "q2Sign", kind: "select", label: "Pasangan muatan", options: [
    { value: -1, label: "Dipol (+q dan −q)" },
    { value: 1, label: "Muatan sejenis (+q dan +q)" },
  ] },
  { id: "gaussX", kind: "slider", label: "Pusat bola", ...CENTER_RANGE, unit: "m" },
  { id: "gaussR", kind: "slider", label: "Jari-jari bola", ...RADIUS_RANGE, unit: "m" },
  { id: "showFieldLines", kind: "toggle", label: "Garis medan listrik" },
];

const outwardColor = "#d34a43";
const inwardColor = "#326dd1";
const gaussianColor = "#62b3c8";
const fieldColor = "#228879";
const positiveMaterial = { color: "#de443e", metalness: 0.55, roughness: 0.25, emissive: "#ec241e", emissiveIntensity: 0.42 };
const negativeMaterial = { color: "#417de9", metalness: 0.48, roughness: 0.24, emissive: "#2761e8", emissiveIntensity: 0.30 };
const sphereMaterial = { color: "#b3dce8", transmission: 0.68, opacity: 0.34, roughness: 0.21 };
const fluxUnit = "N·m²/C";
const potentialRange: ScalarRange = [-40, 40];
const potentialY = -0.85;
const bounds: CampusSceneData["bounds"] = {
  min: [-3.05, -FIELD_LINE_LIMIT, -FIELD_LINE_LIMIT], max: [3.05, FIELD_LINE_LIMIT, FIELD_LINE_LIMIT],
};

const signedNumber = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero",
});
const signed = (value: number) => signedNumber.format(value).replace("-", "−");

function fieldCurves(charges: GaussSolution["charges"]): CurvePrimitive[] {
  const dipole = charges[1].q < 0;
  const seedAngles = dipole ? [30, 68, 101] : [40, 90, 135];
  const azimuthCount = dipole ? 6 : 4;
  return charges.filter(({ q }) => q > 0).flatMap((source, sourceIndex) =>
    seedAngles.flatMap((degrees, ring) => Array.from({ length: azimuthCount }, (_, i) => {
      const theta = (source.x < 0 ? degrees : 180 - degrees) * Math.PI / 180;
      const azimuth = 2 * Math.PI * i / azimuthCount + 0.23 + 0.22 * ring + 0.25 * sourceIndex;
      return {
        kind: "tube3d", id: `field-${sourceIndex}-${ring}-${i}`,
        points: traceFieldLine(charges, source, theta, azimuth),
        radius: 0.007, arrowEnd: true,
        material: { color: fieldColor, metalness: 0.12, roughness: 0.34, emissive: fieldColor, emissiveIntensity: 0.2 },
      };
    })),
  );
}

function potentialSlice(charges: GaussSolution["charges"]): SurfacePrimitive {
  const uCount = 57;
  const vCount = 37;
  const positions = new Float32Array(3 * uCount * vCount);
  const scalars = new Float32Array(uCount * vCount);
  for (let v = 0; v < vCount; v++) {
    const z = -1.65 + 3.3 * v / (vCount - 1);
    for (let u = 0; u < uCount; u++) {
      const point: Vec3 = [-2.8 + 5.6 * u / (uCount - 1), potentialY, z];
      const index = v * uCount + u;
      positions.set(point, index * 3);
      const potential = electricPotential(point, charges);
      scalars[index] = Math.max(potentialRange[0], Math.min(potentialRange[1], potential));
    }
  }
  return {
    id: "potential-slice", uCount, vCount, positions, scalars, colormap: "coolwarm", scalarRange: potentialRange,
    doubleSided: true, unlitScalar: true, opacity: 0.77,
  };
}

const fieldViews = [-1, 1].map((sign) => {
  const charges = pointCharges(sign);
  return { curves: fieldCurves(charges), surface: potentialSlice(charges) };
});

const sphereNormals = Array.from({ length: 64 }, (_, i): Vec3 => {
  const x = 1 - 2 * (i + 0.5) / 64;
  const radial = Math.sqrt(1 - x * x);
  const azimuth = i * Math.PI * (3 - Math.sqrt(5));
  return [x, radial * Math.cos(azimuth), radial * Math.sin(azimuth)];
});

const sectionNormals = Array.from({ length: 16 }, (_, i): Vec3 => {
  const angle = i * Math.PI / 8;
  return [Math.cos(angle), 0, Math.sin(angle)];
});

function boundaryVectors({ sphere, charges }: GaussSolution, normals: Vec3[], radialOnly: boolean): FieldVector[] {
  return normals.flatMap((normal) => {
    const point = surfacePoint(sphere, normal);
    if (charges.some(({ x }) => Math.hypot(point[0] - x, point[1], point[2]) < 1e-10)) return [];
    const field = electricField(point, charges);
    if (!field) return [];
    const component = dot(field, normal);
    if (Math.abs(component) < 1e-8) return [];
    const magnitude = radialOnly ? Math.abs(component) : Math.hypot(...field);
    const dir = radialOnly ? scale(normal, Math.sign(component)) : scale(field, 1 / magnitude);
    const length = Math.min(0.27, sphere.radius * 0.48) * magnitude / (22 + magnitude);
    return [{
      origin: add(point, scale(dir, -length * 0.5)), dir, length, scalar: component,
      color: component > 0 ? outwardColor : inwardColor,
    }];
  });
}

function vectorTip({ origin, dir, length }: FieldVector): Vec3 {
  return add(origin, scale(dir, length));
}

const sectionScale = 50;
const sectionPoint = ([x, , z]: Vec3) => [168 + sectionScale * x, 101 - sectionScale * z];

function sectionArrow(vector: FieldVector) {
  const [x1, y1] = sectionPoint(vector.origin);
  const [x2, y2] = sectionPoint(vectorTip(vector));
  const [dx, , dz] = vector.dir;
  const head = Math.min(4, sectionScale * vector.length * 0.44);
  const left = [x2 - head * dx + 0.64 * head * dz, y2 + head * dz + 0.64 * head * dx];
  const right = [x2 - head * dx - 0.64 * head * dz, y2 + head * dz - 0.64 * head * dx];
  const coords = (point: number[]) => point.map((value) => value.toFixed(2)).join(" ");
  const tip = coords([x2, y2]);
  return `<path d="M${coords([x1, y1])}L${tip} M${coords(left)}L${tip}L${coords(right)}" stroke="${vector.color}"/>`;
}

function fluxBalance({ flux }: GaussSolution) {
  if (!flux) return `<text x="16" y="225">Fluks tak terdefinisi saat muatan menyentuh bola.</text>`;
  const scaleBar = 58 / Math.max(flux.outward, -flux.inward, 1e-10);
  return `
    <text x="320" y="207" text-anchor="end" opacity=".78">${fluxUnit}</text>
    <path d="M177 214V252" stroke="currentColor" stroke-opacity=".32"/>
    <path d="M177 224h${(flux.outward * scaleBar).toFixed(2)}" stroke="${outwardColor}" stroke-width="6"/>
    <path d="M177 245h${(flux.inward * scaleBar).toFixed(2)}" stroke="${inwardColor}" stroke-width="6"/>
    <text x="16" y="228">Φ keluar</text><text x="320" y="228" text-anchor="end">${signed(flux.outward)}</text>
    <text x="16" y="249">Φ masuk</text><text x="320" y="249" text-anchor="end">${signed(flux.inward)}</text>
    <text x="16" y="274" font-weight="700">Φ total = Q dalam / ε₀</text>
    <text x="320" y="274" text-anchor="end" font-weight="700">${signed(flux.exact)}</text>`;
}

function linkedSection(solution: GaussSolution): CampusLinked2d {
  const { sphere, charges, flux } = solution;
  const ariaLabel = flux
    ? `Penampang XZ. Fluks keluar ${signed(flux.outward)}, masuk ${signed(flux.inward)}, total ${signed(flux.exact)} ${fluxUnit}.`
    : "Penampang XZ. Muatan menyentuh bola, sehingga fluks tak terdefinisi.";
  const [cx, cy] = sectionPoint([sphere.x, 0, 0]);
  const chargeMarkers = charges.map(({ x, q }) => {
    const [px, py] = sectionPoint([x, 0, 0]);
    return `<circle cx="${px}" cy="${py}" r="5" fill="${q > 0 ? outwardColor : inwardColor}"/>
      <text x="${px}" y="${py - 15}" text-anchor="middle" font-weight="700">${q > 0 ? "+q" : "−q"}</text>`;
  }).join("");
  return {
    title: "Penampang XZ dan fluks",
    ariaLabel,
    caption: "Panah merah keluar dari bola dan panah biru masuk. Neraca fluks menjumlahkan kontribusi dari seluruh permukaan 3D.",
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 336 ${flux ? 289 : 241}" role="img" aria-label="${ariaLabel}">
      <title>${ariaLabel}</title>
      <g fill="currentColor" font-family="inherit" font-size="12">
        <path d="M12 101H324 M168 19V181" stroke="currentColor" stroke-opacity=".28"/>
        <text x="318" y="91">x</text><text x="178" y="23">z</text>
        <circle cx="${cx.toFixed(2)}" cy="${cy}" r="${(sectionScale * sphere.radius).toFixed(2)}"
          fill="${gaussianColor}" fill-opacity=".11" stroke="${gaussianColor}" stroke-width="1.8"/>
        <g fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
          ${boundaryVectors(solution, sectionNormals, false).map(sectionArrow).join("")}
        </g>
        ${chargeMarkers}
        <path d="M16 188H320" stroke="currentColor" stroke-opacity=".24"/>
        ${fluxBalance(solution)}
      </g>
    </svg>`,
  };
}

function sample(state: Record<string, number>): CampusSceneData {
  const solution = solveGauss(state);
  const { charges, sphere, enclosedCharge, flux, showFieldLines } = solution;
  const fieldView = fieldViews[charges[1].q > 0 ? 1 : 0];
  const singular = "Muatan menyentuh bola";
  return {
    bounds,
    solids: [
      ...charges.map(({ x, q }, i) => ({
        id: `charge-${i}`, kind: "sphere" as const, center: [x, 0, 0] as Vec3, radius: CHARGE_RADIUS,
        material: q > 0 ? positiveMaterial : negativeMaterial, castShadow: true,
      })),
      { id: "gaussian-sphere", kind: "sphere", center: [sphere.x, 0, 0], radius: sphere.radius, material: sphereMaterial, castShadow: false },
      { id: "gaussian-equator", kind: "torus", center: [sphere.x, 0, 0], normal: [0, 1, 0], radius: sphere.radius,
        tube: 0.006, material: { color: gaussianColor, opacity: 0.72, roughness: 0.5 }, castShadow: false },
    ],
    curves: showFieldLines ? fieldView.curves : [],
    surfaces: [fieldView.surface],
    vectorFields: [{
      id: "normal-flux", vectors: boundaryVectors(solution, sphereNormals, true),
      shaftRadius: 0.006, headRadius: 0.014, headLengthRatio: 0.36,
    }],
    coordFrames: [{ id: "axes", origin: [-2.35, -0.81, 1.2], xAxis: [1, 0, 0], yAxis: [0, 1, 0], zAxis: [0, 0, 1],
      size: 0.31, labels: ["x", "y", "z"] }],
    angleArcs: [],
    labels: charges.map(({ x, q }, i) => ({
      id: `charge-label-${i}`, position: [x, 0.28, 0], tex: q > 0 ? "+q" : "-q", tone: q > 0 ? "error" : "primary",
    })),
    readouts: [
      { label: "Muatan di dalam bola", tex: "Q_{\\mathrm{dalam}}", value: signed(enclosedCharge * 1e9), unit: "nC" },
      { label: "Fluks menurut Gauss", tex: "\\Phi_E", value: flux ? signed(flux.exact) : singular,
        unit: flux ? fluxUnit : undefined, emphasis: true },
      { label: "Fluks hasil integrasi", tex: "\\Phi_{\\mathrm{num}}", value: flux ? signed(flux.numerical) : singular,
        unit: flux ? fluxUnit : undefined },
    ],
    linked2d: linkedSection(solution),
    colorbar: { label: "Potensial listrik V pada y = −0,85 m", unit: "V", colormap: "coolwarm",
      min: potentialRange[0], max: potentialRange[1], ticks: [-40, -20, 0, 20, 40] },
  };
}

function buildBaselineSpec(state: Record<string, number>): Scene3dSpec {
  const solution = solveGauss(state);
  const { charges, sphere, enclosedCharge, flux } = solution;
  return {
    summary: flux
      ? "Medan listrik dari dua muatan titik pada penampang XZ. Bandingkan fluks dari jumlah muatan dengan hasil integrasi permukaan."
      : "Muatan menyentuh permukaan bola. Fluks tak terdefinisi pada posisi ini.",
    spheres: [
      ...charges.map(({ x, q }, i) => ({
        id: `charge_${i}`, position: [x, 0, 0] as Vec3, radius: CHARGE_RADIUS,
        label: q > 0 ? "$+q$" : "$-q$", color: q > 0 ? "error" as const : "primary" as const,
      })),
      { id: "gaussian_sphere", position: [sphere.x, 0, 0], radius: sphere.radius, opacity: 0.19, color: "muted" },
    ],
    vectors: boundaryVectors(solution, sectionNormals, false).map((vector) => ({
      from: vector.origin, to: vectorTip(vector), color: vector.color === outwardColor ? "error" : "primary",
    })),
    defaultView: "3d",
    view2d: { plane: "xz", title: "Penampang XZ", caption: "Ikuti arah panah medan saat melewati lingkaran." },
    readouts: [
      { label: "Muatan di dalam bola", expression: (enclosedCharge * 1e9).toFixed(2), unit: "nC", digits: 2 },
      ...(flux ? [
        { label: "Fluks menurut Gauss", expression: flux.exact.toFixed(8), unit: fluxUnit, digits: 2 },
        { label: "Fluks hasil integrasi", expression: flux.numerical.toFixed(8), unit: fluxUnit, digits: 2 },
      ] : []),
    ],
  };
}

export const physGaussDipoleLab: CampusLab = {
  id: "phys-gauss-dipole",
  discipline: "Fisika",
  courseCode: "FI1201",
  courseName: "Fisika Dasar IIA",
  sourceRef: "Silabus ITB FI1201, medan listrik, hukum Gauss, dan potensial listrik",
  title: "Dipol listrik 3D dan hukum Gauss",
  subtitle: "Fluks listrik melalui permukaan bola",
  prompt: "Coba tebak berapa fluks total saat bola mengurung kedua muatan. Atur Pusat bola ke 0 m dan Jari-jari bola ke 1,10 m. Bandingkan fluks keluar dan masuk, lalu pilih Muatan sejenis. Apa yang berubah?",
  modelNotes: "Dua muatan titik masing-masing bermagnitudo 2,0 nC dan berjarak 1,6 m di ruang hampa. Panah 3D menunjukkan komponen medan yang tegak lurus permukaan. Panjang panah dipadatkan agar medan kuat tetap terbaca. Warna irisan di bawah muatan menunjukkan potensial listrik.",
  camera: { position: [3.0, 2.75, 5.6], target: [0, -0.13, 0], fov: 44 },
  controls, defaults,
  legend: [
    { label: "Garis medan listrik", color: fieldColor },
    { label: "Permukaan Gauss", color: gaussianColor },
    { label: "Fluks keluar", color: outwardColor },
    { label: "Fluks masuk", color: inwardColor },
  ],
  challenge: {
    question: "Saat bola mengurung kedua muatan dipol, apa yang terjadi pada medan dan fluks?",
    choices: [
      { id: "balance", label: "Medan tetap ada, dan fluks keluar serta masuk saling meniadakan." },
      { id: "no-field", label: "Medan hilang di seluruh permukaan, sehingga fluks total nol." },
      { id: "positive", label: "Fluks total positif sebesar 225,88 N·m²/C." },
      { id: "double", label: "Fluks masuk dan keluar searah, sehingga fluks total berlipat dua." },
    ],
    correctId: "balance",
    explanation: "Jumlah muatan di dalam bola nol, jadi fluks total juga nol. Medan tetap menembus permukaan. Ada bagian yang dilalui medan keluar dan ada bagian yang dilalui medan masuk.",
  },
  sample, buildBaselineSpec,
};
