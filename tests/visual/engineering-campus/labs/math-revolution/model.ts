import { revolutionSlices, type Revolution } from "../../../../../lib/assessment-ui-sdk/scene-3d-model";

export const revolutionDefaults = { method: 1, partitions: 8, activeSlice: 4, cutawayDeg: 270 };
export const revolutionSliders = {
  partitions: { min: 4, max: 24, step: 1 },
  activeSlice: { min: 1, max: 24, step: 1 },
  cutawayDeg: { min: 180, max: 360, step: 15 },
} as const;

export const revolutionMethods = [
  { value: 0, label: "Cakram / disk (sumbu x)", method: "disk", axis: "x", sampleRule: "right", exactFactor: 8, exactTex: "8\\pi" },
  { value: 1, label: "Cincin / washer (sumbu x)", method: "washer", axis: "x", sampleRule: "midpoint", exactFactor: 8 / 3, exactTex: "\\frac{8\\pi}{3}" },
  { value: 2, label: "Kulit tabung / shell (sumbu y)", method: "shell", axis: "y", sampleRule: "midpoint", exactFactor: 64 / 15, exactTex: "\\frac{64\\pi}{15}" },
] as const;

export const domainEnd = 4;
export const outerProfile = Math.sqrt;
export const innerProfile = (x: number) => x / 2;

function sliderValue(state: Record<string, number>, key: keyof typeof revolutionSliders) {
  const { min, max, step } = revolutionSliders[key];
  const value = state[key];
  if (!Number.isFinite(value)) return revolutionDefaults[key];
  return Math.min(max, Math.max(min, min + Math.round((value - min) / step) * step));
}

export function solveRevolution(state: Record<string, number>) {
  const method = revolutionMethods.find(method => method.value === state.method) ?? revolutionMethods[1];
  const partitions = sliderValue(state, "partitions");
  const activeSlice = Math.min(partitions, sliderValue(state, "activeSlice"));
  const cutawayDeg = sliderValue(state, "cutawayDeg");
  const inner = method.method === "disk" ? () => 0 : innerProfile;
  const revolution: Revolution = {
    axis: method.axis,
    method: method.method,
    range: [0, domainEnd],
    slices: partitions,
    dynamicSlices: false,
    sampleRule: method.sampleRule,
    evaluate: x => [inner(x), outerProfile(x)],
  };
  const slices = revolutionSlices(revolution);
  const exactVolume = Math.PI * method.exactFactor;
  const riemannVolume = slices.reduce((volume, slice) => volume + slice.volume, 0);
  return {
    method, partitions, activeSlice, cutawayDeg, inner, slices, exactVolume, riemannVolume,
    slice: slices[activeSlice - 1],
    dx: domainEnd / partitions,
    absoluteError: Math.abs(exactVolume - riemannVolume),
  };
}

export type RevolutionSolution = ReturnType<typeof solveRevolution>;
