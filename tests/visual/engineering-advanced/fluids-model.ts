import { add, mul, type Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";

export const FLUID_STRAIN = 0.28;
export const FLUID_SPIN = 0.9;
export const FLUID_DRIFT = 0.4;
export const FLUID_SECTION_Z = 0.8;
export const FLUID_DURATION = 5;
export const FLUID_STEP = 0.05;
export const FLUID_SEED: Vec3 = [0.45, -0.35, -0.6];

export type FluidSample = { elapsed: number; position: Vec3 };
export type FluidTrace = { samples: FluidSample[]; phase: number; frozen: boolean };

/**
 * Coupled rotating strain and axial drift, in m/s. In coordinates rotating
 * about z at FLUID_SPIN, the relative velocity is (k*z, 0, U+k*x).
 * Each global component is independent of its own coordinate, so divergence is zero.
 */
export function fluidVelocity(time: number, [x, y, z]: Vec3): Vec3 {
  const angle = FLUID_SPIN * time;
  const c = Math.cos(angle), s = Math.sin(angle);
  return [
    -FLUID_SPIN * y + FLUID_STRAIN * z * c,
    FLUID_SPIN * x + FLUID_STRAIN * z * s,
    FLUID_DRIFT + FLUID_STRAIN * (x * c + y * s),
  ];
}

function rk4(phase: number, sample: FluidSample, step: number, frozen: boolean): FluidSample {
  const { position, elapsed } = sample;
  const velocity = (offset: number, point: Vec3) =>
    fluidVelocity(frozen ? phase : phase + elapsed + offset, point);
  const half = step / 2;
  const k1 = velocity(0, position);
  const k2 = velocity(half, add(position, mul(k1, half)));
  const k3 = velocity(half, add(position, mul(k2, half)));
  const k4 = velocity(step, add(position, mul(k3, step)));
  return {
    elapsed: elapsed + step,
    position: add(position, mul(add(add(k1, k4), mul(add(k2, k3), 2)), step / 6)),
  };
}

export function traceFluid(
  seed: Vec3, phase: number, duration = FLUID_DURATION, step = FLUID_STEP, frozen = false,
): FluidTrace {
  if (!Number.isFinite(duration) || duration < 0 || duration > FLUID_DURATION
    || !Number.isFinite(step) || step <= 0 || duration / step > 2000) {
    throw new Error("Fluid trajectory exceeds the lab integration bounds");
  }
  const samples: FluidSample[] = [{ elapsed: 0, position: seed }];
  const count = Math.ceil(duration / step);
  for (let i = 1; i <= count; i++) {
    const previous = samples[i - 1];
    const target = i * duration / count;
    samples.push(rk4(phase, previous, target - previous.elapsed, frozen));
  }
  return { phase, frozen, samples };
}

export function fluidSample(trace: FluidTrace, elapsed: number): FluidSample {
  const next = trace.samples.findIndex(sample => sample.elapsed >= elapsed);
  if (next < 0) return trace.samples.at(-1)!;
  if (next === 0 || trace.samples[next].elapsed === elapsed) return trace.samples[next];
  const previous = trace.samples[next - 1];
  return rk4(trace.phase, previous, elapsed - previous.elapsed, trace.frozen);
}

export function fluidCrossing(trace: FluidTrace, section = FLUID_SECTION_Z): FluidSample | null {
  const index = trace.samples.findIndex((sample, i, samples) =>
    i > 0 && samples[i - 1].position[2] < section && sample.position[2] >= section);
  if (index < 0) return null;
  const start = trace.samples[index - 1];
  let below = start.elapsed, above = trace.samples[index].elapsed;
  for (let i = 0; i < 30; i++) {
    const mid = (below + above) / 2;
    if (rk4(trace.phase, start, mid - start.elapsed, trace.frozen).position[2] < section) below = mid;
    else above = mid;
  }
  return rk4(trace.phase, start, above - start.elapsed, trace.frozen);
}

/**
 * Independent check for a moving particle. Rotate into the moving frame and
 * shift its x-coordinate by U/k. The x-z system then has eigenvalues +k and -k.
 */
export function exactFluidPosition([x, y, z]: Vec3, phase: number, elapsed: number): Vec3 {
  const initialAngle = FLUID_SPIN * phase;
  const shiftedX = x * Math.cos(initialAngle) + y * Math.sin(initialAngle) + FLUID_DRIFT / FLUID_STRAIN;
  const localY = -x * Math.sin(initialAngle) + y * Math.cos(initialAngle);
  const rate = FLUID_STRAIN * elapsed;
  const localX = shiftedX * Math.cosh(rate) + z * Math.sinh(rate) - FLUID_DRIFT / FLUID_STRAIN;
  const angle = FLUID_SPIN * (phase + elapsed);
  return [
    localX * Math.cos(angle) - localY * Math.sin(angle),
    localX * Math.sin(angle) + localY * Math.cos(angle),
    shiftedX * Math.sinh(rate) + z * Math.cosh(rate),
  ];
}
