import type { SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import type { SceneCamera } from "../../../lib/assessment-ui-sdk/scene-3d-projection";

export type Values = Record<string, number>;
type ControlIdentity = { id: string; label: string; initial: number };
export type Control = ControlIdentity & (
  | { min: number; max: number; step: number; unit?: string }
  | { choices: { value: number; label: string }[] }
);
export type Reading = { label: string; value: string };

export type AdvancedLab = {
  id: string;
  title: string;
  prompt: string;
  locale?: "en" | "id";
  model?: string;
  legend?: { label: string; color: string }[];
  camera: SceneCamera;
  controls: Control[];
  frame(values: Values): SceneFrame;
  readouts(values: Values): Reading[];
  challenge: {
    question: string;
    choices: { id: string; label: string }[];
    correct: string;
    explanation: string;
  };
  source?: { label: string; url: string };
};

export function initialValues(lab: AdvancedLab): Values {
  return Object.fromEntries(lab.controls.map(control => [control.id, control.initial]));
}
