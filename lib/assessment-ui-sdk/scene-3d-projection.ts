import type { Mark, Paint, SceneFrame, ScenePlane, SceneView } from "./scene-3d-geometry";
import { add, clamp, cross, dot, sub, unit, type Vec3 } from "./scene-3d-model";

export const SCENE_WIDTH = 520;
export const SCENE_HEIGHT = 330;
export const SCENE_LABEL_TOP_OFFSET = 14;
export const DEFAULT_SCENE_CAMERA = { yaw: 0.65, pitch: -0.48, zoom: 1 };
export type SceneCamera = typeof DEFAULT_SCENE_CAMERA;

type Pixel = { x: number; y: number; depth: number };
type Polyline = { kind: "line"; points: string; paint: Paint; width: number; opacity?: number; dashed?: boolean; arrow?: string };
type Projected =
  | { kind: "face"; points: string; paint: Paint; opacity?: number; wire?: boolean; light: number }
  | { kind: "ball"; x: number; y: number; radius: number; paint: Paint; opacity?: number; shaded: boolean }
  | Polyline;
type ProjectedLabel = { x: number; y: number; label: string; paint: Paint; axis?: boolean };
const labelOffsets = [
  [0, 0], [0, -23], [0, 23], [-38, -23], [38, -23], [-38, 23], [38, 23],
  [0, -46], [0, 46], [-68, 0], [68, 0], [-68, -46], [68, -46], [-68, 46], [68, 46],
] as const;

function placeSceneLabels(labels: ProjectedLabel[], flat: boolean) {
  const placed: (ProjectedLabel & { width: number; height: number })[] = [];
  const seen = new Set<string>();
  for (const label of labels) {
    if (!Number.isFinite(label.x) || !Number.isFinite(label.y)
      || label.x < 0 || label.x > SCENE_WIDTH || label.y < 0 || label.y > SCENE_HEIGHT) continue;
    if (flat) {
      // The same coordinate precision is used for rendered geometry.
      const key = JSON.stringify([label.label, svgNumber(label.x), svgNumber(label.y)]);
      if (seen.has(key)) continue;
      seen.add(key);
    }
    const width = Math.min(label.axis ? 95 : 122, label.label.length * 8 + 14);
    const height = !label.axis && label.label.length > 13 ? 34 : 20;
    for (const [dx, dy] of labelOffsets) {
      const x = svgNumber(clamp(label.x + dx, width / 2 + 3, SCENE_WIDTH - width / 2 - 3));
      const y = svgNumber(clamp(label.y + dy, SCENE_LABEL_TOP_OFFSET + 3, SCENE_HEIGHT + SCENE_LABEL_TOP_OFFSET - height - 2));
      const top = y - SCENE_LABEL_TOP_OFFSET;
      const bottom = top + height;
      const overlaps = placed.some(other => {
        const otherTop = other.y - SCENE_LABEL_TOP_OFFSET;
        const otherBottom = otherTop + other.height;
        return Math.abs(other.x - x) < (other.width + width) / 2 + 3
          && top < otherBottom + 2 && otherTop < bottom + 2;
      });
      if (overlaps) continue;
      placed.push({ ...label, x, y, width, height });
      break;
    }
  }
  return placed;
}
const svgNumber = (n: number) => Number(n.toFixed(2));
const coordinate = (p: Pixel) => `${svgNumber(p.x)},${svgNumber(p.y)}`;

const temperatureColor = (fraction: number) => {
  // The neutral midpoint lets two temperatures remain distinguishable in grayscale.
  const stop = fraction < 0.5 ? ["#2275b5", "#f4d8a0", fraction * 2] as const : ["#f4d8a0", "#b52a2d", 2 * fraction - 1] as const;
  return `color-mix(in srgb, ${stop[0]} ${svgNumber((1 - stop[2]) * 100)}%, ${stop[1]})`;
};
const uiColors = {
  foreground: "var(--foreground)", muted: "var(--muted-foreground)",
  primary: "var(--brand-primary)", secondary: "var(--color-brand-secondary)",
  success: "var(--color-status-success)", error: "var(--color-status-error)", warning: "var(--color-status-warning)",
};
const inkColors = {
  foreground: "#1f2937", muted: "#697a89", primary: "#17658b", secondary: "#ad5618",
  success: "#246d50", error: "#a83831", warning: "#87630f",
};
export const scenePaint = (paint: Paint, print = false) =>
  typeof paint === "object" ? temperatureColor(paint.temperature) : (print ? inkColors : uiColors)[paint];
export const shadeScenePaint = (paint: Paint, light: number, print = false) => {
  const color = scenePaint(paint, print);
  const tone = light < 0 ? (print ? "#152330" : "var(--color-black-1, black)") : (print ? "#fff" : "var(--color-white, white)");
  return Math.abs(light) > 0.01 ? `color-mix(in srgb, ${color}, ${tone} ${Math.round(Math.abs(light) * 100)}%)` : color;
};

function arrow(a: Pixel, b: Pixel, size: number) {
  const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
  if (length < 1.5) return undefined;
  const head = Math.min(size, length * 0.8), ux = dx / length, uy = dy / length;
  const point = (side: number) => coordinate({ x: b.x - head * ux + side * head * uy * 0.44,
    y: b.y - head * uy - side * head * ux * 0.44, depth: 0 });
  return `${coordinate(b)} ${point(1)} ${point(-1)}`;
}

function bounds(points: Vec3[]): [Vec3, Vec3] {
  const min: Vec3 = [...points[0]], max: Vec3 = [...points[0]];
  for (const point of points) for (const axis of [0, 1, 2] as const) {
    min[axis] = Math.min(min[axis], point[axis]);
    max[axis] = Math.max(max[axis], point[axis]);
  }
  return [min, max];
}

function markPoints(mark: Mark): Vec3[] {
  if (mark.kind === "text") return [];
  if (mark.kind !== "ball") return mark.points;
  const radius: Vec3 = [mark.radius, mark.radius, mark.radius];
  return [sub(mark.center, radius), add(mark.center, radius)];
}

export function projectScene(frame: SceneFrame, view: SceneView, plane: ScenePlane, showAxes: boolean, camera = DEFAULT_SCENE_CAMERA) {
  const world = [...frame.fit, ...frame.marks.flatMap(markPoints)];
  const [min, max] = bounds(world.length ? world : [[-1, -1, -1], [1, 1, 1]]);
  const flat = view === "2d";
  const indices = plane === "xz" ? [0, 2, 1] : plane === "yz" ? [1, 2, 0] : [0, 1, 2];
  const origin: Vec3 = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    // Keep localized scenes framed near their geometry, even when far from zero.
    const padding = (max[i] - min[i]) * 0.22;
    if (min[i] > 0 && min[i] <= padding) min[i] = 0;
    if (max[i] < 0 && -max[i] <= padding) max[i] = 0;
    origin[i] = clamp(0, min[i], max[i]);
  }
  const center: Vec3 = [0, 1, 2].map(i => (min[i] + max[i]) / 2) as Vec3;
  const spanH = max[indices[0]] - min[indices[0]], spanV = max[indices[1]] - min[indices[1]];
  const extent = Math.max(...max.map((value, i) => value - min[i]), 1e-4);
  const { yaw, pitch } = camera;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const zUp = frame.verticalAxis === "z";
  const transform = (point: Vec3): Vec3 => {
    const [x, y, z] = zUp ? [point[0], point[2], -point[1]] : point;
    const z1 = x * sy + z * cy;
    return [x * cy - z * sy, y * cp - z1 * sp, y * sp + z1 * cp];
  };
  const perspective = (depth: number) => flat ? 1 : 1 / Math.max(0.24, 1 + depth / (extent * 5));
  const scale = flat
    ? Math.min(380 / Math.max(spanH, 1e-6), 218 / Math.max(spanV, 1e-6), 390 / Math.max(spanH, spanV, 1e-4))
    : fitPerspective() * camera.zoom;

  function fitPerspective() {
    // Fit against the viewport in camera space and reserve space for axes and annotations.
    let halfWidth = extent / 4, halfHeight = extent / 6;
    for (const point of world) {
      const [x, y, depth] = transform(sub(point, center));
      const factor = perspective(depth);
      halfWidth = Math.max(halfWidth, Math.abs(x) * factor);
      halfHeight = Math.max(halfHeight, Math.abs(y) * factor);
    }
    // The drawn sphere has a circular silhouette even when its bounds align with the view direction.
    for (const mark of frame.marks) {
      if (mark.kind !== "ball" || mark.dot) continue;
      const [x, y, depth] = transform(sub(mark.center, center));
      const factor = perspective(depth);
      halfWidth = Math.max(halfWidth, (Math.abs(x) + mark.radius) * factor);
      halfHeight = Math.max(halfHeight, (Math.abs(y) + mark.radius) * factor);
    }
    return Math.min(SCENE_WIDTH * 0.36 / halfWidth, SCENE_HEIGHT * 0.35 / halfHeight);
  }

  const project = (point: Vec3): Pixel => {
    const v = sub(point, center);
    const [x, y, z] = flat ? indices.map(i => v[i]) : transform(v);
    const s = scale * perspective(z);
    return { x: SCENE_WIDTH / 2 + x * s, y: SCENE_HEIGHT / 2 - y * s, depth: z };
  };
  const grid: Polyline[] = [];
  const labels: ProjectedLabel[] = [];
  const screenLine = (points: Pixel[], paint: Paint, width: number, opacity?: number, dashed?: boolean, head?: string): Polyline =>
    ({ kind: "line", points: points.map(coordinate).join(" "), paint, width, opacity, dashed, arrow: head });

  if (showAxes) {
    const [u, v] = flat ? indices : [0, zUp ? 1 : 2];
    const gridAt = (a: number, b: number) => {
      const result: Vec3 = [...origin];
      result[u] = min[u] + (max[u] - min[u]) * a;
      result[v] = min[v] + (max[v] - min[v]) * b;
      return project(result);
    };
    for (let i = 0; i <= 8; i++) {
      grid.push(screenLine([gridAt(i / 8, 0), gridAt(i / 8, 1)], "muted", 0.8, 0.2),
        screenLine([gridAt(0, i / 8), gridAt(1, i / 8)], "muted", 0.8, 0.2));
    }
    for (const axis of flat ? indices.slice(0, 2) : [0, 1, 2]) {
      const a: Vec3 = [...origin], b: Vec3 = [...origin];
      a[axis] = min[axis];
      b[axis] = max[axis] + Math.max((max[axis] - min[axis]) * 0.075, extent * 0.07);
      const start = project(a), end = project(b);
      grid.push(screenLine([start, end], "muted", 1.15, 0.85, undefined, arrow(start, end, 6)));
      labels.push({ x: end.x + 4, y: end.y - 6, label: frame.axes[axis], paint: "foreground", axis: true });
    }
  }

  const layers: { item: Projected; depth: number; order: number }[] = [];
  frame.marks.forEach(mark => {
    if (mark.kind === "text") {
      const p = project(mark.position);
      labels.push({ x: p.x, y: p.y - (mark.lift ?? 0) * scale * perspective(p.depth) - 8, label: mark.label, paint: mark.paint });
    } else if (mark.kind === "ball") {
      const p = project(mark.center);
      const radius = mark.dot ? 4 : Math.max(1.25, mark.radius * scale * perspective(p.depth));
      layers.push({ item: { kind: "ball", x: svgNumber(p.x), y: svgNumber(p.y), radius: svgNumber(radius), paint: mark.paint,
        opacity: mark.opacity, shaded: !flat && !mark.dot }, depth: p.depth - mark.radius * 0.6, order: 2 });
    } else {
      const points = mark.points.map(project);
      const depth = points.reduce((sum, point) => sum + point.depth, 0) / points.length;
      if (mark.kind === "face") {
        const [a, b, c] = mark.points;
        const normal = unit(transform(cross(sub(b, a), sub(c, a))));
        // Both sides of mesh patches receive light, including interior washer walls.
        const light = flat || typeof mark.paint === "object" ? 0 : 0.48 * Math.abs(dot(normal, [0.28, 0.45, 0.847])) - 0.22;
        layers.push({ item: { kind: "face", points: points.map(coordinate).join(" "), paint: mark.paint, opacity: mark.opacity,
          light, wire: mark.wire }, depth, order: 0 });
      } else if (points.length >= 2) {
        const end = points[points.length - 1], head = mark.arrow ? arrow(points[points.length - 2], end, 8) : undefined;
        const count = mark.strokes ?? 1, width = mark.width ?? 1.4;
        const distance = Math.hypot(end.x - points[0].x, end.y - points[0].y);
        if (count === 1 || distance < 1) {
          layers.push({ item: screenLine(points, mark.paint, width, mark.opacity, mark.dashed, head), depth, order: 1 });
        } else {
          const nx = (end.y - points[0].y) / distance, ny = (points[0].x - end.x) / distance;
          for (let i = 0; i < count; i++) {
            const spacing = (i - (count - 1) / 2) * 4.2;
            const shifted = points.map(point => ({ ...point, x: point.x + nx * spacing, y: point.y + ny * spacing }));
            layers.push({ item: screenLine(shifted, mark.paint, width * 0.73, mark.opacity), depth, order: 1 });
          }
        }
      }
    }
  });
  layers.sort((a, b) => flat ? a.order - b.order : b.depth - a.depth || a.order - b.order);
  return { grid, drawing: layers.map(layer => layer.item), labels: placeSceneLabels(labels, flat) };
}
