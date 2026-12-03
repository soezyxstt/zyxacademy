import type { ScalarRange, Vec2, Vec3 } from "../../contract";

export const domainLimit = 2;
const domainWidth = 2 * domainLimit;

export const integralDefaults = { surfaceType: 0, gridN: 4, px: 1, py: 0.8, showTangent: 1 };
export const partitionSlider = { min: 2, max: 8, step: 1 };
export const probeSlider = { min: -1.6, max: 1.6, step: 0.2 };

const presets = [
  { name: "Paraboloida eliptik", expression: "4-x^2/2-y^2/4", constant: 4, a: -1 / 2, b: -1 / 4 },
  { name: "Pelana", expression: "2+(x^2-y^2)/3", constant: 2, a: 1 / 3, b: -1 / 3 },
] as const;

export const surfaceOptions = [
  { value: 0, label: "Paraboloida 4 − x²/2 − y²/4" },
  { value: 1, label: "Pelana 2 + (x² − y²)/3" },
];

type Preset = typeof presets[number];
const getPreset = (surfaceType: number) => presets[surfaceType === 1 ? 1 : 0];

export function exactIntegral(surfaceType: number): number {
  const { constant, a, b } = getPreset(surfaceType);
  const secondMoment = 2 * domainLimit ** 3 / 3;
  return constant * domainWidth ** 2 + (a + b) * domainWidth * secondMoment;
}

function bounded(value: number, fallback: number, { min, max }: { min: number; max: number }) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function solveIntegral(state: Record<string, number>) {
  const surfaceType = state.surfaceType === 1 ? 1 : 0;
  const preset = getPreset(surfaceType);
  const { constant, a, b } = preset;
  const n = Math.round(bounded(state.gridN, integralDefaults.gridN, partitionSlider));
  const x0 = bounded(state.px, integralDefaults.px, probeSlider);
  const y0 = bounded(state.py, integralDefaults.py, probeSlider);
  const showTangent = (state.showTangent ?? integralDefaults.showTangent) === 1;

  const heightAt = (x: number, y: number) => constant + a * x ** 2 + b * y ** 2;
  const z0 = heightAt(x0, y0);
  const gradient: Vec2 = [2 * a * x0, 2 * b * y0];
  const [fx, fy] = gradient;
  const normal: Vec3 = [-fx, -fy, 1];
  const tangentAt = (x: number, y: number) => z0 + fx * (x - x0) + fy * (y - y0);

  const width = domainWidth / n;
  const cells = Array.from({ length: n ** 2 }, (_, index) => {
    const x = -domainLimit + (index % n + 0.5) * width;
    const y = -domainLimit + (Math.floor(index / n) + 0.5) * width;
    return { x, y, height: heightAt(x, y) };
  });
  const midpoint = cells.reduce((sum, { height }) => sum + height * width ** 2, 0);
  const elevationRange: ScalarRange = [
    constant + (Math.min(0, a) + Math.min(0, b)) * domainLimit ** 2,
    constant + (Math.max(0, a) + Math.max(0, b)) * domainLimit ** 2,
  ];

  return {
    preset, n, x0, y0, z0, showTangent, heightAt, tangentAt, gradient, normal,
    width, cells, midpoint, exact: exactIntegral(surfaceType), elevationRange,
  };
}

export type IntegralSolution = ReturnType<typeof solveIntegral>;

function sampleArc(from: number, to: number, steps: number, point: (parameter: number) => Vec2): Vec2[] {
  return Array.from({ length: steps + 1 }, (_, index) => point(from + (to - from) * index / steps));
}

/** Analytic level curves restricted to the square. Each polyline stays on one connected branch. */
export function levelCurves({ constant, a, b }: Preset, elevation: number): Vec2[][] {
  if (a < 0) {
    const drop = constant - elevation;
    if (drop <= 0) return [];
    const rx = Math.sqrt(drop / -a);
    const ry = Math.sqrt(drop / -b);
    if (rx <= domainLimit && ry <= domainLimit) {
      return [sampleArc(0, 2 * Math.PI, 96, t => [rx * Math.cos(t), ry * Math.sin(t)])];
    }
    const from = Math.acos(Math.min(1, domainLimit / rx));
    const to = Math.asin(Math.min(1, domainLimit / ry));
    if (to <= from) return [];
    return [-1, 1].flatMap(sx => [-1, 1].map(sy =>
      sampleArc(from, to, 24, t => [sx * rx * Math.cos(t), sy * ry * Math.sin(t)]),
    ));
  }

  const difference = (elevation - constant) / a;
  if (difference === 0) {
    return [
      [[-domainLimit, -domainLimit], [domainLimit, domainLimit]],
      [[-domainLimit, domainLimit], [domainLimit, -domainLimit]],
    ];
  }
  const end = Math.sqrt(Math.max(0, domainLimit ** 2 - Math.abs(difference)));
  if (end === 0) return [];
  return [-1, 1].map(sign => sampleArc(-end, end, 48, t => {
    const branch = sign * Math.hypot(t, Math.sqrt(Math.abs(difference)));
    return difference > 0 ? [branch, t] : [t, branch];
  }));
}

export function gradientTip({ x0, y0, gradient: [fx, fy] }: IntegralSolution): Vec2 {
  const inset = domainLimit - 0.09;
  const toEdge = (start: number, slope: number) => slope === 0 ? Infinity : (inset - Math.sign(slope) * start) / Math.abs(slope);
  const scale = Math.min(0.84, toEdge(x0, fx), toEdge(y0, fy));
  return [x0 + scale * fx, y0 + scale * fy];
}
