import { splitScientificText } from "@/lib/math/text-segments";
import { sceneValue, sceneVisible, type InteractiveSceneSpec, type SceneState } from "./interactive-scene";

type Point = { x: number; y: number };
type Box = Point & { width: number; height: number };
type Segment = readonly [Point, Point];

export function sceneSegmentIntersectsBox([start, end]: Segment, box: Box, clearance = 0): boolean {
  const left = box.x - clearance, right = box.x + box.width + clearance;
  const top = box.y - clearance, bottom = box.y + box.height + clearance;
  if (Math.max(start.x, end.x) < left || Math.min(start.x, end.x) > right ||
      Math.max(start.y, end.y) < top || Math.min(start.y, end.y) > bottom) return false;

  // The rectangle sides and the segment normal are the separating axes.
  const dx = end.x - start.x, dy = end.y - start.y;
  const signedDistance = (x: number, y: number) => dx * (y - start.y) - dy * (x - start.x);
  const near = signedDistance(dy >= 0 ? right : left, dx >= 0 ? top : bottom);
  const far = signedDistance(dy >= 0 ? left : right, dx >= 0 ? bottom : top);
  return near <= 0 && far >= 0;
}

export function sceneLabelBoxesOverlap(a: Box, b: Box, gap = 0): boolean {
  return a.x < b.x + b.width + gap && a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap && a.y + a.height + gap > b.y;
}

function pointInPolygon(point: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) &&
      point.x < a.x + (b.x - a.x) * (point.y - a.y) / (b.y - a.y)) inside = !inside;
  }
  return inside;
}

function closestPoint(point: Point, [start, end]: Segment): Point {
  const dx = end.x - start.x, dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  const fraction = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
  return { x: start.x + dx * fraction, y: start.y + dy * fraction };
}

function midpoint(box: Box): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function textWidth(text: string): number {
  return Array.from(text).reduce((width, char) => width + (
    /[ilI1 .,':!|]/.test(char) ? 0.37 : /[MW@%&]/.test(char) || char.codePointAt(0)! > 0x2ff ? 1.08 : 0.69
  ), 0);
}

const mathSpacing: Readonly<Record<string, number>> = {
  "\\qquad": 2, "\\quad": 1, "\\enspace": 0.5,
  "\\;": 5 / 18, "\\:": 4 / 18, "\\,": 3 / 18,
  "\\!": 0, "\\ ": 0.33,
};

function mathWidth(tex: string): number {
  let width = 0;
  for (const token of tex.match(/\\(?:[a-zA-Z]+|.)|[^{}\s^_]/gu) ?? []) {
    if (Object.hasOwn(mathSpacing, token)) width += mathSpacing[token];
    else if (token.startsWith("\\")) {
      const command = token.slice(1);
      // Count arguments conservatively and leave room for radicals and delimiters.
      width += /^(?:sin|cos|tan|log|ln|lim|exp|min|max)$/.test(command) ? textWidth(command) : 1.08;
    } else width += textWidth(token);
  }
  return width;
}

function layoutBox(origin: Box, anchor: Point, viewBox: Box, segments: Segment[], regions: Point[][], placed: Box[], clearance: number, preferNearbyRegion: boolean): Box {
  const clamp = (point: Point): Box => ({
    ...origin,
    x: Math.max(viewBox.x + clearance, Math.min(point.x, viewBox.x + viewBox.width - origin.width - clearance)),
    y: Math.max(viewBox.y + clearance, Math.min(point.y, viewBox.y + viewBox.height - origin.height - clearance)),
  });
  const base = clamp(origin);
  const isFree = (box: Box) => !placed.some(label => sceneLabelBoxesOverlap(box, label, clearance)) &&
    !segments.some(segment => sceneSegmentIntersectsBox(segment, box, clearance));
  if (isFree(base)) return base;

  const center = midpoint(base);
  const collisions = segments.filter(segment => sceneSegmentIntersectsBox(segment, base, clearance));
  const region = regions.find(polygon => pointInPolygon(anchor, polygon)) ??
    (preferNearbyRegion ? regions.find(polygon => polygon.some((point, i) =>
      distance(anchor, closestPoint(anchor, [point, polygon[(i + 1) % polygon.length]])) <= base.height)) : undefined);
  const axes = collisions.flatMap(([start, end]): Array<{ orientation: keyof Point; coordinate: number }> => {
    if (start.x === end.x && start.y !== end.y) return [{ orientation: "x", coordinate: start.x }];
    if (start.y === end.y && start.x !== end.x) return [{ orientation: "y", coordinate: start.y }];
    return [];
  });
  let fallback: Box | undefined;
  let best: Box | undefined;
  let fallbackScore = Infinity;
  let bestScore = Infinity;
  const consider = (point: Point) => {
    const candidate = clamp(point);
    const nextCenter = midpoint(candidate);
    const score = distance(center, nextCenter);
    if (score >= bestScore || !isFree(candidate)) return;
    const preferred = region ? pointInPolygon(nextCenter, region) : axes.every(({ orientation, coordinate }) =>
      (nextCenter[orientation] - coordinate) * (anchor[orientation] - coordinate) >= 0);
    if (!preferred) {
      if (score < fallbackScore) {
        fallback = candidate;
        fallbackScore = score;
      }
      return;
    }
    best = candidate;
    bestScore = score;
  };

  for (const segment of collisions) {
    const [start, end] = segment;
    const length = distance(start, end);
    if (length === 0) continue;
    const normal = { x: (start.y - end.y) / length, y: (end.x - start.x) / length };
    const closest = closestPoint(center, segment);
    const offset = Math.abs(normal.x) * base.width / 2 + Math.abs(normal.y) * base.height / 2 + clearance * 2;
    const side = (anchor.x - start.x) * normal.x + (anchor.y - start.y) * normal.y >= 0 ? 1 : -1;
    for (const direction of [side, -side]) {
      const previousBest = best;
      consider({
        x: closest.x + normal.x * offset * direction - base.width / 2,
        y: closest.y + normal.y * offset * direction - base.height / 2,
      });
      if (best !== previousBest) break;
    }
  }
  if (best) return best;

  // Search outward in reading order when one shift meets another stroke or label.
  for (let ring = 1; ring <= 6; ring++) {
    const stepX = Math.max(base.width / 3, clearance);
    const stepY = Math.max(base.height / 2, clearance);
    for (let y = -ring; y <= ring; y++) {
      for (let x = -ring; x <= ring; x++) {
        if (Math.max(Math.abs(x), Math.abs(y)) !== ring) continue;
        consider({ x: base.x + x * stepX, y: base.y + y * stepY });
      }
    }
    if (best) return best;
  }
  if (fallback) return fallback;

  // Densely authored scenes may leave no local room. Try the rest of the viewBox.
  for (let y = 0; y <= 12; y++) {
    for (let x = 0; x <= 12; x++) {
      consider({
        x: viewBox.x + x / 12 * (viewBox.width - base.width),
        y: viewBox.y + y / 12 * (viewBox.height - base.height),
      });
    }
  }
  return best ?? fallback ?? base;
}

export function layoutInteractiveSceneLabels(spec: InteractiveSceneSpec, state: SceneState, fontSize: number) {
  const n = (value: number | string) => sceneValue(value, state);
  const geometry: Segment[] = [];
  const regions: Point[][] = [];
  const labelShapes = spec.shapes.flatMap((shape, index) => shape.type === "text" && sceneVisible(shape, state) ? [{ shape, index }] : []);
  if (!labelShapes.length) return new Map<number, SceneLabelPosition>();
  for (const shape of spec.shapes) {
    if (shape.type === "text" || !sceneVisible(shape, state)) continue;
    if (shape.type === "line") {
      const start = { x: n(shape.x1), y: n(shape.y1) }, end = { x: n(shape.x2), y: n(shape.y2) };
      geometry.push([start, end]);
      const length = distance(start, end);
      if (shape.arrow && length > 0) {
        const angle = Math.atan2(end.y - start.y, end.x - start.x);
        const size = Math.min(spec.viewBox.width / 250 * 5, length * 0.35);
        for (const wing of [angle - .5, angle + .5]) {
          geometry.push([end, { x: end.x - size * Math.cos(wing), y: end.y - size * Math.sin(wing) }]);
        }
      }
    } else if (shape.type === "polygon") {
      const points = shape.points.map(point => ({ x: n(point.x), y: n(point.y) }));
      for (let i = 1; i < points.length; i++) geometry.push([points[i - 1], points[i]]);
      if (shape.closed) geometry.push([points[points.length - 1], points[0]]);
      if (shape.closed && shape.fill) regions.push(points);
    } else if (shape.type === "path") {
      let previous: Point = { x: 0, y: 0 }, start = previous;
      for (const command of shape.commands) {
        const end = command.op === "Z" ? start : { x: n(command.x), y: n(command.y) };
        if (command.op === "M") start = end;
        else if (command.op === "Q" || command.op === "C") {
          const control = { x: n(command.x1), y: n(command.y1) };
          const second = command.op === "C" ? { x: n(command.x2), y: n(command.y2) } : null;
          let last = previous;
          for (let i = 1; i <= 12; i++) {
            const t = i / 12, u = 1 - t;
            const at = (axis: keyof Point) => second
              ? u ** 3 * previous[axis] + 3 * u * u * t * control[axis] + 3 * u * t * t * second[axis] + t ** 3 * end[axis]
              : u * u * previous[axis] + 2 * u * t * control[axis] + t * t * end[axis];
            const point = { x: at("x"), y: at("y") };
            geometry.push([last, point]);
            last = point;
          }
        } else geometry.push([previous, end]);
        previous = end;
      }
    }
  }

  const viewBox = spec.viewBox;
  const clearance = Math.min(Math.max(spec.viewBox.width / 400, fontSize * 0.2), Math.min(viewBox.width, viewBox.height) / 10);
  const placed: Box[] = [];
  const positions = new Map<number, SceneLabelPosition>();
  for (const { shape, index } of labelShapes) {
    const segments = splitScientificText(shape.text);
    const suffix = shape.value === undefined ? "" : ` ${Number(n(shape.value).toPrecision(6))}`;
    const math = segments.some(segment => segment.type === "math");
    const complexMath = segments.some(segment => segment.type === "math" && segment.value.length > 1);
    const widthEm = math ? 0.5 + textWidth(suffix) + segments.reduce((width, segment) =>
      width + (segment.type === "math"
        ? mathWidth(segment.value) * 1.2
        : textWidth(segment.value)), 0) : textWidth(shape.text + suffix);
    const availableWidth = viewBox.width - 2 * clearance;
    const size = Math.min(fontSize, (viewBox.height - 2 * clearance) / 3, math ? availableWidth / widthEm : Infinity);
    const naturalWidth = size * widthEm;
    const width = Math.min(naturalWidth, availableWidth);
    const height = size * (math ? complexMath ? 3 : 1.55 : 1.2);
    const anchor = { x: n(shape.x), y: n(shape.y) };
    const baseline = size * (math ? 1.2 : 0.95);
    // Region names may move inward. Ticks near a region keep their side of the axis.
    const regionName = !math && /\p{L}{2}/u.test(shape.text);
    const box = layoutBox({ x: anchor.x, y: anchor.y - baseline, width, height }, anchor, viewBox, geometry, regions, placed, clearance, regionName);
    placed.push(box);
    positions.set(index, { box, baseline, fontSize: size, textLength: !math && width < naturalWidth ? width : undefined, math, segments, suffix });
  }
  return positions;
}

export type SceneLabelPosition = {
  box: Box;
  baseline: number;
  fontSize: number;
  textLength?: number;
  math: boolean;
  segments: ReturnType<typeof splitScientificText>;
  suffix: string;
};
