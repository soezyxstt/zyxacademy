import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Paint } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { axisPoint, clamp, lerp, sub, type Axis3, type Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { scenePaint } from "@/lib/assessment-ui-sdk/scene-3d-projection";
import { coolwarm, normalizeTemperature } from "./colormaps";
import type { SceneArrow, SceneCurve, SceneMesh, SceneSolid } from "./types";

const up = new THREE.Vector3(0, 1, 0);
const sides = 48;
const paintNames = ["foreground", "muted", "primary", "secondary", "success", "warning", "error"] as const;
type Palette = Record<(typeof paintNames)[number], THREE.Color>;

export function readScenePalette(element: HTMLElement): Palette {
  const styles = element.ownerDocument.defaultView?.getComputedStyle(element);
  // Resolve browser CSS colors, including lab() emitted by production CSS.
  const swatch = element.ownerDocument.createElement("canvas");
  swatch.width = swatch.height = 1;
  const context = swatch.getContext("2d", { willReadFrequently: true });
  return Object.fromEntries(paintNames.map(paint => {
    const property = scenePaint(paint).slice(4, -1);
    const fallback = scenePaint(paint, true);
    if (!context) return [paint, new THREE.Color(fallback)];
    context.fillStyle = fallback;
    context.fillStyle = styles?.getPropertyValue(property).trim() || fallback;
    context.fillRect(0, 0, 1, 1);
    const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
    return [paint, new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace)];
  })) as Palette;
}

function sceneColor(paint: Paint, palette: Palette) {
  return typeof paint === "string" ? palette[paint] : new THREE.Color().setRGB(...coolwarm(paint.temperature), THREE.SRGBColorSpace);
}

type MeshStyle = {
  metalness?: number;
  roughness?: number;
  vertexColors?: boolean;
  doubleSided?: boolean;
  polygonOffset?: boolean;
};

class SceneMaterialCache {
  private readonly materials = new Map<string, THREE.Material>();

  private get<T extends THREE.Material>(key: string, create: () => T): T {
    const existing = this.materials.get(key);
    if (existing) return existing as T;
    const material = create();
    this.materials.set(key, material);
    return material;
  }

  mesh(color: THREE.Color, opacity = 1, {
    metalness = 0.12, roughness = 0.42, vertexColors = false, doubleSided = false, polygonOffset = false,
  }: MeshStyle = {}) {
    const key = JSON.stringify(["mesh", color.getHex(), opacity, metalness, roughness, vertexColors, doubleSided, polygonOffset]);
    return this.get(key, () => new THREE.MeshStandardMaterial({
      color, opacity, metalness, roughness, vertexColors, transparent: opacity < 1, depthWrite: opacity === 1,
      side: doubleSided ? THREE.DoubleSide : THREE.FrontSide, polygonOffset, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
    }));
  }

  line(color: THREE.Color, opacity: number) {
    return this.get(`line:${color.getHex()}:${opacity}`, () => new THREE.LineBasicMaterial({
      color, opacity, transparent: true, depthWrite: false, toneMapped: false,
    }));
  }

  prune(contents: THREE.Group) {
    if (this.materials.size <= 96) return;
    const inUse = new Set<THREE.Material>();
    contents.traverse(object => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Line)) return;
      for (const material of [object.material].flat()) inUse.add(material);
    });
    for (const [key, material] of this.materials) {
      if (inUse.has(material)) continue;
      material.dispose();
      this.materials.delete(key);
      if (this.materials.size <= 96) break;
    }
  }

  dispose() {
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
  }
}

function mergedGeometry(parts: THREE.BufferGeometry[]) {
  try {
    const geometry = mergeGeometries(parts);
    if (!geometry) throw new Error("Could not combine scene geometry");
    return geometry;
  } finally {
    for (const part of parts) part.dispose();
  }
}

function ringGeometry(inner: number, outer: number, y: number, top: boolean) {
  const geometry = inner === 0 ? new THREE.CircleGeometry(outer, sides) : new THREE.RingGeometry(inner, outer, sides);
  return geometry.rotateX(top ? -Math.PI / 2 : Math.PI / 2).translate(0, y, 0);
}

function sliceGeometry({ inner, outer, from, to }: Extract<SceneSolid, { kind: "slice" }>) {
  const height = to - from;
  const wall = new THREE.CylinderGeometry(outer, outer, height, sides, 1, inner > 0);
  if (inner === 0) return wall;
  const bore = new THREE.CylinderGeometry(inner, inner, height, sides, 1, true);
  const index = bore.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const first = index.getX(i);
    index.setX(i, index.getX(i + 2));
    index.setX(i + 2, first);
  }
  const normals = bore.getAttribute("normal");
  for (let i = 0; i < normals.count; i++) normals.setXYZ(i, -normals.getX(i), -normals.getY(i), -normals.getZ(i));
  return mergedGeometry([wall, bore, ringGeometry(inner, outer, height / 2, true), ringGeometry(inner, outer, -height / 2, false)]);
}

function thermalGeometry(field: Extract<SceneSolid, { kind: "thermal" }>) {
  const { shape, mode, thickness, area, hot, cold } = field;
  const width = Math.sqrt(area), radius = Math.sqrt(area / Math.PI), half = thickness / 2;
  const steps = 20;
  let geometry: THREE.BufferGeometry;
  if (mode !== "conduction" || shape === "surface") {
    const plate = (y: number, top: boolean) => shape === "rod"
      ? ringGeometry(0, radius, y, top)
      : new THREE.PlaneGeometry(width, width).rotateX(top ? -Math.PI / 2 : Math.PI / 2).translate(0, y, 0);
    const parts = [plate(-half, false), plate(half, true)];
    if (mode === "conduction") parts.push(new THREE.PlaneGeometry(width, thickness, 1, steps).translate(0, 0, -width / 2));
    geometry = mergedGeometry(parts);
  } else {
    geometry = shape === "rod"
      ? new THREE.CylinderGeometry(radius, radius, thickness, sides, steps)
      : new THREE.BoxGeometry(width, thickness, width, 1, steps, 1);
  }
  const positions = geometry.getAttribute("position");
  const colors: number[] = [];
  const color = new THREE.Color();
  for (let i = 0; i < positions.count; i++) {
    const temperature = lerp(hot, cold, clamp(positions.getY(i) / thickness + 0.5, 0, 1));
    const fraction = normalizeTemperature(temperature, hot, cold);
    color.setRGB(...coolwarm(fraction), THREE.SRGBColorSpace);
    colors.push(color.r, color.g, color.b);
  }
  return geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
}

function placeAxially(mesh: THREE.Object3D, center: Vec3, axis: Axis3) {
  mesh.position.set(...center);
  mesh.quaternion.setFromUnitVectors(up, new THREE.Vector3(...axisPoint(axis, 1)));
}

class KnotCurve extends THREE.Curve<THREE.Vector3> {
  constructor(private readonly points: THREE.Vector3[]) { super(); }

  getPoint(t: number, target = new THREE.Vector3()) {
    const offset = t * (this.points.length - 1);
    const i = Math.min(Math.floor(offset), this.points.length - 2);
    return target.lerpVectors(this.points[i], this.points[i + 1], offset - i);
  }

  getPointAt(t: number, target?: THREE.Vector3) { return this.getPoint(t, target); }
  getTangentAt(t: number, target?: THREE.Vector3) { return this.getTangent(t, target); }
}

function dashPath(points: THREE.Vector3[], radius: number) {
  const distances = [0];
  for (let i = 1; i < points.length; i++) distances.push(distances[i - 1] + points[i - 1].distanceTo(points[i]));
  const total = distances[distances.length - 1];
  const spacing = Math.max(radius * 7, total / 96);
  const pieces: THREE.Vector3[][] = [];
  let next = 1;
  function interpolate(distance: number) {
    while (next < points.length - 1 && distances[next] <= distance) next++;
    const prior = next - 1;
    return points[prior].clone().lerp(points[next], (distance - distances[prior]) / (distances[next] - distances[prior]));
  }
  for (let start = 0; start < total; start += spacing) {
    const end = Math.min(total, start + spacing * 0.62);
    const piece = [interpolate(start)];
    while (distances[next] < end) piece.push(points[next++]);
    piece.push(interpolate(end));
    pieces.push(piece);
  }
  return pieces;
}

function localPositions(points: Vec3[], origin: Vec3) {
  const coordinates = new Float32Array(points.length * 3);
  points.forEach((point, index) => coordinates.set(sub(point, origin), index * 3));
  return new THREE.Float32BufferAttribute(coordinates, 3);
}

export class ScenePrimitives {
  private readonly materials = new SceneMaterialCache();
  private readonly sphere = new THREE.SphereGeometry(1, 40, 24);
  private readonly point = new THREE.SphereGeometry(1, 16, 12);
  private readonly shaft = new THREE.CylinderGeometry(1, 1, 1, 10);
  private readonly head = new THREE.ConeGeometry(1, 1, 16);
  private readonly shared = new Set([this.sphere, this.point, this.shaft, this.head]);

  constructor(private palette: Palette) {}

  setPalette(palette: Palette) { this.palette = palette; }

  solid(solid: SceneSolid) {
    const { opacity } = solid;
    const color = sceneColor(solid.paint, this.palette);
    if (solid.kind === "thermal") {
      const plate = solid.mode !== "conduction" || solid.shape === "surface";
      const mesh = new THREE.Mesh(thermalGeometry(solid), this.materials.mesh(new THREE.Color(1, 1, 1), undefined, {
        vertexColors: true, doubleSided: plate, metalness: 0.02, roughness: 0.6,
      }));
      if (solid.shape === "surface" && solid.mode === "conduction") {
        mesh.position.set(...solid.center);
        // Match the pair of transverse directions used by the production frame.
        if (solid.axis === "x") mesh.rotateZ(-Math.PI / 2);
        else if (solid.axis === "z") mesh.rotateOnWorldAxis(new THREE.Vector3(0, 1, 1).normalize(), Math.PI);
      } else placeAxially(mesh, solid.center, solid.axis);
      return mesh;
    }

    const metalness = solid.kind === "slice" && solid.active ? 0.47 : 0.12;
    const material = this.materials.mesh(color, opacity, { metalness });
    if (solid.kind === "sphere") {
      const mesh = new THREE.Mesh(solid.dot ? this.point : this.sphere, material);
      mesh.position.set(...solid.center);
      mesh.scale.setScalar(solid.radius);
      return mesh;
    }
    if (solid.kind === "box") {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(...solid.size), material);
      mesh.position.set(...solid.center);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), this.materials.line(this.palette.foreground, 0.24));
      mesh.add(edges);
      return mesh;
    }
    if (solid.kind === "slice") {
      const mesh = new THREE.Mesh(sliceGeometry(solid), material);
      placeAxially(mesh, axisPoint(solid.axis, (solid.from + solid.to) / 2), solid.axis);
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 32), this.materials.line(color, 0.52)));
      return mesh;
    }
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(solid.topRadius, solid.radius, solid.height, sides), material);
    placeAxially(mesh, solid.center, solid.axis);
    return mesh;
  }

  mesh(descriptor: SceneMesh) {
    const origin = descriptor.positions[0];
    const position = localPositions(descriptor.positions, origin);
    const geometry = new THREE.BufferGeometry().setAttribute("position", position).setIndex(descriptor.indices);
    geometry.computeVertexNormals();
    const color = sceneColor(descriptor.paint, this.palette);
    const { elevation, grid } = descriptor;
    if (elevation) {
      const colors: number[] = [];
      const sample = new THREE.Color();
      const shadow = color.clone().multiplyScalar(0.64);
      const highlight = color.clone().lerp(new THREE.Color(1, 1, 1), 0.28);
      for (const value of elevation) {
        sample.copy(shadow).lerp(highlight, value);
        colors.push(sample.r, sample.g, sample.b);
      }
      geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    }
    const mesh = new THREE.Mesh(geometry, this.materials.mesh(elevation ? new THREE.Color(1, 1, 1) : color, descriptor.opacity, {
      vertexColors: Boolean(elevation), doubleSided: descriptor.kind === "surface",
      polygonOffset: Boolean(grid?.length), roughness: 0.5,
    }));
    mesh.position.set(...origin);
    if (descriptor.id.endsWith(":outer") && descriptor.opacity !== 1) mesh.renderOrder = 2;
    if (grid?.length) {
      const geometry = new THREE.BufferGeometry().setAttribute("position", position.clone()).setIndex(grid);
      mesh.add(new THREE.LineSegments(geometry, this.materials.line(this.palette.foreground, 0.17)));
    }
    return mesh;
  }

  curve(curve: SceneCurve) {
    const origin = curve.points[0];
    const points: THREE.Vector3[] = [];
    for (const coords of curve.points) {
      const point = new THREE.Vector3(...sub(coords, origin));
      if (!points.at(-1)?.equals(point)) points.push(point);
    }
    if (points.length < 2) return undefined;
    const smooth = curve.smooth && points.length > 2;
    const path = smooth ? new THREE.CatmullRomCurve3(points) : undefined;
    const segments = (points.length - 1) * 2;
    const pieces = curve.dashed ? dashPath(path?.getPoints(segments) ?? points, curve.radius) : [points];
    const tubes = pieces.map(piece => {
      if (!curve.dashed && path) return new THREE.TubeGeometry(path, segments, curve.radius, 10);
      return new THREE.TubeGeometry(new KnotCurve(piece), piece.length - 1, curve.radius, 10);
    });
    const material = this.materials.mesh(sceneColor(curve.paint, this.palette), curve.opacity, { metalness: curve.metalness });
    const mesh = new THREE.Mesh(tubes.length === 1 ? tubes[0] : mergedGeometry(tubes), material);
    mesh.position.set(...origin);
    return mesh;
  }

  arrows(arrows: SceneArrow[], origin: Vec3) {
    const group = new THREE.Group();
    group.position.set(...origin);
    const byOpacity = new Map<number, SceneArrow[]>();
    for (const arrow of arrows) {
      if (new THREE.Vector3(...sub(arrow.to, arrow.from)).lengthSq() === 0) continue;
      const opacity = arrow.opacity ?? 1;
      const batch = byOpacity.get(opacity);
      if (batch) batch.push(arrow);
      else byOpacity.set(opacity, [arrow]);
    }
    const white = new THREE.Color(1, 1, 1);
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const start = new THREE.Vector3();
    for (const [opacity, batch] of byOpacity) {
      const material = this.materials.mesh(white, opacity);
      const shafts = new THREE.InstancedMesh(this.shaft, material, batch.reduce((sum, arrow) => sum + (arrow.dashed ? 5 : 1), 0));
      const heads = new THREE.InstancedMesh(this.head, material, batch.length);
      let shaftIndex = 0;
      batch.forEach((arrow, index) => {
        start.set(...sub(arrow.from, origin));
        direction.set(...sub(arrow.to, arrow.from));
        const length = direction.length();
        direction.divideScalar(length);
        rotation.setFromUnitVectors(up, direction);
        const radius = Math.min(arrow.radius, length * 0.1);
        const headLength = Math.min(length * 0.34, radius * 5.8);
        const shaftLength = length - headLength;
        const color = sceneColor(arrow.paint, this.palette);
        const sections = arrow.dashed ? 5 : 1;
        const stride = shaftLength / sections;
        const dash = stride * (arrow.dashed ? 0.62 : 1);
        for (let i = 0; i < sections; i++) {
          position.copy(start).addScaledVector(direction, i * stride + dash / 2);
          shafts.setMatrixAt(shaftIndex, matrix.compose(position, rotation, scale.set(radius, dash, radius)));
          shafts.setColorAt(shaftIndex++, color);
        }
        position.copy(start).addScaledVector(direction, length - headLength / 2);
        heads.setMatrixAt(index, matrix.compose(position, rotation, scale.set(radius * 2.3, headLength, radius * 2.3)));
        heads.setColorAt(index, color);
      });
      group.add(shafts, heads);
    }
    return group;
  }

  grid(points: Vec3[], origin: Vec3) {
    const geometry = new THREE.BufferGeometry().setAttribute("position", localPositions(points, origin));
    const grid = new THREE.LineSegments(geometry, this.materials.line(this.palette.muted, 0.2));
    grid.position.set(...origin);
    return grid;
  }

  release(root: THREE.Object3D) {
    root.traverse(object => {
      if (object instanceof THREE.InstancedMesh) object.dispose();
      if ((object instanceof THREE.Mesh || object instanceof THREE.Line) && !this.shared.has(object.geometry)) object.geometry.dispose();
    });
  }

  prune(contents: THREE.Group) { this.materials.prune(contents); }

  dispose() {
    for (const geometry of this.shared) geometry.dispose();
    this.materials.dispose();
  }
}
