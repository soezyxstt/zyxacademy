export const WR90 = {
  a: 0.02286,
  b: 0.01016,
  length: 0.12,
  c: 299_792_458,
  mu0: 4 * Math.PI * 1e-7,
  peakE: 100,
} as const;

export type Mode = 1 | 2;

export const cutoffGhz = (mode: Mode) => mode * WR90.c / (2 * WR90.a) / 1e9;
export const te01CutoffGhz = WR90.c / (2 * WR90.b) / 1e9;

export function solveMode(mode: Mode, frequencyGhz: number) {
  const cutoff = cutoffGhz(mode);
  const omega = 2 * Math.PI * frequencyGhz * 1e9;
  const k = omega / WR90.c;
  const kc = mode * Math.PI / WR90.a;
  // Factor k² - kc² and take the difference in frequency to retain precision near cutoff.
  const difference = (frequencyGhz - cutoff) * (2 * Math.PI * 1e9 / WR90.c) * (k + kc);
  const beta = Math.sqrt(Math.max(0, difference));
  const alpha = Math.sqrt(Math.max(0, -difference));

  return {
    mode, cutoff, kc, beta, alpha, omega,
    wavelengthM: beta > 0 ? 2 * Math.PI / beta : null,
    powerW: WR90.a * WR90.b * WR90.peakE ** 2 * beta / (4 * omega * WR90.mu0),
  };
}

export type WaveguideMode = ReturnType<typeof solveMode>;

/** Peak amplitude at an antinode relative to the input, with z measured from the launch plane in meters. */
export const envelopeRatio = ({ alpha }: WaveguideMode, z: number) => Math.exp(-alpha * z);

/** Instantaneous SI fields. x is measured from the side wall at x = 0, and z from the input plane. */
export function fieldsAt(wave: WaveguideMode, x: number, z: number, phaseRad: number) {
  const { alpha, beta, kc, omega } = wave;
  const phase = phaseRad - beta * z;
  const amplitude = WR90.peakE * envelopeRatio(wave, z);
  const transverse = Math.sin(kc * x);
  const ey = amplitude * transverse * Math.cos(phase);
  const quadrature = amplitude * Math.sin(phase) / (omega * WR90.mu0);
  return {
    ey,
    hx: beta > 0 ? -beta * ey / (omega * WR90.mu0) : -alpha * transverse * quadrature,
    hz: -kc * Math.cos(kc * x) * quadrature,
  };
}
