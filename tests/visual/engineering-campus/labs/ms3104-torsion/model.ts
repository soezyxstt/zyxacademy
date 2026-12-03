import type { CylinderShape, SolidPrimitive, Vec2, Vec3 } from "../../contract";

export const J1 = 1;
export const SHAFT_LENGTH = 0.8;
export const TORSIONAL_STIFFNESS = 4;
export const SHAFT_RADIUS = 0.16;
export const SHAFT_START_X = -1.6;
export const SHAFT_END_X = 1.6;
export const INDEX_ANGLE = Math.PI / 4;

export const torsionDefaults = { mode: 1, jRatio: 2, probeS: 0.53, ampRad: 0.35 };
export const torsionSliders = {
  jRatio: { min: 0.5, max: 3, step: 0.25 },
  probeS: { min: 0, max: SHAFT_LENGTH, step: 0.01 },
  ampRad: { min: 0.1, max: 0.6, step: 0.05 },
} as const;

function boundedControl(state: Record<string, number>, id: keyof typeof torsionSliders) {
  const { min, max } = torsionSliders[id];
  const value = state[id];
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : torsionDefaults[id];
}

export function solveTorsion(state: Record<string, number>, phaseRad: number) {
  const elastic = (state.mode ?? torsionDefaults.mode) !== 0;
  const jRatio = boundedControl(state, "jRatio");
  const probeS = boundedControl(state, "probeS");
  const ampRad = boundedControl(state, "ampRad");
  const j2 = jRatio * J1;
  const omega = elastic ? Math.sqrt(TORSIONAL_STIFFNESS * (1 / J1 + 1 / j2)) : 0;
  const frequency = omega / (2 * Math.PI);
  const modeRatio = elastic ? -J1 / j2 : 1;
  const nodeS = elastic ? SHAFT_LENGTH * j2 / (J1 + j2) : null;
  const phase = Number.isFinite(phaseRad) ? phaseRad : 0;
  const theta1 = elastic ? ampRad * Math.cos(phase) : ampRad;
  const theta2 = modeRatio * theta1;
  const twist = theta2 - theta1;
  const thetaAt = (s: number) => theta1 + (s / SHAFT_LENGTH) * twist;

  return {
    elastic, jRatio, j2, probeS, ampRad, omega, frequency, modeRatio, nodeS,
    theta1, theta2, thetaAt, probeTheta: thetaAt(probeS),
    torque: TORSIONAL_STIFFNESS * twist,
  };
}

export type TorsionSolution = ReturnType<typeof solveTorsion>;

export const shaftX = (s: number) => SHAFT_START_X + (SHAFT_END_X - SHAFT_START_X) * (s / SHAFT_LENGTH);

/** Right-hand rotation around +X, measured from the painted index at rest. */
export function radialPoint(x: number, radius: number, theta: number): Vec3 {
  const angle = INDEX_ANGLE + theta;
  return [x, radius * Math.cos(angle), radius * Math.sin(angle)];
}

export function shaftStripe(solution: TorsionSolution, segments: number): Vec3[] {
  return Array.from({ length: segments + 1 }, (_, i) => {
    const s = (i / segments) * SHAFT_LENGTH;
    return radialPoint(shaftX(s), SHAFT_RADIUS + 0.008, solution.thetaAt(s));
  });
}

type Flywheel = { id: "j1" | "j2"; x: number; radius: number; width: number; theta: number };

export function flywheels(solution: TorsionSolution): Flywheel[] {
  // The inertia of geometrically similar, equal-density disks scales with length to the fifth power.
  const scale = solution.jRatio ** (1 / 5);
  return [
    { id: "j1", x: SHAFT_START_X, radius: 0.76, width: 0.28, theta: solution.theta1 },
    { id: "j2", x: SHAFT_END_X, radius: 0.76 * scale, width: 0.28 * scale, theta: solution.theta2 },
  ];
}

const bearingDepth = 0.28;
const bearingBore = 0.235;
export const bearingCenters = [-1.05, 1.05];
export const baseCenter: Vec3 = [0, -1.27, 0];
export const baseSize: Vec3 = [4.32, 0.18, 2.26];

const bearingSlot: Vec2[] = Array.from({ length: 25 }, (_, i) => {
  const angle = Math.PI / 4 - (3 * Math.PI / 2) * (i / 24);
  return [bearingBore * Math.cos(angle), bearingBore * Math.sin(angle)];
});

const bearingProfile: Vec2[] = [
  [-0.48, -1.01], [0.48, -1.01], [0.39, -0.22], [0.34, 0.20], [0.22, 0.34],
  [bearingSlot[0][0], 0.34], ...bearingSlot, [bearingSlot[24][0], 0.34],
  [-0.22, 0.34], [-0.34, 0.20], [-0.39, -0.22],
];

type CylinderDetail = Pick<CylinderShape, "radiusBottom" | "innerRadius" | "thetaStart" | "thetaLength" | "radialSegments">;

function axialCylinder(
  id: string,
  fromX: number,
  toX: number,
  radiusTop: number,
  material: SolidPrimitive["material"],
  detail: CylinderDetail = {},
): SolidPrimitive {
  return {
    id, kind: "cylinder", from: [fromX, 0, 0], to: [toX, 0, 0], radiusTop,
    material, castShadow: true, receiveShadow: true, ...detail,
  };
}

function wheelSolids({ id, x, radius, width, theta }: Flywheel): SolidPrimitive[] {
  const halfWidth = width / 2;
  const bevel = width * 0.09;
  const lip = radius * 0.97;
  const innerRim = radius * 0.8;
  const rim = { innerRadius: innerRim };
  const face = halfWidth * 0.48;
  const hub = radius * 0.38;
  const indexSolids: SolidPrimitive[] = [];

  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const angle = theta + i * Math.PI / 2;
      indexSolids.push({
        id: `${id}-index-${side}-${i}`,
        kind: "box",
        center: radialPoint(x + side * (face + 0.011), radius * 0.6, angle),
        size: [0.024, radius * 0.39, i === 0 ? 0.069 : 0.046],
        rotation: [INDEX_ANGLE + angle, 0, 0],
        material: i === 0 ? "accent" : "brass",
        castShadow: true,
        receiveShadow: true,
      });
      indexSolids.push({
        id: `${id}-hub-bolt-${side}-${i}`,
        kind: "cylinder",
        from: radialPoint(x + side * (halfWidth + 0.02), hub * 0.72, angle + Math.PI / 4),
        to: radialPoint(x + side * (halfWidth + 0.043), hub * 0.72, angle + Math.PI / 4),
        radiusTop: 0.026,
        radialSegments: 6,
        material: "darkSteel",
      });
    }
  }

  return [
    axialCylinder(`${id}-rim`, x - halfWidth + bevel, x + halfWidth - bevel, radius, "steel", rim),
    axialCylinder(`${id}-rim-left`, x - halfWidth, x - halfWidth + bevel, radius, "aluminum", { ...rim, radiusBottom: lip }),
    axialCylinder(`${id}-rim-right`, x + halfWidth - bevel, x + halfWidth, lip, "aluminum", { ...rim, radiusBottom: radius }),
    axialCylinder(`${id}-web`, x - face, x + face, innerRim, "darkSteel"),
    axialCylinder(`${id}-hub`, x - halfWidth - 0.026, x + halfWidth + 0.026, hub, "aluminum"),
    ...indexSolids,
  ];
}

function bearingSolids(x: number, i: number): SolidPrimitive[] {
  const id = `bearing-${i + 1}`;
  const left = x - bearingDepth / 2;
  const right = x + bearingDepth / 2;
  return [
    {
      id: `${id}-pedestal`, kind: "extrudedSlotRing", points2d: bearingProfile, depth: bearingDepth,
      position: [left, 0, 0], rotation: [0, Math.PI / 2, 0],
      material: "darkSteel", castShadow: true, receiveShadow: true,
    },
    {
      id: `${id}-foot`, kind: "box", center: [x, -1.095, 0], size: [0.56, 0.17, 1.33],
      material: "steel", castShadow: true, receiveShadow: true,
    },
    axialCylinder(`${id}-sleeve`, left - 0.033, right + 0.033, bearingBore, "brass", {
      innerRadius: SHAFT_RADIUS + 0.003, thetaStart: -Math.PI / 4, thetaLength: 3 * Math.PI / 2, radialSegments: 48,
    }),
    ...[-0.55, 0.55].map((z): SolidPrimitive => ({
      id: `${id}-anchor-${z}`, kind: "cylinder", from: [x, -1.01, z], to: [x, -0.964, z],
      radiusTop: 0.074, radialSegments: 6, material: "darkSteel", castShadow: true,
    })),
  ];
}

export function buildHardware(solution: TorsionSolution): SolidPrimitive[] {
  return [
    {
      id: "baseplate", kind: "box", center: baseCenter, size: baseSize,
      material: "darkSteel", castShadow: true, receiveShadow: true,
    },
    axialCylinder("shaft", SHAFT_START_X - 0.25, SHAFT_END_X + 0.25, SHAFT_RADIUS, "steel"),
    ...bearingCenters.flatMap(bearingSolids),
    ...flywheels(solution).flatMap(wheelSolids),
  ];
}
