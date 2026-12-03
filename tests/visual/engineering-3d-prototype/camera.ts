import type { SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { dot, sub, type Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import { SCENE_HEIGHT, SCENE_WIDTH, type SceneCamera } from "../../../lib/assessment-ui-sdk/scene-3d-projection";

// The SVG projector uses a +depth viewing direction and fits the same model bounds.
export function fitCamera(frame: SceneFrame, camera: SceneCamera) {
  const points = [...frame.fit, ...frame.marks.flatMap(mark => {
    if (mark.kind === "text") return [];
    if (mark.kind !== "ball") return mark.points;
    const { center, radius } = mark;
    return [
      center.map(value => value - radius) as Vec3,
      center.map(value => value + radius) as Vec3,
    ];
  })];
  const minimum = [0, 1, 2].map(axis => Math.min(...points.map(point => point[axis])));
  const maximum = [0, 1, 2].map(axis => Math.max(...points.map(point => point[axis])));
  for (let axis = 0; axis < 3; axis++) {
    const padding = (maximum[axis] - minimum[axis]) * 0.22;
    if (minimum[axis] > 0 && minimum[axis] <= padding) minimum[axis] = 0;
    if (maximum[axis] < 0 && -maximum[axis] <= padding) maximum[axis] = 0;
  }
  const center = minimum.map((value, axis) => (value + maximum[axis]) / 2) as Vec3;
  const extent = Math.max(...maximum.map((value, axis) => value - minimum[axis]), 1e-4);
  const distance = extent * 5;
  const { yaw, pitch, zoom } = camera;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const right: Vec3 = [cy, 0, -sy];
  const up: Vec3 = [-sy * sp, cp, -cy * sp];
  const forward: Vec3 = [sy * cp, sp, cy * cp];
  const projectToCamera = (point: Vec3) => {
    const delta = sub(point, center);
    return { x: dot(right, delta), y: dot(up, delta), w: 1 + dot(forward, delta) / distance };
  };
  let halfWidth = extent / 4;
  let halfHeight = extent / 6;
  for (const point of points) {
    const { x, y, w } = projectToCamera(point);
    halfWidth = Math.max(halfWidth, Math.abs(x) / w);
    halfHeight = Math.max(halfHeight, Math.abs(y) / w);
  }
  for (const mark of frame.marks) {
    if (mark.kind !== "ball" || mark.dot) continue;
    const { x, y, w } = projectToCamera(mark.center);
    halfWidth = Math.max(halfWidth, (Math.abs(x) + mark.radius) / w);
    halfHeight = Math.max(halfHeight, (Math.abs(y) + mark.radius) / w);
  }
  const scale = zoom * Math.min(SCENE_WIDTH * 0.36 / halfWidth, SCENE_HEIGHT * 0.35 / halfHeight);
  const project = (point: Vec3) => {
    const { x, y, w } = projectToCamera(point);
    return { x: SCENE_WIDTH / 2 + x * scale / w, y: SCENE_HEIGHT / 2 - y * scale / w };
  };
  return { center, right, up, forward, distance, scale, project };
}
