import type { Scene3dSpec } from "../../lib/assessment-ui-sdk/scene-3d-schema";

export const engineeringDepthScene: Scene3dSpec = {
  summary: "Dua balok buram saling berpotongan.",
  showAxes: false,
  objects: [
    { type: "box", center: [0, 0, 0], size: [6, 2, 2], color: "primary", label: "$h_A$" },
    { type: "box", center: [0, 0, 0], size: [2, 3, 6], color: "secondary" },
  ],
};

// Coordinates in the 520 × 330 viewBox at the default camera. Both rays meet both boxes.
// Distances are camera-space forward depths measured from the eye, one per box.
export const engineeringDepthProbes = [
  { x: 187, y: 154, depths: [28.336, 30.781], expected: "primary", svg: "secondary" },
  { x: 285, y: 180, depths: [29.301, 27.464], expected: "secondary", svg: "primary" },
] as const;
