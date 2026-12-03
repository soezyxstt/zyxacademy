import { BufferGeometry, Curve, Float32BufferAttribute, Vector3 } from "three";
import type { Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";

type DashPattern = { on: number; off: number };
const sides = 5;
const duplicateDistanceSquared = 1e-20;

class StrokePath extends Curve<Vector3> {
  private readonly directions: Vector3[];

  constructor(private readonly points: Vector3[], private readonly closed: boolean) {
    super();
    this.directions = points.slice(1).map((point, index) => point.clone().sub(points[index]).normalize());
  }

  getPoint(t: number, target = new Vector3()) {
    const offset = t * this.directions.length;
    const segment = Math.min(Math.floor(offset), this.directions.length - 1);
    return target.lerpVectors(this.points[segment], this.points[segment + 1], offset - segment);
  }

  getTangentAt(t: number, target = new Vector3()) {
    // Our Frenet frame samples are tied to the authored knots, which can have unequal arc lengths.
    const knot = Math.round(t * this.directions.length);
    const incoming = knot > 0 ? this.directions[knot - 1] : this.closed ? this.directions.at(-1) : undefined;
    const outgoing = this.directions[knot] ?? (this.closed ? this.directions[0] : undefined);
    if (!incoming) return target.copy(outgoing!);
    if (!outgoing) return target.copy(incoming);
    target.addVectors(incoming, outgoing);
    return target.lengthSq() > duplicateDistanceSquared ? target.normalize() : target.copy(outgoing);
  }
}

function dashedPieces(points: Vector3[], distances: number[], pattern: DashPattern, closed: boolean) {
  const pieces: Vector3[][] = [];
  const length = distances.at(-1)!;
  let next = 1;

  function pointAt(distance: number) {
    while (next < points.length - 1 && distances[next] <= distance) next++;
    const previous = next - 1;
    const fraction = (distance - distances[previous]) / (distances[next] - distances[previous]);
    return new Vector3().lerpVectors(points[previous], points[next], fraction);
  }

  for (let start = 0; start < length; start += pattern.on + pattern.off) {
    const end = Math.min(start + pattern.on, length);
    const piece = [pointAt(start)];
    while (distances[next] < end) piece.push(points[next++]);
    piece.push(pointAt(end));
    pieces.push(piece);
  }

  // A painted dash crossing a closed contour's seam should use the original corner join.
  const first = pieces[0];
  const last = pieces.at(-1)!;
  if (closed && last !== first && last.at(-1)!.distanceToSquared(first[0]) <= duplicateDistanceSquared) {
    pieces[0] = [...last.slice(0, -1), ...first];
    pieces.pop();
  }
  return pieces;
}

function appendTube(points: Vector3[], radius: number, positions: number[], indices: number[]) {
  const base = positions.length / 3;
  const last = points.length - 1;
  const closed = last > 1 && points[0].distanceToSquared(points[last]) <= duplicateDistanceSquared;
  const frames = new StrokePath(points, closed).computeFrenetFrames(last, closed);
  const vertex = new Vector3();
  for (const [ring, point] of points.entries()) {
    for (let side = 0; side < sides; side++) {
      const angle = 2 * Math.PI * side / sides;
      vertex.copy(point).addScaledVector(frames.normals[ring], radius * Math.cos(angle))
        .addScaledVector(frames.binormals[ring], radius * Math.sin(angle));
      positions.push(vertex.x, vertex.y, vertex.z);
      if (ring === 0) continue;
      const previous = base + (ring - 1) * sides;
      const nextSide = (side + 1) % sides;
      indices.push(previous + side, previous + sides + side, previous + nextSide,
        previous + sides + side, previous + sides + nextSide, previous + nextSide);
    }
  }
  if (closed) return;
  const end = base + last * sides;
  for (let side = 1; side < sides - 1; side++) {
    indices.push(base, base + side + 1, base + side, end, end + side, end + side + 1);
  }
}

export function buildPolylineStroke(vertices: Vec3[], radius: number, dash?: DashPattern) {
  const points: Vector3[] = [];
  const distances: number[] = [];
  let length = 0;
  for (const vertex of vertices) {
    const point = new Vector3(...vertex);
    const previous = points.at(-1);
    if (previous) {
      const square = point.distanceToSquared(previous);
      if (square <= duplicateDistanceSquared) continue;
      length += Math.sqrt(square);
    }
    points.push(point);
    distances.push(length);
  }
  if (points.length < 2) return undefined;

  const closed = points.length > 2 && points[0].distanceToSquared(points.at(-1)!) <= duplicateDistanceSquared;
  const pieces = dash ? dashedPieces(points, distances, dash, closed) : [points];
  const positions: number[] = [];
  const indices: number[] = [];
  for (const piece of pieces) appendTube(piece, radius, positions, indices);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  const end = points.at(-1)!;
  const direction = end.clone().sub(points.at(-2)!).normalize();
  return { geometry, length, end, direction };
}
