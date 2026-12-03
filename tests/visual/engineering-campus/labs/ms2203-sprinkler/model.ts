import { add, mul } from "../../../../../lib/assessment-ui-sdk/scene-3d-model";
import type { Vec3 } from "../../contract";

export const ARM_RADIUS = 0.30;
export const NOZZLE_DIAMETER = 0.010;
export const NOZZLE_AREA = Math.PI * NOZZLE_DIAMETER ** 2 / 4;
export const WATER_DENSITY = 1000;
export const GRAVITY = 9.81;
export const SCENE_UNITS_PER_METER = 5;
export const ROTOR_RADIUS = ARM_RADIUS * SCENE_UNITS_PER_METER;
export const ROTOR_HEIGHT = 1.54;

export function solveSprinkler(omega: number, flowM3s: number) {
  const relativeSpeed = flowM3s / (2 * NOZZLE_AREA);
  const armSpeed = omega * ARM_RADIUS;
  const absoluteTangentialSpeed = armSpeed - relativeSpeed;
  const momentumFluxPerJet = WATER_DENSITY * (flowM3s / 2) * absoluteTangentialSpeed;
  const holdingTorque = 2 * ARM_RADIUS * momentumFluxPerJet;

  return {
    omega,
    flowM3s,
    relativeSpeed,
    armSpeed,
    absoluteTangentialSpeed,
    holdingTorque,
    holdingPower: omega === 0 ? 0 : omega * holdingTorque,
    reversalOmega: relativeSpeed / ARM_RADIUS,
    netHorizontalForce: Math.abs(momentumFluxPerJet - momentumFluxPerJet),
  };
}

// Physical (x, y, z) maps to scene (x, z, -y), preserving x × y = z.
export const PHYSICAL_X: Vec3 = [1, 0, 0];
export const PHYSICAL_Y: Vec3 = [0, 0, -1];
export const PHYSICAL_Z: Vec3 = [0, 1, 0];

export function nozzlePose(angle: number) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const radial: Vec3 = [c, 0, -s];
  const tangent: Vec3 = [-s, 0, -c];
  return {
    radial,
    tangent,
    outlet: add(mul(radial, ROTOR_RADIUS), [0, ROTOR_HEIGHT, 0]),
  };
}

export function jetPosition(
  flow: ReturnType<typeof solveSprinkler>,
  angleNow: number,
  ageSec: number,
): Vec3 {
  const { outlet, tangent } = nozzlePose(angleNow - flow.omega * ageSec);
  const travel = flow.absoluteTangentialSpeed * ageSec * SCENE_UNITS_PER_METER;
  const fall = GRAVITY * ageSec ** 2 * SCENE_UNITS_PER_METER / 2;
  return add(add(outlet, mul(tangent, travel)), [0, -fall, 0]);
}
