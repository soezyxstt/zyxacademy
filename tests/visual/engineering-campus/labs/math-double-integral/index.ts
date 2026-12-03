import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import type {
  CampusLab, CampusLinked2d, CampusSceneData, CurvePrimitive, SolidPrimitive, SurfacePrimitive, Vec2, Vec3,
} from "../../contract";
import { colormapHex } from "../../engine/colormaps";
import {
  domainLimit, gradientTip, integralDefaults, levelCurves, partitionSlider, probeSlider, solveIntegral, surfaceOptions,
  type IntegralSolution,
} from "./model";

const columnColor = "#268caf";
const contourColor = "#e98525";
const gradientColor = "#1676f3";
const planeColor = "#ed6693";
const normalColor = "#d33960";
const volumeUnit = "satuan³";
const patchRadius = 0.4;
const square: [number, number] = [-domainLimit, domainLimit];

const volumeNumber = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const probeNumber = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 });
const decimal = (value: number) => probeNumber.format(value === 0 ? 0 : value);
const probeText = (x: number, y: number) => `(${decimal(x)}; ${decimal(y)})`;

// Rotate the mathematical coordinates into the campus renderer's Y-up world.
const world = (x: number, y: number, z: number): Vec3 => [x, z, -y];
const flat = ([x, y]: Vec2) => world(x, y, 0);

function rectangularSurface(
  id: string, count: number, xRange: [number, number], yRange: [number, number],
  heightAt: (x: number, y: number) => number,
): SurfacePrimitive {
  const positions = new Float32Array(count ** 2 * 3);
  const scalars = new Float32Array(count ** 2);
  for (let i = 0; i < scalars.length; i++) {
    const x = xRange[0] + (xRange[1] - xRange[0]) * (i % count) / (count - 1);
    const y = yRange[0] + (yRange[1] - yRange[0]) * Math.floor(i / count) / (count - 1);
    const height = heightAt(x, y);
    positions.set(world(x, y, height), 3 * i);
    scalars[i] = height;
  }
  return { id, uCount: count, vCount: count, positions, scalars };
}

function contourLevels({ elevationRange: [min, max], z0 }: IntegralSolution) {
  return Array.from({ length: 5 }, (_, i) => min + (max - min) * (i + 1) / 6)
    .filter(level => Math.abs(level - z0) > 1e-9);
}

function contourMap(solution: IntegralSolution): CampusLinked2d {
  const { n, x0, y0, z0, midpoint, exact, width, cells, preset, elevationRange, showTangent, gradient } = solution;
  const left = 38;
  const top = 12;
  const plotSize = 224;
  const bottom = top + plotSize;
  const right = left + plotSize;
  const plotX = (x: number) => left + (x + domainLimit) * plotSize / (2 * domainLimit);
  const plotY = (y: number) => top + (domainLimit - y) * plotSize / (2 * domainLimit);
  const pair = (x: number, y: number) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  const path = (points: Vec2[]) => points.map(([x, y], i) => `${i ? "L" : "M"}${pair(plotX(x), plotY(y))}`).join("");
  const grid = Array.from({ length: n - 1 }, (_, i) => {
    const value = -domainLimit + (i + 1) * width;
    return `M${plotX(value)} ${top}V${bottom}M${left} ${plotY(value)}H${right}`;
  }).join("");
  const midpoints = cells.map(({ x, y }) =>
    `<circle cx="${plotX(x)}" cy="${plotY(y)}" r="1.5"/>`,
  ).join("");
  const contours = contourLevels(solution).flatMap(level => levelCurves(preset, level).map(points =>
    `<path d="${path(points)}" stroke="${colormapHex("viridis", level, elevationRange)}"/>`,
  )).join("");
  const activeContour = levelCurves(preset, z0)
    .map(points => `<path d="${path(points)}" stroke="${contourColor}" stroke-width="2.5"/>`).join("");

  const [tipX, tipY] = gradientTip(solution);
  const endX = plotX(tipX);
  const endY = plotY(tipY);
  const startX = plotX(x0);
  const startY = plotY(y0);
  const arrowLength = Math.hypot(endX - startX, endY - startY);
  let arrow = "";
  if (showTangent && arrowLength > 0) {
    const dx = (endX - startX) / arrowLength;
    const dy = (endY - startY) / arrowLength;
    const head = Math.min(9, arrowLength * 0.6);
    const baseX = endX - head * dx;
    const baseY = endY - head * dy;
    arrow = `<path data-gradient="" d="M${pair(startX, startY)}L${pair(baseX, baseY)}" fill="none" stroke="${gradientColor}" stroke-width="3" stroke-linecap="round"/>
    <path d="M${pair(endX, endY)}L${pair(baseX - dy * head * 0.45, baseY + dx * head * 0.45)}L${pair(baseX + dy * head * 0.45, baseY - dx * head * 0.45)}Z" fill="${gradientColor}"/>`;
  }
  const gradientText = showTangent ? ` Gradien ${probeText(...gradient)}.` : "";

  return {
    title: "Peta kontur dan partisi",
    ariaLabel: `Peta kontur ${preset.name.toLowerCase()} dengan probe di ${probeText(x0, y0)} pada elevasi ${decimal(z0)}.${gradientText} Jumlah titik tengah untuk partisi ${n} kali ${n} adalah ${volumeNumber.format(midpoint)} ${volumeUnit}. Volume eksak ${volumeNumber.format(exact)} ${volumeUnit}.`,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 326" aria-hidden="true" focusable="false">
  <rect x="${left}" y="${top}" width="${plotSize}" height="${plotSize}" fill="currentColor" fill-opacity=".035" stroke="currentColor" stroke-opacity=".45"/>
  <path d="${grid}" fill="none" stroke="currentColor" stroke-opacity=".22"/>
  <g fill="none" stroke-width="1.25" stroke-linecap="round" opacity=".84">${contours}</g>
  <g fill="none" stroke-linecap="round">${activeContour}</g>
  <g fill="currentColor" opacity=".47">${midpoints}</g>
  ${arrow}
  <circle cx="${startX}" cy="${startY}" r="3.7" fill="${contourColor}" stroke="currentColor" stroke-width="1"/>
  <g fill="currentColor" font-family="inherit" font-size="12">
    <text x="28" y="${top + 4}" text-anchor="end">2</text>
    <text x="28" y="${bottom + 4}" text-anchor="end">−2</text>
    <text x="12" y="${plotY(0) + 4}" text-anchor="middle">y</text>
    <text x="${left}" y="${bottom + 17}" text-anchor="middle">−2</text>
    <text x="${right}" y="${bottom + 17}" text-anchor="middle">2</text>
    <text x="${plotX(0)}" y="${bottom + 17}" text-anchor="middle">x</text>
    <text x="${left}" y="274">Elevasi probe</text>
    <text x="${right}" y="274" text-anchor="end">${decimal(z0)}</text>
    <text x="${left}" y="295">Jumlah titik tengah (${n} × ${n})</text>
    <text x="${right}" y="295" text-anchor="end">${volumeNumber.format(midpoint)} ${volumeUnit}</text>
    <text x="${left}" y="314">Volume eksak</text>
    <text x="${right}" y="314" text-anchor="end">${volumeNumber.format(exact)} ${volumeUnit}</text>
  </g>
</svg>`,
    caption: "Titik kecil menandai pusat setiap petak. Garis jingga menghubungkan titik yang setinggi probe.",
  };
}

function sample(state: Record<string, number>): CampusSceneData {
  const solution = solveIntegral(state);
  const { x0, y0, z0, cells, width, n, preset, heightAt, tangentAt, normal, gradient, elevationRange, showTangent } = solution;
  const [min, max] = elevationRange;
  const probe = world(x0, y0, z0);
  const normalTip = world(x0 + 0.56 * normal[0], y0 + 0.56 * normal[1], z0 + 0.56);
  const baseProbe = world(x0, y0, 0);
  const baseGradientTip = flat(gradientTip(solution));
  const hasGradient = gradient.some(value => value !== 0);
  const solids: SolidPrimitive[] = [
    {
      id: "domain-base", kind: "box", center: world(0, 0, -0.082), size: [4.18, 0.1, 4.18],
      material: { color: "#8da2b4", metalness: 0.29, roughness: 0.73 },
    },
    ...cells.map(({ x, y, height }, index): SolidPrimitive => ({
      id: `riemann-${index}`, kind: "box", center: world(x, y, height / 2), size: [width, height, width],
      material: { color: columnColor, opacity: 0.27, metalness: 0.13, roughness: 0.33 },
    })),
    {
      id: "probe-point", kind: "sphere", center: probe, radius: 0.067,
      material: { color: contourColor, emissive: contourColor, emissiveIntensity: 0.35, roughness: 0.28 },
    },
  ];

  const curves: CurvePrimitive[] = [
    ...Array.from({ length: n + 1 }, (_, i): CurvePrimitive[] => {
      const position = square[0] + i * width;
      const material = { color: "#335a71", unlit: true, opacity: 0.58 };
      return [
        { id: `x-partition-${i}`, points: [world(position, square[0], -0.012), world(position, square[1], -0.012)], radius: 0.009, material },
        { id: `y-partition-${i}`, points: [world(square[0], position, -0.012), world(square[1], position, -0.012)], radius: 0.009, material },
      ];
    }).flat(),
    ...cells.map(({ x, y, height }, index): CurvePrimitive => {
      const half = width / 2;
      return {
        id: `column-rim-${index}`,
        points: [
          world(x - half, y - half, height), world(x + half, y - half, height),
          world(x + half, y + half, height), world(x - half, y + half, height), world(x - half, y - half, height),
        ],
        radius: 0.009, material: { color: columnColor, opacity: 0.78, unlit: true },
      };
    }),
    ...contourLevels(solution).flatMap((level, i) => levelCurves(preset, level).map((points, j): CurvePrimitive => ({
      id: `surface-contour-${i}-${j}`, points: points.map(([x, y]) => world(x, y, level + 0.009)),
      radius: 0.011, material: { color: "#124353", opacity: 0.52, unlit: true },
    }))),
    ...levelCurves(preset, z0).flatMap((points, i): CurvePrimitive[] => [
      {
        id: `probe-contour-${i}`, points: points.map(([x, y]) => world(x, y, z0 + 0.012)),
        radius: 0.018, material: { color: contourColor, unlit: true },
      },
      {
        id: `base-contour-${i}`, points: points.map(flat), radius: 0.014,
        material: { color: contourColor, unlit: true },
      },
    ]),
    {
      id: "probe-projection", points: [baseProbe, probe], dashed: true, radius: 0.012,
      material: { color: contourColor, unlit: true, opacity: 0.72 },
    },
  ];

  const surfaces: SurfacePrimitive[] = [{
    ...rectangularSurface("integrand", 41, square, square, heightAt),
    colormap: "viridis", scalarRange: elevationRange, opacity: 0.62,
    material: { color: "#ffffff", metalness: 0.11, roughness: 0.38 },
  }];

  if (showTangent) {
    const dx: [number, number] = [x0 - patchRadius, x0 + patchRadius];
    const dy: [number, number] = [y0 - patchRadius, y0 + patchRadius];
    const patch = rectangularSurface("tangent-plane", 2, dx, dy, tangentAt);
    const corner = (x: number, y: number) => world(x, y, tangentAt(x, y));
    surfaces.push({
      ...patch, scalars: undefined, opacity: 0.57,
      material: { color: planeColor, emissive: planeColor, emissiveIntensity: 0.37, roughness: 0.35 },
    });
    curves.push({
      id: "tangent-outline", radius: 0.018, material: { color: planeColor, unlit: true },
      points: [corner(dx[0], dy[0]), corner(dx[1], dy[0]), corner(dx[1], dy[1]), corner(dx[0], dy[1]), corner(dx[0], dy[0])],
    }, {
      id: "surface-normal", points: [probe, normalTip], arrowEnd: true, radius: 0.028,
      material: { color: normalColor, unlit: true },
    });
    if (hasGradient) curves.push({
      id: "base-gradient", points: [baseProbe, baseGradientTip], arrowEnd: true, radius: 0.032,
      material: { color: gradientColor, unlit: true },
    });
  }

  const error = Math.abs(solution.midpoint - solution.exact);
  return {
    bounds: { min: [-2.45, -0.15, -2.45], max: [2.45, 4.75, 2.45] },
    solids, curves, surfaces, vectorFields: [], angleArcs: [],
    coordFrames: [{
      id: "axes", origin: world(-2.24, -2.24, -0.02),
      xAxis: [1, 0, 0], yAxis: [0, 0, -1], zAxis: [0, 1, 0], size: 0.54, labels: ["x", "y", "z"],
    }],
    labels: showTangent ? [
      { id: "N", tex: "\\mathbf{N}", position: [normalTip[0], normalTip[1] + 0.14, normalTip[2]], tone: "error" },
      ...(hasGradient ? [{
        id: "gradient", tex: "\\nabla f", position: [baseGradientTip[0], 0.17, baseGradientTip[2]] as Vec3, tone: "primary" as const,
      }] : []),
    ] : [],
    readouts: [
      { label: "Jumlah titik tengah", tex: `V_{${n}\\times${n}}`, value: volumeNumber.format(solution.midpoint), unit: volumeUnit, emphasis: true },
      { label: "Volume eksak", tex: "V_{\\mathrm{eksak}}", value: volumeNumber.format(solution.exact), unit: volumeUnit, emphasis: true },
      { label: "Galat mutlak", value: volumeNumber.format(error), unit: volumeUnit },
      { label: "Elevasi probe", tex: "f(x_0,y_0)", value: decimal(z0) },
      { label: "Gradien", tex: "\\nabla f(x_0,y_0)", value: probeText(...gradient) },
    ],
    linked2d: contourMap(solution),
    colorbar: { label: "Elevasi z", unit: "satuan", colormap: "viridis", min, max, ticks: [min, (min + max) / 2, max] },
  };
}

function buildBaselineSpec(state: Record<string, number>) {
  const solution = solveIntegral(state);
  const { x0, y0, z0, n, midpoint, exact, preset, showTangent, gradient: [fx, fy], normal } = solution;
  const probe: Vec3 = [x0, y0, z0];
  const normalTip: Vec3 = [x0 + 0.56 * normal[0], y0 + 0.56 * normal[1], z0 + 0.56];
  const [tipX, tipY] = gradientTip(solution);
  return scene3dSpecSchema.parse({
    surface: { fn: preset.expression, xRange: square, yRange: square, steps: 18, color: "primary" },
    objects: showTangent ? [{
      type: "surface", fn: `${z0}+(${fx})*(x-(${x0})) + (${fy})*(y-(${y0}))`,
      xRange: [x0 - patchRadius, x0 + patchRadius], yRange: [y0 - patchRadius, y0 + patchRadius],
      steps: 4, color: "warning",
    }] : [],
    points: [{ position: probe, label: "$P$", color: "warning" }],
    vectors: showTangent ? [
      { from: probe, to: normalTip, label: "$\\mathbf{N}$", color: "error" },
      ...(fx || fy ? [{ from: [x0, y0, 0], to: [tipX, tipY, 0], label: "$\\nabla f$", color: "primary" }] : []),
    ] : [],
    readouts: [
      { label: `Jumlah titik tengah (${n} × ${n})`, expression: midpoint.toFixed(12), unit: volumeUnit, digits: 3, format: "decimal" },
      { label: "Volume eksak", expression: exact.toFixed(12), unit: volumeUnit, digits: 3, format: "decimal" },
      { label: "Elevasi probe", expression: z0.toFixed(12), digits: 3, format: "decimal" },
    ],
    showAxes: true,
    summary: "Grafik z=f(x,y) di atas daerah persegi, beserta titik yang dipilih pada permukaan.",
  });
}

export const mathDoubleIntegralLab: CampusLab = {
  id: "math-double-integral",
  courseCode: "MA1201/MA2021",
  courseName: "Kalkulus Peubah Banyak",
  discipline: "Matematika",
  sourceRef: "MA1201/MA2021 · Kalkulus Peubah Banyak",
  title: "Integral lipat dua, bidang singgung, dan gradien",
  subtitle: "Volume di bawah permukaan dan arah kenaikan tercuram",
  prompt: "Pada daerah $R=[-2,2]\\times[-2,2]$, ubah partisi dari $2\\times2$ menjadi $4\\times4$, lalu $8\\times8$. Bandingkan jumlah titik tengah dengan volume eksak untuk paraboloida dan pelana. Geser probe dan amati arah gradien terhadap garis kontur. Cari letak gradien nol pada permukaan pelana.",
  modelNotes: "Tinggi setiap kolom sama dengan $f$ di titik tengah petaknya. Luas petak adalah $(4/N)^2$. Pada titik dengan gradien tak nol, gradien tegak lurus terhadap garis kontur dan menunjuk ke arah kenaikan tercepat. Vektor $\\mathbf{N}=(-f_x,-f_y,1)$ tegak lurus terhadap bidang singgung.",
  camera: { position: [6.7, 5.25, 7.7], target: [0, 1.75, 0], fov: 34 },
  controls: [
    { id: "surfaceType", kind: "select", label: "Permukaan", options: surfaceOptions },
    { id: "gridN", kind: "slider", label: "Partisi per sumbu (N)", ...partitionSlider, format: n => `${n} × ${n}` },
    { id: "px", kind: "slider", label: "Koordinat probe x₀", ...probeSlider, format: decimal },
    { id: "py", kind: "slider", label: "Koordinat probe y₀", ...probeSlider, format: decimal },
    { id: "showTangent", kind: "toggle", label: "Bidang singgung dan vektor" },
  ],
  defaults: integralDefaults,
  legend: [
    { label: "Kolom Riemann", color: columnColor },
    { label: "Kontur di elevasi probe", color: contourColor },
    { label: "Bidang singgung", color: planeColor },
    { label: "Normal bidang", color: normalColor },
    { label: "Gradien pada bidang xy", color: gradientColor },
  ],
  challenge: {
    question: "Untuk paraboloida dan probe $(1;0{,}8)$, berapa volume eksak di atas $R$ dan ke arah mana gradien menunjuk?",
    choices: [
      { id: "a", label: "$48$ satuan³, searah $(-1;-0{,}4)$" },
      { id: "b", label: "$48$ satuan³, searah $(1;0{,}4)$" },
      { id: "c", label: "$32$ satuan³, searah $(-1;-0{,}4)$" },
      { id: "d", label: "$49$ satuan³, searah $(-1;-0{,}4)$" },
    ],
    correctId: "a",
    explanation: "Integral paraboloida adalah $64-32/3-16/3=48$ satuan³. Turunan parsial $f_x=-x$ dan $f_y=-y/2$ memberi gradien $(-1;-0{,}4)$ pada probe. Nilai $49$ berasal dari jumlah titik tengah untuk partisi $4\\times4$.",
  },
  sample,
  buildBaselineSpec,
};
