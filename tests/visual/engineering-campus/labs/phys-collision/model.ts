import {
  add, clamp, cross, dot, kineticEnergy, mul, norm, sub, type CollisionBody, type Vec3,
} from "../../../../../lib/assessment-ui-sdk/scene-3d-model";

export const COLLISION_TIME_SEC = 1;
export const DURATION_SEC = 2;
export const TILT_RAD = Math.PI / 6;
export const TRANSVERSE_AXIS: Vec3 = [0, Math.cos(TILT_RAD), Math.sin(TILT_RAD)];

const FULL_TURN = 2 * Math.PI;
const RADIUS_M = 0.28;
const MASS_1_KG = 2;
const SPEED_1_MPS = 4;

export const collisionDefaults = { restitution: 1, mass2: 2, impactFrac: 0.5, timeSec: 1.35 };
export const collisionSliders = {
  restitution: { min: 0, max: 1, step: 0.05 },
  mass2: { min: 1, max: 6, step: 0.5 },
  impactFrac: { min: 0, max: 0.85, step: 0.05 },
  timeSec: { min: 0, max: DURATION_SEC, step: 0.05 },
};

function boundedControl(state: Record<string, number>, id: keyof typeof collisionSliders) {
  const value = state[id];
  const { min, max } = collisionSliders[id];
  return Number.isFinite(value) ? clamp(value, min, max) : collisionDefaults[id];
}

export function collisionTime(state: Record<string, number>, phaseRad: number) {
  const start = boundedControl(state, "timeSec");
  if (!Number.isFinite(phaseRad) || phaseRad === 0) return start;
  const time = start + phaseRad * DURATION_SEC / FULL_TURN;
  return ((time % DURATION_SEC) + DURATION_SEC) % DURATION_SEC;
}

function momentum(body: CollisionBody) {
  return mul(body.velocity, body.mass);
}

export function solveCollision(state: Record<string, number>) {
  const restitution = boundedControl(state, "restitution");
  const mass2 = boundedControl(state, "mass2");
  const impactFrac = boundedControl(state, "impactFrac");
  const impactParameter = 2 * RADIUS_M * impactFrac;
  const normal = add([Math.sqrt(1 - impactFrac ** 2), 0, 0], mul(TRANSVERSE_AXIS, impactFrac));
  const contact1: Vec3 = [0, 0, 0];
  const contact2 = add(contact1, mul(normal, 2 * RADIUS_M));
  const velocity1: Vec3 = [SPEED_1_MPS, 0, 0];
  const velocity2: Vec3 = [0, 0, 0];
  const incoming: [CollisionBody, CollisionBody] = [
    {
      position: sub(contact1, mul(velocity1, COLLISION_TIME_SEC)), velocity: velocity1,
      mass: MASS_1_KG, radius: RADIUS_M, color: "primary", label: "Bola 1",
    },
    { position: contact2, velocity: velocity2, mass: mass2, radius: RADIUS_M, color: "warning", label: "Bola 2" },
  ];

  const normalApproachSpeed = dot(sub(velocity1, velocity2), normal);
  const reducedMass = 1 / (1 / MASS_1_KG + 1 / mass2);
  const impulse = (1 + restitution) * reducedMass * normalApproachSpeed;
  const impulseVector = mul(normal, impulse);
  const outgoing1 = sub(velocity1, mul(impulseVector, 1 / MASS_1_KG));
  const outgoing2 = add(velocity2, mul(impulseVector, 1 / mass2));
  const outgoing: [CollisionBody, CollisionBody] = [
    { ...incoming[0], position: contact1, velocity: outgoing1 },
    { ...incoming[1], position: contact2, velocity: outgoing2 },
  ];

  const momentumInitial = add(momentum(incoming[0]), momentum(incoming[1]));
  const momentumFinal = add(momentum(outgoing[0]), momentum(outgoing[1]));
  const energyInitial = kineticEnergy(incoming);
  const energyFinal = kineticEnergy(outgoing);
  const energyLost = 0.5 * reducedMass * (1 - restitution ** 2) * normalApproachSpeed ** 2;
  const scatteringAngle = Math.min(norm(outgoing1), norm(outgoing2)) > 1e-12
    ? Math.atan2(norm(cross(outgoing1, outgoing2)), dot(outgoing1, outgoing2))
    : null;

  function bodiesAt(time: number) {
    const beforeImpact = time < COLLISION_TIME_SEC;
    const bodies = beforeImpact ? incoming : outgoing;
    const elapsed = beforeImpact ? time : time - COLLISION_TIME_SEC;
    return bodies.map(body => ({ ...body, position: add(body.position, mul(body.velocity, elapsed)) }));
  }

  function centerOfMassAt(time: number) {
    const [a, b] = bodiesAt(time);
    return mul(add(mul(a.position, a.mass), mul(b.position, b.mass)), 1 / (a.mass + b.mass));
  }

  return {
    restitution, impactParameter, normal, contactPoint: add(contact1, mul(normal, RADIUS_M)),
    incoming, outgoing, normalApproachSpeed, impulse, momentumInitial, momentumFinal,
    energyInitial, energyFinal, energyLost, scatteringAngle, bodiesAt, centerOfMassAt,
  };
}

export type CollisionSolution = ReturnType<typeof solveCollision>;
