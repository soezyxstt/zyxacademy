import type { KinematicsSimSpec } from "./engineering-sim-schema";

/** Planck takes density, while the authored model declares the body's total mass. */
export function kinematicsBodyDensity(body: KinematicsSimSpec["bodies"][number]): number {
  if (body.mass === 0) return 0;
  const area = body.shape === "box"
    ? (body.width ?? 1) * (body.height ?? 1)
    : Math.PI * body.radius * body.radius;
  const density = body.mass / area;
  if (!(area > 0) || !Number.isFinite(area) || !Number.isFinite(density)) {
    throw new Error("KINEMATICS_BODY_AREA_INVALID");
  }
  return density;
}
