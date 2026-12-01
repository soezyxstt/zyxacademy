export const DISK_SAMPLE_RULES = ["left", "midpoint", "right"] as const;
export type DiskSampleRule = typeof DISK_SAMPLE_RULES[number];

export const DISK_SAMPLE_LABEL: Record<DiskSampleRule, string> = {
  left: "Kiri",
  midpoint: "Tengah",
  right: "Kanan",
};

export interface DiskTeachingOptions {
  sampleRule: DiskSampleRule;
  activeSlice: number;
}

export interface DiskSlice {
  index: number;
  from: number;
  to: number;
  sample: number;
  radius: number;
  area: number;
  volume: number;
  partialSum: number;
}

/** One computation for the numeric lesson, visible mesh and printable initial state. */
export function buildDiskPartition(
  [a, b]: readonly [number, number],
  count: number,
  rule: DiskSampleRule,
  evaluateRadius: (x: number) => number | null,
) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || !(b > a) ||
      !Number.isInteger(count) || count < 3 || count > 24 || !DISK_SAMPLE_RULES.includes(rule)) return null;
  const dx = (b - a) / count;
  const slices: DiskSlice[] = [];
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const from = a + dx * i;
    const to = i === count - 1 ? b : a + dx * (i + 1);
    const sample = rule === "left" ? from : rule === "right" ? to : from + (to - from) / 2;
    const radius = evaluateRadius(sample);
    if (radius === null || !Number.isFinite(radius) || radius < 0 || radius > 1e6) return null;
    const area = Math.PI * radius * radius;
    const volume = area * dx;
    sum += volume;
    if (!Number.isFinite(sum)) return null;
    slices.push({ index: i + 1, from, to, sample, radius, area, volume, partialSum: sum });
  }
  return { dx, slices, sum };
}

export function getDiskTeachingInitialSlice(count: number, options: DiskTeachingOptions) {
  return Math.max(1, Math.min(count, options.activeSlice));
}

export function formatDiskNumber(value: number) {
  return new Intl.NumberFormat("id-ID", { maximumSignificantDigits: 5, useGrouping: false }).format(value);
}

export function formatDiskNumberLatex(value: number) {
  const absolute = Math.abs(value);
  if (absolute >= 1e7 || (absolute > 0 && absolute < 1e-4)) {
    const [mantissa, exponent] = value.toExponential(4).split("e");
    return formatDiskNumber(Number(mantissa)).replace(",", "{,}") + "\\times 10^{" + Number(exponent) + "}";
  }
  return formatDiskNumber(value).replace(",", "{,}");
}

/**
 * Shared schematic coordinates for screen and print. Visual width maps to the
 * interval, and the selected radius is measured from the baseline to the curve.
 */
export function buildDiskPartitionProfile(
  [a, b]: readonly [number, number],
  slices: DiskSlice[],
  active: DiskSlice,
  evaluateRadius: (x: number) => number | null,
) {
  const curve = Array.from({ length: 41 }, (_, i) => {
    const x = i === 40 ? b : a + (b - a) * i / 40;
    const radius = evaluateRadius(x);
    return radius === null || !Number.isFinite(radius) || radius < 0 ? null : { x, radius };
  });
  if (curve.some(p => p === null)) return null;
  const y = 89;
  const xAt = (x: number) => 30 + 286 * (x - a) / (b - a);
  const maxR = Math.max(...curve.map(p => p!.radius), active.radius);
  const yAt = (r: number) => y - 62 * (r / (maxR || 1));
  return {
    y,
    x0: xAt(a),
    x1: xAt(b),
    widthLeft: xAt(active.from),
    widthRight: xAt(active.to),
    sampleX: xAt(active.sample),
    sampleY: yAt(active.radius),
    boundaries: [...slices.map(s => xAt(s.from)), xAt(b)],
    points: curve.map(p => [xAt(p!.x), yAt(p!.radius)].map(value => value.toFixed(2)).join(",")).join(" "),
  };
}
