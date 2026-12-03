export const SOUND_SPEED = 340;
export const TAU = 2 * Math.PI;
const WAVEFRONT_COUNT = 8;

export const dopplerSliders = {
  mach: { min: 0, max: 1.5, step: 0.05 },
  freq0: { min: 200, max: 1000, step: 20 },
};

export const dopplerDefaults = { mach: 0.5, freq0: 440, cutaway: 1, showMachCone: 1 };

function sliderValue(state: Record<string, number>, key: keyof typeof dopplerSliders) {
  const { min, max } = dopplerSliders[key];
  const value = state[key];
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : dopplerDefaults[key];
}

/** The angle is measured from +x to the ray at emission. */
export function observedFrequency(freq0: number, mach: number, theta: number) {
  const separation = 1 - mach * Math.cos(theta);
  return separation > 0 ? freq0 / separation : null;
}

/** Tangency circle of a front with the cone, in the same length units as radius. */
export function machConeTangent(mach: number, radius: number) {
  return {
    axialOffset: radius * (mach - 1 / mach),
    radialDistance: radius * Math.sqrt(1 - 1 / (mach * mach)),
  };
}

export function solveDoppler(state: Record<string, number>, phaseRad = 0) {
  const mach = sliderValue(state, "mach");
  const freq0 = sliderValue(state, "freq0");
  const sourceSpeed = mach * SOUND_SPEED;
  const lambda0 = SOUND_SPEED / freq0;
  const forwardFrequency = observedFrequency(freq0, mach, 0);
  const rearFrequency = freq0 / (1 + mach);
  const forwardWavelength = mach <= 1 ? lambda0 * (1 - mach) : null;
  const rearWavelength = lambda0 * (1 + mach);
  const machAngleRad = mach >= 1 ? Math.asin(1 / mach) : null;

  // One playback cycle spans one emission period. The receivers stay fixed
  // while the emitter crosses the visible segment of its trajectory.
  const phase = Number.isFinite(phaseRad) ? ((phaseRad % TAU) + TAU) % TAU / TAU : 0;
  const sourceX = sourceSpeed * (phase - 0.5) / freq0;
  const wavefronts = Array.from({ length: WAVEFRONT_COUNT }, (_, index) => {
    const agePeriods = index + phase;
    const ageSeconds = agePeriods / freq0;
    return {
      index, agePeriods, ageSeconds,
      centerX: sourceX - sourceSpeed * ageSeconds,
      radius: SOUND_SPEED * ageSeconds,
    };
  });

  const historyRadius = WAVEFRONT_COUNT * lambda0;
  // Use one uniform spatial scale in each frame to keep the history in view.
  const sceneScale = Math.min(0.9, 5.6 / historyRadius, 10.5 / (historyRadius * (1 + mach)));

  return {
    mach, freq0, sourceSpeed, lambda0, forwardFrequency, rearFrequency, forwardWavelength, rearWavelength,
    machAngleRad, sourceX, wavefronts, historyRadius, sceneScale,
    cutaway: (state.cutaway ?? dopplerDefaults.cutaway) !== 0,
    showMachCone: (state.showMachCone ?? dopplerDefaults.showMachCone) !== 0,
  };
}

export type DopplerSolution = ReturnType<typeof solveDoppler>;
