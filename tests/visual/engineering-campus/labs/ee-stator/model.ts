import type { Vec3 } from "../../contract";

export const TAU = 2 * Math.PI;
export const PEAK_CURRENT_A = 2;
export const AIR_GAP_TESLA_PER_AMP = 0.05;
export const PEAK_FIELD_T = 0.15; // 3/2 × k_B × I_p
export const PHASE_AXES = [0, TAU / 3, -TAU / 3] as const;

export const fixtureMm = { statorOuter: 140, statorBore: 80, rotor: 78, stack: 75 };
export const statorDefaults = { sequence: 1, poles: 2, freqHz: 50, phaseDeg: 0, showPhaseVectors: 1 };

export type Sequence = 1 | -1;
type PoleCount = 2 | 4;

export function phaseCurrents(phaseRad: number, sequence: Sequence) {
  return PHASE_AXES.map((axis) => PEAK_CURRENT_A * Math.cos(phaseRad - sequence * axis));
}

export function radial(radius: number, angle: number, z = 0): Vec3 {
  return [radius * Math.cos(angle), radius * Math.sin(angle), z];
}

function wrapAngle(angle: number) {
  const remainder = angle % TAU;
  return remainder < 0 ? (remainder + TAU) % TAU : remainder || 0;
}

export function sampleStatorModel(state: Record<string, number>, phaseRad: number) {
  const sequence: Sequence = state.sequence === -1 ? -1 : 1;
  const poles: PoleCount = state.poles === 4 ? 4 : 2;
  const freqHz = Number.isFinite(state.freqHz) ? Math.min(60, Math.max(25, state.freqHz)) : statorDefaults.freqHz;
  const phaseDeg = state.phaseDeg ?? statorDefaults.phaseDeg;
  const psi = (Number.isFinite(phaseRad) ? phaseRad : 0) + (Number.isFinite(phaseDeg) ? phaseDeg * Math.PI / 180 : 0);
  const polePairs = poles / 2;
  const electricalAngle = wrapAngle(psi);
  const mechanicalAngle = wrapAngle(sequence * psi / polePairs);
  return {
    sequence, poles, freqHz, psi, polePairs, electricalAngle, mechanicalAngle,
    currents: phaseCurrents(psi, sequence),
    elapsedMs: psi / (TAU * freqHz) * 1000,
    synchronousRpm: 120 * freqHz / poles,
    showPhaseVectors: state.showPhaseVectors !== 0,
    resultant: poles === 2 ? radial(PEAK_FIELD_T, mechanicalAngle) : undefined,
  };
}

export type StatorFrame = ReturnType<typeof sampleStatorModel>;

export function phaseAirGapFields(phi: number, { polePairs, currents }: StatorFrame) {
  return PHASE_AXES.map((axis, phase) => AIR_GAP_TESLA_PER_AMP * currents[phase] * Math.cos(polePairs * phi - axis));
}

export function airGapField(phi: number, { polePairs, sequence, psi }: StatorFrame) {
  return PEAK_FIELD_T * Math.cos(polePairs * phi - sequence * psi);
}

export function rotorPoles({ poles, mechanicalAngle }: StatorFrame) {
  return Array.from({ length: poles }, (_, index) => ({
    angle: mechanicalAngle + TAU * index / poles,
    north: index % 2 === 0,
  }));
}
