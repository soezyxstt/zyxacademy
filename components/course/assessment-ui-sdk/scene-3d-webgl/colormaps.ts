import { clamp, lerp, type Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";

// These are the sRGB stops used by scenePaint for temperatures.
const cold: Vec3 = [34, 117, 181];
const neutral: Vec3 = [244, 216, 160];
const hot: Vec3 = [181, 42, 45];

export function normalizeTemperature(value: number, a: number, b: number) {
  if (a === b || !Number.isFinite(value)) return 0.5;
  return clamp((value - Math.min(a, b)) / Math.abs(a - b), 0, 1);
}

export function coolwarm(fraction: number): Vec3 {
  const t = clamp(fraction, 0, 1) * 2;
  const [from, to, weight] = t < 1 ? [cold, neutral, t] as const : [neutral, hot, t - 1] as const;
  return [lerp(from[0], to[0], weight) / 255, lerp(from[1], to[1], weight) / 255, lerp(from[2], to[2], weight) / 255];
}
