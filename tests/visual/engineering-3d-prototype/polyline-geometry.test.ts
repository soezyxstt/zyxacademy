import { expect, test } from "bun:test";
import type { BufferGeometry } from "three";
import type { Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import { buildPolylineStroke } from "./polyline-geometry";

const sides = 5;

function centersOfRings(geometry: BufferGeometry) {
  const positions = geometry.getAttribute("position");
  const centers: Vec3[] = [];
  for (let ring = 0; ring < positions.count; ring += sides) {
    const center: Vec3 = [0, 0, 0];
    for (let side = 0; side < sides; side++) {
      center[0] += positions.getX(ring + side) / sides;
      center[1] += positions.getY(ring + side) / sides;
      center[2] += positions.getZ(ring + side) / sides;
    }
    centers.push(center);
  }
  return centers;
}

function expectCenters(geometry: BufferGeometry, expected: Vec3[]) {
  const centers = centersOfRings(geometry);
  expect(centers).toHaveLength(expected.length);
  centers.forEach((center, ring) => center.forEach((coordinate, axis) => expect(coordinate).toBeCloseTo(expected[ring][axis], 5)));
}

test("solid strokes preserve every authored corner and the terminal arrow direction", () => {
  const vertices: Vec3[] = [[0, 0, 0], [2, 0, 0], [2, 0.12, 0], [3, 0.12, 0], [3, 0.16, 0]];
  const stroke = buildPolylineStroke([vertices[0], ...vertices, vertices.at(-1)!], 0.018)!;
  expectCenters(stroke.geometry, vertices);
  expect(stroke.length).toBeCloseTo(3.16);
  expect(stroke.end.toArray()).toEqual([3, 0.16, 0]);
  expect(stroke.direction.toArray()).toEqual([0, 1, 0]);
  expect(buildPolylineStroke([[0, 0, 0], [0, 0, 0]], 0.018)).toBeUndefined();
});

test("a dash that crosses a joint retains the corner and a gap has no connecting triangles", () => {
  const stroke = buildPolylineStroke([[0, 0, 0], [1.4, 0, 0], [1.4, 3.6, 0]], 0.018, { on: 2, off: 1 })!;
  expectCenters(stroke.geometry, [[0, 0, 0], [1.4, 0, 0], [1.4, 0.6, 0], [1.4, 1.6, 0], [1.4, 3.6, 0]]);
  const indices = stroke.geometry.getIndex()!;
  const nextDash = 3 * sides;
  for (let i = 0; i < indices.count; i += 3) {
    const firstDash = indices.getX(i) < nextDash;
    expect(indices.getX(i + 1) < nextDash).toBe(firstDash);
    expect(indices.getX(i + 2) < nextDash).toBe(firstDash);
  }
  expect(stroke.geometry.groups).toHaveLength(0);
});

test("closed outlines close at their authored seam, including a painted dash spanning the seam", () => {
  const vertices: Vec3[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 0]];
  const solid = buildPolylineStroke(vertices, 0.018)!;
  expectCenters(solid.geometry, vertices);
  const solidPosition = solid.geometry.getAttribute("position");
  for (let side = 0; side < sides; side++) {
    const last = solidPosition.count - sides + side;
    expect(solidPosition.getX(last)).toBeCloseTo(solidPosition.getX(side), 6);
    expect(solidPosition.getY(last)).toBeCloseTo(solidPosition.getY(side), 6);
    expect(solidPosition.getZ(last)).toBeCloseTo(solidPosition.getZ(side), 6);
  }

  const dashed = buildPolylineStroke(vertices, 0.018, { on: 1.75, off: 0.75 })!;
  expectCenters(dashed.geometry, [[0.5, 1, 0], [0, 1, 0], [0, 0, 0], [1, 0, 0], [1, 0.75, 0]]);
});
