import type { Scene3dSpec } from "../../../lib/assessment-ui-sdk/scene-3d-schema";
import {
  FLUID_DRIFT, FLUID_DURATION, FLUID_SECTION_Z, FLUID_SEED, FLUID_SPIN, FLUID_STRAIN,
} from "./fluids-model";

// The existing scene grammar can prescribe the already-solved trajectory.
// Its animation uses these explicit coordinates, with no velocity integration.
const phase = 1.5;
const [startX, startY, startZ] = FLUID_SEED;
const initialAngle = FLUID_SPIN * phase;
const axialShift = (FLUID_DRIFT / FLUID_STRAIN).toPrecision(15);
const localStartX = (startX * Math.cos(initialAngle) + startY * Math.sin(initialAngle) + Number(axialShift)).toPrecision(15);
const localStartY = (-startX * Math.sin(initialAngle) + startY * Math.cos(initialAngle)).toPrecision(15);
const argument = `${FLUID_STRAIN}*t`;
const cosh = `((exp(${argument})+exp(-${argument}))/2)`;
const sinh = `((exp(${argument})-exp(-${argument}))/2)`;
const localX = `(${localStartX}*${cosh}+(${startZ})*${sinh}-${axialShift})`;
const spin = `${FLUID_SPIN}*(t+${phase})`;
const x = `${localX}*cos(${spin})-(${localStartY})*sin(${spin})`;
const y = `${localX}*sin(${spin})+(${localStartY})*cos(${spin})`;
const z = `${localStartX}*${sinh}+(${startZ})*${cosh}`;

export const prescribedFluidScene: Scene3dSpec = {
  summary: "Lintasan partikel ditulis sebagai rumus posisi untuk pelepasan pada fase 1,5 s.",
  animation: { min: 0, max: FLUID_DURATION, durationSec: FLUID_DURATION },
  showAxes: true,
  view2d: { plane: "xz", title: "Proyeksi xz lintasan yang diketahui" },
  points: [{ position: FLUID_SEED, label: "$P(0)$" }],
  spheres: [{ position: [x, y, z], radius: 0.052, trail: true, label: "$P$" }],
  segments: [
    { from: [-0.88, -0.88, FLUID_SECTION_Z], to: [0.88, -0.88, FLUID_SECTION_Z], color: "muted" },
    { from: [0.88, -0.88, FLUID_SECTION_Z], to: [0.88, 0.88, FLUID_SECTION_Z], color: "muted" },
    { from: [0.88, 0.88, FLUID_SECTION_Z], to: [-0.88, 0.88, FLUID_SECTION_Z], color: "muted" },
    { from: [-0.88, 0.88, FLUID_SECTION_Z], to: [-0.88, -0.88, FLUID_SECTION_Z], color: "muted" },
  ],
  readouts: [
    { label: "Posisi x", expression: x, format: "decimal", digits: 3, unit: "m" },
    { label: "Posisi y", expression: y, format: "decimal", digits: 3, unit: "m" },
    { label: "Posisi z", expression: z, format: "decimal", digits: 3, unit: "m" },
  ],
};
