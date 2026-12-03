import type { Vec3 } from "../../contract";

export const EPSILON_0 = 8.854187817e-12;
export const COULOMB_CONSTANT = 1 / (4 * Math.PI * EPSILON_0);
export const CHARGE_C = 2e-9;
export const HALF_SEPARATION = 0.8;
export const CHARGE_RADIUS = 0.145;

export const CENTER_RANGE = { min: -1.4, max: 1.4, step: 0.1 };
export const RADIUS_RANGE = { min: 0.35, max: 1.35, step: 0.05 };
export const defaults = { q2Sign: -1, gaussX: -0.8, gaussR: 0.6, showFieldLines: 1 };

type Charge = { x: number; q: number };
type Sphere = { x: number; radius: number };
type Charges = [Charge, Charge];
type Flux = { outward: number; inward: number; numerical: number; exact: number };

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const scale = ([x, y, z]: Vec3, s: number): Vec3 => [x * s, y * s, z * s];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

function sliderValue(value: number, range: { min: number; max: number }, fallback: number) {
  return Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, value)) : fallback;
}

export function pointCharges(q2Sign: number): Charges {
  return [{ x: -HALF_SEPARATION, q: CHARGE_C }, { x: HALF_SEPARATION, q: q2Sign === 1 ? CHARGE_C : -CHARGE_C }];
}

export function electricField([x, y, z]: Vec3, charges: Charges): Vec3 | null {
  const field: Vec3 = [0, 0, 0];
  const transverseSquared = y * y + z * z;
  for (const charge of charges) {
    const dx = x - charge.x;
    const distanceSquared = dx * dx + transverseSquared;
    if (distanceSquared === 0) return null;
    const coefficient = COULOMB_CONSTANT * charge.q / (distanceSquared * Math.sqrt(distanceSquared));
    field[0] += coefficient * dx;
    field[1] += coefficient * y;
    field[2] += coefficient * z;
  }
  return field;
}

export function electricPotential([x, y, z]: Vec3, charges: Charges) {
  return charges.reduce((potential, charge) => potential + COULOMB_CONSTANT * charge.q / Math.hypot(x - charge.x, y, z), 0);
}

export function surfacePoint(sphere: Sphere, normal: Vec3): Vec3 {
  return add([sphere.x, 0, 0], scale(normal, sphere.radius));
}

// Eight-point Gauss-Legendre quadrature on each polar angle interval.
const GAUSS_NODES = [0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363];
const GAUSS_WEIGHTS = [0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];

function surfaceQuadrature(sphere: Sphere, charges: Charges): Omit<Flux, "exact"> {
  // Axial symmetry integrates azimuth exactly. Each weighted sample has area 2πR² sin(θ) dθ.
  const polarIntervals = 128;
  const halfStep = Math.PI / (2 * polarIntervals);
  const areaScale = 2 * Math.PI * sphere.radius ** 2 * halfStep;
  let outward = 0;
  let inward = 0;
  for (let i = 0; i < polarIntervals; i++) {
    const midpoint = (2 * i + 1) * halfStep;
    for (const [j, node] of GAUSS_NODES.entries()) {
      for (const direction of [-1, 1]) {
        const theta = midpoint + direction * node * halfStep;
        const sinTheta = Math.sin(theta);
        const normal: Vec3 = [Math.cos(theta), sinTheta, 0];
        const field = electricField(surfacePoint(sphere, normal), charges)!;
        const contribution = dot(field, normal) * areaScale * sinTheta * GAUSS_WEIGHTS[j];
        if (contribution > 0) outward += contribution;
        else inward += contribution;
      }
    }
  }
  return { outward, inward, numerical: outward + inward };
}

export function solveGauss(state: Record<string, number>) {
  const charges = pointCharges(state.q2Sign);
  const sphere = {
    x: sliderValue(state.gaussX, CENTER_RANGE, defaults.gaussX),
    radius: sliderValue(state.gaussR, RADIUS_RANGE, defaults.gaussR),
  };
  const contactTolerance = 16 * Number.EPSILON;
  const gaps = charges.map((charge) => Math.abs(charge.x - sphere.x) - sphere.radius);
  const enclosedCharge = charges.reduce((sum, charge, i) => sum + (gaps[i] < -contactTolerance ? charge.q : 0), 0);
  const onSurface = gaps.some((gap) => Math.abs(gap) <= contactTolerance);
  const flux: Flux | null = onSurface
    ? null
    : { exact: enclosedCharge / EPSILON_0, ...surfaceQuadrature(sphere, charges) };
  return { charges, sphere, enclosedCharge, flux, showFieldLines: (state.showFieldLines ?? defaults.showFieldLines) === 1 };
}

export type GaussSolution = ReturnType<typeof solveGauss>;

function fieldDirection(point: Vec3, charges: Charges): Vec3 {
  const field = electricField(point, charges);
  const magnitude = field ? Math.hypot(...field) : 0;
  return field && magnitude > 1e-10 ? scale(field, 1 / magnitude) : [0, 0, 0];
}

function rk4Step(point: Vec3, step: number, charges: Charges): Vec3 {
  const k1 = fieldDirection(point, charges);
  const k2 = fieldDirection(add(point, scale(k1, step / 2)), charges);
  const k3 = fieldDirection(add(point, scale(k2, step / 2)), charges);
  const k4 = fieldDirection(add(point, scale(k3, step)), charges);
  return add(point, scale(add(add(k1, k4), scale(add(k2, k3), 2)), step / 6));
}

export const FIELD_LINE_LIMIT = 2.72;

export function traceFieldLine(charges: Charges, source: Charge, theta: number, azimuth: number): Vec3[] {
  const seedDirection: Vec3 = [
    Math.cos(theta), Math.sin(theta) * Math.cos(azimuth), Math.sin(theta) * Math.sin(azimuth),
  ];
  const seed = add([source.x, 0, 0], scale(seedDirection, CHARGE_RADIUS));
  const points = [seed];
  const sink = charges.find((charge) => charge.q < 0);
  for (let i = 0; i < 450; i++) {
    const point = points[points.length - 1];
    const nearestCharge = Math.min(...charges.map((charge) => Math.hypot(point[0] - charge.x, point[1], point[2])));
    const next = rk4Step(point, Math.min(0.05, nearestCharge * 0.16), charges);
    if (Math.hypot(...next) > FIELD_LINE_LIMIT || Math.hypot(...add(next, scale(point, -1))) < 1e-8) break;
    if (sink) {
      const offset = add(next, [-sink.x, 0, 0]);
      const distance = Math.hypot(...offset);
      if (distance <= CHARGE_RADIUS) {
        points.push(add([sink.x, 0, 0], scale(offset, CHARGE_RADIUS / distance)));
        break;
      }
    }
    points.push(next);
  }
  return points;
}
