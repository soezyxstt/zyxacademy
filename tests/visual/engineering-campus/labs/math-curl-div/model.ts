import type { Vec3 } from "../../contract";

export const TAU = 2 * Math.PI;
export const coefficientLimit = 1.5;
export const presets = [
  { value: 0, label: "Pusaran murni", alpha: 0, beta: 1 },
  { value: 1, label: "Sumber radial", alpha: 1, beta: 0 },
  { value: 2, label: "Spiral gabungan", alpha: 0.6, beta: 1 },
  { value: 3, label: "Aliran geser (0, x², 0)", alpha: 0, beta: 0 },
] as const;

export const probeLimits = { x: [-1.2, 1.2], radius: [0.3, 0.8] } as const;
export const defaults = {
  fieldType: 2,
  coefficientPreset: 2,
  alpha: presets[2].alpha,
  beta: presets[2].beta,
  probeX: 0.6,
  probeR: 0.45,
  showProbes: 1,
};

export function readField(state: Record<string, number>) {
  const preset = presets.find(({ value }) => value === state.fieldType) ?? presets[2];
  // A preset change resets both coefficients, including callers that only patch fieldType.
  const usesCoefficients = preset.value !== 3 &&
    (state.coefficientPreset === undefined || state.coefficientPreset === preset.value);
  return {
    fieldType: preset.value,
    alpha: usesCoefficients ? bounded(state.alpha, -coefficientLimit, coefficientLimit, preset.alpha) : preset.alpha,
    beta: usesCoefficients ? bounded(state.beta, -coefficientLimit, coefficientLimit, preset.beta) : preset.beta,
  };
}

type Field = ReturnType<typeof readField>;

function bounded(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export function fieldAt({ fieldType, alpha, beta }: Field, [x, y, z]: Vec3): Vec3 {
  if (fieldType === 3) return [0, x * x, 0];
  return [alpha * x - beta * y, alpha * y + beta * x, alpha * z];
}

export function normalFlux(field: Field, point: Vec3, normal: Vec3) {
  const [fx, fy, fz] = fieldAt(field, point);
  return fx * normal[0] + fy * normal[1] + fz * normal[2];
}

// Exact trajectory of dP/dt = F(P), through the seed at t = 0.
export function streamlineAt({ fieldType, alpha, beta }: Field, [x, y, z]: Vec3, time: number): Vec3 {
  if (fieldType === 3) return [x, y + x * x * time, z];
  const scale = Math.exp(alpha * time);
  const cos = Math.cos(beta * time);
  const sin = Math.sin(beta * time);
  return [scale * (x * cos - y * sin), scale * (x * sin + y * cos), scale * z];
}

export function sampleModel(state: Record<string, number>, phaseRad: number) {
  const field = readField(state);
  const x = bounded(state.probeX, ...probeLimits.x, defaults.probeX);
  const radius = bounded(state.probeR, ...probeLimits.radius, defaults.probeR);
  const center: Vec3 = [x, 0, 0];
  const divergence = 3 * field.alpha;
  const angularSpeed = field.fieldType === 3 ? x : field.beta;
  const curlZ = 2 * angularSpeed;
  const phase = Number.isFinite(phaseRad) ? phaseRad : 0;
  return {
    field, center, radius, divergence, curlZ, angularSpeed, phase,
    showProbes: state.showProbes !== 0,
    flux: divergence * (4 * Math.PI / 3) * radius ** 3,
    // In shear, the linear curl averages to its value at the center of the symmetric disk.
    circulation: curlZ * Math.PI * radius ** 2,
    paddleAngle: angularSpeed * phase,
  };
}

export type CurlDivFrame = ReturnType<typeof sampleModel>;
