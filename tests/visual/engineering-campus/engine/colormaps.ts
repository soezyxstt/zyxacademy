import { Color, MathUtils } from "three";
import type { ColormapName, ScalarRange } from "../contract";

// Evenly spaced sRGB anchors. Scalar interpolation is fixed to the supplied domain.
const anchors: Record<ColormapName, string[]> = {
  coolwarm: ["#3b4cc0", "#6282ea", "#8db0fe", "#b9d0f9", "#dddcdc", "#f5c4ad", "#f4987a", "#dd5f4b", "#b40426"],
  viridis: ["#440154", "#472d7b", "#3b528b", "#2c728e", "#21918c", "#28ae80", "#5ec962", "#addc30", "#fde725"],
  inferno: ["#000004", "#210c4a", "#57106e", "#8a226a", "#bc3754", "#e45a31", "#f98e09", "#f9cb35", "#fcffa4"],
  turbo: ["#30123b", "#4662d8", "#28bceb", "#32f298", "#a4fc3c", "#efcb3a", "#fb7e21", "#d93806", "#7a0403"],
};

const scale = 255;
const srgbAnchors = Object.fromEntries(
  Object.entries(anchors).map(([name, points]) => [name, points.map((point) => [
    Number.parseInt(point.slice(1, 3), 16),
    Number.parseInt(point.slice(3, 5), 16),
    Number.parseInt(point.slice(5, 7), 16),
  ])]),
) as unknown as Record<ColormapName, [number, number, number][]>;

export function normalizeScalar(value: number, [min, max]: ScalarRange = [0, 1]) {
  if (!Number.isFinite(value)) return 0.5;
  if (min === max) return 0.5;
  return MathUtils.clamp((value - min) / (max - min), 0, 1);
}

export function getScalarRange(values: ArrayLike<number>, range?: ScalarRange): ScalarRange {
  if (range && range.every(Number.isFinite)) return range;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (Number.isFinite(value)) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  return min <= max ? [min, max] : [0, 1];
}

export function colormapHex(name: ColormapName, value: number, range?: ScalarRange): string {
  const stops = srgbAnchors[name];
  const scaled = normalizeScalar(value, range) * (stops.length - 1);
  const lo = Math.min(Math.floor(scaled), stops.length - 2);
  const hi = lo + 1;
  const mix = scaled - lo;
  const hex = stops[lo].map((channel, index) =>
    Math.round(MathUtils.lerp(channel, stops[hi][index], mix)).toString(16).padStart(2, "0"),
  ).join("");
  return `#${hex}`;
}

const tables = {} as Record<ColormapName, Color[]>;
for (const name of Object.keys(anchors) as ColormapName[]) {
  tables[name] = Array.from({ length: scale + 1 }, (_, index) => new Color(colormapHex(name, index / scale)));
}

/** Copies a linear RGB sample into target for a Three.js vertex or instance color. */
export function sampleColormap(name: ColormapName, value: number, range?: ScalarRange, target = new Color()): Color {
  const scaled = normalizeScalar(value, range) * scale;
  const lo = Math.floor(scaled);
  return target.copy(tables[name][lo]).lerp(tables[name][Math.min(scale, lo + 1)], scaled - lo);
}

export function colormapStops(name: ColormapName) {
  return anchors[name].map((color, index, values) => ({ color, offset: index / (values.length - 1) }));
}
