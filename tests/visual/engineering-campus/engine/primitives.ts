import * as THREE from "three";
import type {
  AngleArc, CampusLabel, CampusSceneData, ClipPlaneDef, CoordFrame, CurvePrimitive, CustomMaterial,
  CylinderShape, FieldVector, MaterialPreset, MaterialPresetName, ParticleGroup,
  ScalarRange, SolidPrimitive, SurfacePrimitive, Vec3, VectorField,
} from "../contract";
import { colormapHex, getScalarRange, sampleColormap } from "./colormaps";

const TAU = 2 * Math.PI;
const EPSILON = 1e-8;
const UP = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

export type CampusTheme = "light" | "dark";

const presets: Record<MaterialPresetName, CustomMaterial> = {
  steel: { color: "#a2b3bf", metalness: 0.92, roughness: 0.31 },
  brass: { color: "#d2a44e", metalness: 0.84, roughness: 0.32 },
  copper: { color: "#d17d56", metalness: 0.85, roughness: 0.35 },
  aluminum: { color: "#cedbe3", metalness: 0.82, roughness: 0.28 },
  darkSteel: { color: "#596778", metalness: 0.88, roughness: 0.4 },
  glass: { color: "#cfe8f0", transmission: 0.93, roughness: 0.12 },
  acrylic: { color: "#8bc6d8", transmission: 0.76, roughness: 0.19 },
  water: { color: "#38a8d8", transmission: 0.7, roughness: 0.16 },
  oil: { color: "#df8d33", transmission: 0.38, roughness: 0.25 },
  rubber: { color: "#38434e", roughness: 0.85 },
  ceramic: { color: "#e8e5dc", roughness: 0.26 },
  coilA: { color: "#e35949", metalness: 0.34, roughness: 0.37 },
  coilB: { color: "#d69424", metalness: 0.34, roughness: 0.37 },
  coilC: { color: "#3389d5", metalness: 0.34, roughness: 0.37 },
  accent: { color: "#1ca6b3", metalness: 0.27, roughness: 0.39 },
  primary: { color: "#17839d" },
  secondary: { color: "#bd651e" },
  success: { color: "#24835d" },
  warning: { color: "#a36b12" },
  error: { color: "#c54a3e" },
  muted: { color: "#6e8294" },
};

const darkColors: Partial<Record<MaterialPresetName, string>> = {
  primary: "#55c5dc", secondary: "#f4ab69", success: "#5ed0a2",
  warning: "#efbc5d", error: "#fa8b7f", muted: "#9bb0c4",
};

const flatOpacity: Partial<Record<MaterialPresetName, number>> = { glass: 0.24, acrylic: 0.43, water: 0.54, oil: 0.76 };

export function materialDefinition(preset: MaterialPreset = "steel", theme: CampusTheme = "light"): CustomMaterial {
  if (typeof preset !== "string") return preset;
  const color = theme === "dark" ? darkColors[preset] : undefined;
  return color ? { ...presets[preset], color } : presets[preset];
}

export function fallbackOpacity(preset: MaterialPreset | undefined) {
  const material = materialDefinition(preset);
  if (material.opacity !== undefined) return material.opacity;
  if (typeof preset === "string" && flatOpacity[preset] !== undefined) return flatOpacity[preset];
  return 1 - (material.transmission ?? 0) * 0.8;
}

export class CampusMaterialCache {
  private readonly materials = new Map<string, THREE.Material>();

  get<T extends THREE.Material>(key: string, create: () => T): T {
    const cached = this.materials.get(key) as T | undefined;
    if (cached) return cached;
    const material = create();
    this.materials.set(key, material);
    return material;
  }

  prune(contents: THREE.Group) {
    const limit = 128;
    if (this.materials.size <= limit) return;
    const inUse = new Set<THREE.Material>();
    contents.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) inUse.add(material);
      }
    });
    for (const [key, material] of this.materials) {
      if (inUse.has(material)) continue;
      material.dispose();
      this.materials.delete(key);
      if (this.materials.size <= limit) break;
    }
  }

  dispose() {
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
  }
}

type MaterialOptions = {
  planes?: THREE.Plane[];
  vertexColors?: boolean;
  opacity?: number;
  doubleSided?: boolean;
  unlit?: boolean;
  polygonOffset?: boolean;
};

function meshMaterial(
  preset: MaterialPreset | undefined,
  theme: CampusTheme,
  options: MaterialOptions = {},
  cache?: CampusMaterialCache,
) {
  const value = materialDefinition(preset, theme);
  const opacity = THREE.MathUtils.clamp(options.opacity ?? value.opacity ?? 1, 0, 1);
  const common = {
    color: options.vertexColors ? "#ffffff" : value.color,
    opacity,
    transparent: opacity < 1,
    depthWrite: opacity === 1,
    side: options.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    clippingPlanes: options.planes?.length ? options.planes : null,
    vertexColors: options.vertexColors ?? false,
    wireframe: value.wireframe ?? false,
    polygonOffset: options.polygonOffset ?? false,
    polygonOffsetFactor: options.polygonOffset ? 1 : 0,
    polygonOffsetUnits: options.polygonOffset ? 1 : 0,
  };
  if (options.unlit || value.unlit) {
    const create = () => new THREE.MeshBasicMaterial({ ...common, toneMapped: false });
    return cache ? cache.get(JSON.stringify(["basic", theme, common]), create) : create();
  }

  const physical = {
    ...common,
    metalness: value.metalness ?? 0.08,
    roughness: value.roughness ?? 0.42,
    emissive: value.emissive ?? "#000000",
    emissiveIntensity: value.emissiveIntensity ?? 1,
  };
  if (value.transmission) {
    const properties = {
      ...physical, transmission: value.transmission, thickness: 0.12,
      ior: preset === "water" ? 1.333 : 1.47,
    };
    const create = () => new THREE.MeshPhysicalMaterial(properties);
    return cache ? cache.get(JSON.stringify(["physical", theme, properties]), create) : create();
  }
  const create = () => new THREE.MeshStandardMaterial(physical);
  return cache ? cache.get(JSON.stringify(["standard", theme, physical]), create) : create();
}

export function resolveClipPlanes(indices: number[] | undefined, definitions: ClipPlaneDef[] = []): THREE.Plane[] {
  return (indices ?? []).flatMap((index) => {
    const def = definitions[index];
    if (!def || !def.normal.every(Number.isFinite) || !Number.isFinite(def.constant)) return [];
    const normal = new THREE.Vector3(...def.normal);
    if (normal.lengthSq() <= EPSILON ** 2) return [];
    return [new THREE.Plane(normal, def.constant).normalize()];
  });
}

export type CylinderGeometryOptions = Omit<CylinderShape, "kind" | "from" | "to"> & { height: number };

export function buildCylinderGeometry(options: CylinderGeometryOptions): THREE.BufferGeometry {
  const {
    height, radiusTop, radiusBottom = radiusTop, innerRadius = 0, openEnded = false,
    thetaStart = 0, thetaLength = TAU, radialSegments = 64,
  } = options;
  const span = THREE.MathUtils.clamp(thetaLength, 0, TAU);
  const hollow = innerRadius > 0;
  const cut = span < TAU - EPSILON;
  const segments = THREE.MathUtils.clamp(Math.floor(radialSegments), 3, 256);
  if (span <= EPSILON || height <= EPSILON || Math.max(radiusTop, radiusBottom) <= 0) {
    return new THREE.BufferGeometry();
  }
  if (!hollow && !cut) {
    return new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments, 1, openEnded, thetaStart, span);
  }

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const half = height / 2;
  const inside = Math.min(innerRadius, Math.min(radiusTop, radiusBottom) * (1 - EPSILON));
  const slope = (radiusBottom - radiusTop) / height;
  const angles = Array.from({ length: segments + 1 }, (_, i) => thetaStart + span * i / segments);

  function vertex(radius: number, y: number, theta: number, nx: number, ny: number, nz: number) {
    const index = positions.length / 3;
    positions.push(radius * Math.sin(theta), y, radius * Math.cos(theta));
    const length = Math.hypot(nx, ny, nz);
    normals.push(nx / length, ny / length, nz / length);
    return index;
  }

  function quad(a: number, b: number, c: number, d: number, reverse = false) {
    if (reverse) indices.push(a, c, b, a, d, c);
    else indices.push(a, b, c, a, c, d);
  }

  function wall(bottom: number, top: number, inward: boolean) {
    const sign = inward ? -1 : 1;
    const pairs = angles.map((theta) => {
      const nx = sign * Math.sin(theta);
      const ny = inward ? 0 : slope;
      const nz = sign * Math.cos(theta);
      return [vertex(bottom, -half, theta, nx, ny, nz), vertex(top, half, theta, nx, ny, nz)];
    });
    for (let i = 0; i < segments; i++) {
      const [a, d] = pairs[i];
      const [b, c] = pairs[i + 1];
      if (bottom === 0) indices.push(a, c, d);
      else if (top === 0) indices.push(a, b, c);
      else quad(a, b, c, d, inward);
    }
  }

  function cap(radius: number, top: boolean) {
    if (radius === 0) return;
    const ny = top ? 1 : -1;
    const y = ny * half;
    const outer = angles.map((theta) => vertex(radius, y, theta, 0, ny, 0));
    const inner = inside > 0
      ? angles.map((theta) => vertex(inside, y, theta, 0, ny, 0))
      : outer.map(() => -1);
    if (inside === 0) inner.fill(vertex(0, y, 0, 0, ny, 0));
    for (let i = 0; i < segments; i++) {
      if (inside > 0) quad(inner[i], outer[i], outer[i + 1], inner[i + 1], !top);
      else if (top) indices.push(inner[i], outer[i], outer[i + 1]);
      else indices.push(inner[i], outer[i + 1], outer[i]);
    }
  }

  wall(radiusBottom, radiusTop, false);
  if (inside > 0) wall(inside, inside, true);
  if (!openEnded) {
    cap(radiusBottom, false);
    cap(radiusTop, true);
  }
  if (cut) {
    for (const [theta, sign] of [[thetaStart, -1], [thetaStart + span, 1]]) {
      const nx = sign * Math.cos(theta);
      const nz = -sign * Math.sin(theta);
      const a = vertex(inside, -half, theta, nx, 0, nz);
      const b = vertex(radiusBottom, -half, theta, nx, 0, nz);
      const c = vertex(radiusTop, half, theta, nx, 0, nz);
      const d = vertex(inside, half, theta, nx, 0, nz);
      if (radiusBottom === 0) indices.push(...(sign > 0 ? [a, d, c] : [a, c, d]));
      else if (radiusTop === 0) indices.push(...(sign > 0 ? [a, c, b] : [a, b, c]));
      else quad(a, b, c, d, sign > 0);
    }
  }
  return new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3))
    .setIndex(indices);
}

type SolidGeometry = { geometry: THREE.BufferGeometry; position: THREE.Vector3; quaternion: THREE.Quaternion; doubleSided?: boolean };
type SolidDetail = "full" | "small-sphere" | "svg";

export function buildSolidGeometry(solid: SolidPrimitive, detail: SolidDetail = "full"): SolidGeometry | undefined {
  const segments = detail === "svg" ? 20 : 64;
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  let geometry: THREE.BufferGeometry;
  let doubleSided = false;

  switch (solid.kind) {
    case "cylinder": {
      const from = new THREE.Vector3(...solid.from);
      const to = new THREE.Vector3(...solid.to);
      const direction = to.sub(from);
      const height = direction.length();
      if (height <= EPSILON) return undefined;
      position.copy(from).addScaledVector(direction, 0.5);
      quaternion.setFromUnitVectors(UP, direction.normalize());
      geometry = buildCylinderGeometry({
        ...solid, height, radialSegments: detail === "svg" ? Math.min(segments, solid.radialSegments ?? segments) : solid.radialSegments,
      });
      break;
    }
    case "box":
      position.set(...solid.center);
      geometry = new THREE.BoxGeometry(...solid.size);
      break;
    case "ring":
    case "annulus": {
      position.set(...solid.center);
      const normal = new THREE.Vector3(...solid.normal);
      if (normal.lengthSq() <= EPSILON ** 2) return undefined;
      quaternion.setFromUnitVectors(Z, normal.normalize());
      const { outerRadius, innerRadius, thickness, thetaStart = 0, thetaLength = TAU } = solid;
      if (thickness && thickness > EPSILON) {
        geometry = buildCylinderGeometry({ height: thickness, radiusTop: outerRadius, innerRadius, thetaStart, thetaLength, radialSegments: segments });
        geometry.rotateX(Math.PI / 2);
        geometry.rotateZ(Math.PI / 2);
      } else {
        geometry = new THREE.RingGeometry(innerRadius, outerRadius, segments, 1, thetaStart, thetaLength);
        doubleSided = true;
      }
      break;
    }
    case "sphere":
      position.set(...solid.center);
      geometry = detail === "small-sphere"
        ? new THREE.SphereGeometry(solid.radius, 16, 12)
        : new THREE.SphereGeometry(solid.radius, segments / 2, detail === "svg" ? 8 : 24);
      break;
    case "torus": {
      position.set(...solid.center);
      const normal = new THREE.Vector3(...solid.normal);
      if (normal.lengthSq() <= EPSILON ** 2) return undefined;
      quaternion.setFromUnitVectors(Z, normal.normalize());
      geometry = new THREE.TorusGeometry(solid.radius, solid.tube, detail === "svg" ? 6 : 16, segments, solid.arc);
      break;
    }
    case "extrudedSlotRing":
    case "polygonPrism": {
      if (solid.points2d.length < 3) return undefined;
      const shape = new THREE.Shape(solid.points2d.map(([x, y]) => new THREE.Vector2(x, y)));
      shape.holes = (solid.holes2d ?? []).filter((hole) => hole.length >= 3).map((hole) =>
        new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))),
      );
      geometry = new THREE.ExtrudeGeometry(shape, { depth: solid.depth, bevelEnabled: false });
      break;
    }
  }

  if (solid.position) position.add(new THREE.Vector3(...solid.position));
  if (solid.rotation) quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...solid.rotation)));
  return { geometry, position, quaternion, doubleSided };
}

export function buildSolid(
  solid: SolidPrimitive, theme: CampusTheme, planes: THREE.Plane[],
  materials?: CampusMaterialCache, detail: SolidDetail = "full",
) {
  const result = buildSolidGeometry(solid, detail);
  if (!result) return undefined;
  const material = meshMaterial(solid.material, theme, { planes, doubleSided: result.doubleSided }, materials);
  const mesh = new THREE.Mesh(result.geometry, material);
  mesh.position.copy(result.position);
  mesh.quaternion.copy(result.quaternion);
  mesh.castShadow = solid.castShadow ?? false;
  mesh.receiveShadow = solid.receiveShadow ?? false;
  return mesh;
}

export function buildSurfaceGeometry(surface: SurfacePrimitive): THREE.BufferGeometry {
  const { positions, uCount, vCount, scalars, colormap = "viridis" } = surface;
  const count = uCount * vCount;
  const geometry = new THREE.BufferGeometry();
  if (!Number.isInteger(uCount) || !Number.isInteger(vCount) || uCount < 2 || vCount < 2 || positions.length !== count * 3) {
    return geometry;
  }

  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const indices: number[] = [];
  for (let v = 0; v < vCount - 1; v++) {
    for (let u = 0; u < uCount - 1; u++) {
      const i = v * uCount + u;
      indices.push(i, i + 1, i + uCount, i + 1, i + uCount + 1, i + uCount);
    }
  }
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  if (scalars?.length === count) {
    const range = getScalarRange(scalars, surface.scalarRange);
    const colors = new Float32Array(positions.length);
    const sample = new THREE.Color();
    for (let i = 0; i < count; i++) sampleColormap(colormap, scalars[i], range, sample).toArray(colors, i * 3);
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  return geometry;
}

export function buildSurface(surface: SurfacePrimitive, theme: CampusTheme, planes: THREE.Plane[], materials?: CampusMaterialCache) {
  const geometry = buildSurfaceGeometry(surface);
  const vertexColors = geometry.hasAttribute("color");
  const polygonOffset = Boolean(surface.wireframeOverlay && geometry.index);
  const mesh = new THREE.Mesh(geometry, meshMaterial(surface.material ?? "accent", theme, {
    vertexColors, planes, opacity: surface.opacity, doubleSided: surface.doubleSided ?? true,
    unlit: vertexColors && surface.unlitScalar, polygonOffset,
  }, materials));

  if (polygonOffset) {
    const grid = new THREE.WireframeGeometry(geometry);
    const properties = {
      color: theme === "dark" ? "#e7f5ff" : "#102634", transparent: true,
      opacity: theme === "dark" ? 0.21 : 0.26, depthWrite: false, clippingPlanes: planes,
    };
    const create = () => new THREE.LineBasicMaterial(properties);
    const material = materials ? materials.get(JSON.stringify(["wireframe", theme, planes]), create) : create();
    const lines = new THREE.LineSegments(grid, material);
    lines.renderOrder = 1;
    mesh.add(lines);
  }
  return mesh;
}

type CurveKnot = { point: THREE.Vector3; distance: number; color: THREE.Color };

class KnotPath extends THREE.Curve<THREE.Vector3> {
  constructor(private readonly knots: CurveKnot[], private readonly closed: boolean) {
    super();
  }

  getPoint(t: number, target = new THREE.Vector3()) {
    const offset = t * (this.knots.length - 1);
    const index = Math.min(Math.floor(offset), this.knots.length - 2);
    return target.lerpVectors(this.knots[index].point, this.knots[index + 1].point, offset - index);
  }

  getTangentAt(t: number, target = new THREE.Vector3()) {
    const last = this.knots.length - 1;
    const index = Math.round(t * last);
    const point = this.knots[index].point;
    const before = this.knots[index - 1]?.point ?? (this.closed ? this.knots[last - 1].point : point);
    const after = this.knots[index + 1]?.point ?? (this.closed ? this.knots[1].point : point);
    const outgoing = new THREE.Vector3().subVectors(after, point).normalize();
    target.subVectors(point, before).normalize().add(outgoing);
    return (target.lengthSq() > EPSILON ** 2 ? target : target.copy(outgoing)).normalize();
  }
}

export function curveSampleColor(curve: CurvePrimitive, index: number, range: ScalarRange, theme: CampusTheme) {
  return curve.colors?.[index] ?? (curve.scalars?.[index] === undefined
    ? materialDefinition(curve.material ?? "accent", theme).color
    : colormapHex(curve.colormap ?? "viridis", curve.scalars[index], range));
}

function dashKnots(knots: CurveKnot[], radius: number): CurveKnot[][] {
  const end = knots.at(-1)!.distance;
  const step = Math.max(0.065, radius * 7, end / 512);
  let next = 1;
  function interpolate(distance: number): CurveKnot {
    while (next < knots.length - 1 && knots[next].distance < distance) next++;
    const a = knots[next - 1];
    const b = knots[next];
    const mix = (distance - a.distance) / (b.distance - a.distance);
    return { distance, point: a.point.clone().lerp(b.point, mix), color: a.color.clone().lerp(b.color, mix) };
  }

  const pieces: CurveKnot[][] = [];
  for (let start = 0; start < end - EPSILON; start += step) {
    const stop = Math.min(end, start + step * 0.62);
    const piece = [interpolate(start)];
    while (knots[next].distance < stop) piece.push(knots[next++]);
    piece.push(interpolate(stop));
    pieces.push(piece);
  }
  return pieces;
}

function tubeGeometry(pieces: CurveKnot[][], radius: number, vertexColors: boolean) {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const sides = 10;
  const radial = new THREE.Vector3();
  for (const piece of pieces) {
    const last = piece.length - 1;
    const closed = last > 1 && piece[0].point.distanceToSquared(piece[last].point) <= EPSILON ** 2;
    const frames = new KnotPath(piece, closed).computeFrenetFrames(last, closed);
    const base = positions.length / 3;
    for (const [i, knot] of piece.entries()) {
      for (let side = 0; side < sides; side++) {
        const theta = TAU * side / sides;
        radial.copy(frames.normals[i]).multiplyScalar(Math.cos(theta)).addScaledVector(frames.binormals[i], Math.sin(theta));
        normals.push(radial.x, radial.y, radial.z);
        positions.push(knot.point.x + radius * radial.x, knot.point.y + radius * radial.y, knot.point.z + radius * radial.z);
        if (vertexColors) colors.push(knot.color.r, knot.color.g, knot.color.b);
        if (i === 0) continue;
        const current = base + i * sides;
        const nextSide = (side + 1) % sides;
        indices.push(current - sides + side, current - sides + nextSide, current + side,
          current - sides + nextSide, current + nextSide, current + side);
      }
    }
    if (closed) continue;
    for (const [ring, sign] of [[0, -1], [last, 1]]) {
      // Duplicate cap vertices so radial and axial normals stay distinct.
      const start = positions.length / 3;
      const ringStart = base + ring * sides;
      const normal = frames.tangents[ring].clone().multiplyScalar(sign);
      const { point, color } = piece[ring];
      positions.push(point.x, point.y, point.z);
      normals.push(normal.x, normal.y, normal.z);
      if (vertexColors) colors.push(color.r, color.g, color.b);
      for (let side = 0; side < sides; side++) {
        const offset = (ringStart + side) * 3;
        positions.push(positions[offset], positions[offset + 1], positions[offset + 2]);
        normals.push(normal.x, normal.y, normal.z);
        if (vertexColors) colors.push(color.r, color.g, color.b);
        const a = start + 1 + side;
        const b = start + 1 + (side + 1) % sides;
        if (sign > 0) indices.push(start, a, b);
        else indices.push(start, b, a);
      }
    }
  }

  const geometry = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
    .setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3))
    .setIndex(indices);
  if (vertexColors) geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

export function buildCurve(curve: CurvePrimitive, theme: CampusTheme, planes: THREE.Plane[], materials?: CampusMaterialCache) {
  const knots: CurveKnot[] = [];
  const radius = curve.radius ?? (curve.kind === "tube3d" ? 0.022 : 0.013);
  if (radius <= EPSILON) return undefined;
  const range = getScalarRange(curve.scalars ?? [], curve.scalarRange);
  const colored = Boolean(curve.colors?.length || curve.scalars?.length);
  const preset = curve.material ?? "accent";
  let distance = 0;
  for (const [index, coords] of curve.points.entries()) {
    if (!coords.every(Number.isFinite)) continue;
    const point = new THREE.Vector3(...coords);
    const prior = knots.at(-1);
    if (prior) {
      const step = point.distanceTo(prior.point);
      if (step <= EPSILON) continue;
      distance += step;
    }
    const color = curve.colors?.[index] ?? materialDefinition(preset, theme).color;
    const scalar = curve.scalars?.[index];
    knots.push({ point, distance, color: !curve.colors?.[index] && scalar !== undefined
      ? sampleColormap(curve.colormap ?? "viridis", scalar, range)
      : new THREE.Color(color) });
  }
  if (knots.length < 2) return undefined;
  const pieces = curve.dashed ? dashKnots(knots, radius) : [knots];
  const material = meshMaterial(preset, theme, { planes, vertexColors: colored }, materials);
  const mesh = new THREE.Mesh(tubeGeometry(pieces, radius, colored), material);
  if (curve.arrowEnd) {
    const end = knots.at(-1)!;
    const direction = end.point.clone().sub(knots.at(-2)!.point).normalize();
    const height = Math.min(distance * 0.55, radius * 5.5);
    const material = meshMaterial({ ...materialDefinition(preset, theme), color: `#${end.color.getHexString()}` }, theme, { planes }, materials);
    const head = new THREE.Mesh(new THREE.ConeGeometry(radius * 2.35, height, 16), material);
    head.position.copy(end.point).addScaledVector(direction, -height / 2);
    head.quaternion.setFromUnitVectors(UP, direction);
    mesh.add(head);
  }
  return mesh;
}

export function resolveVector(vector: FieldVector) {
  const { origin, dir, length } = vector;
  if (!Number.isFinite(length) || length <= EPSILON || !origin.every(Number.isFinite) || !dir.every(Number.isFinite)) return undefined;
  const direction = new THREE.Vector3(...dir);
  if (direction.lengthSq() <= EPSILON ** 2) return undefined;
  direction.normalize();
  return { origin: new THREE.Vector3(...origin), direction, length };
}

export function vectorColor(field: VectorField, vector: FieldVector, range: ScalarRange, theme: CampusTheme) {
  return vector.color ?? (vector.scalar === undefined ? field.defaultColor ?? materialDefinition("primary", theme).color
    : colormapHex(field.colormap ?? "viridis", vector.scalar, range));
}

export function buildVectorField(field: VectorField, theme: CampusTheme = "light", materials?: CampusMaterialCache) {
  const vectors = field.vectors.flatMap((vector) => {
    const resolved = resolveVector(vector);
    return resolved ? [{ ...resolved, vector }] : [];
  });
  const group = new THREE.Group();
  if (vectors.length === 0) return group;
  const material = meshMaterial({ color: "#ffffff", roughness: 0.48 }, theme, undefined, materials);
  const shafts = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 10), material, vectors.length);
  const heads = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 12), material, vectors.length);
  const shaftRadius = field.shaftRadius ?? 0.012;
  const headRadius = field.headRadius ?? shaftRadius * 2.3;
  const headRatio = THREE.MathUtils.clamp(field.headLengthRatio ?? 0.24, 0.03, 0.95);
  const values = field.vectors.map((vector) => vector.scalar ?? NaN);
  const range = getScalarRange(values, field.scalarRange);
  const matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const color = new THREE.Color();
  for (const [index, item] of vectors.entries()) {
    const headLength = item.length * headRatio;
    const shaftLength = item.length - headLength;
    rotation.setFromUnitVectors(UP, item.direction);
    position.copy(item.origin).addScaledVector(item.direction, shaftLength / 2);
    shafts.setMatrixAt(index, matrix.compose(position, rotation, scale.set(shaftRadius, shaftLength, shaftRadius)));
    position.copy(item.origin).addScaledVector(item.direction, shaftLength + headLength / 2);
    heads.setMatrixAt(index, matrix.compose(position, rotation, scale.set(headRadius, headLength, headRadius)));
    color.setStyle(vectorColor(field, item.vector, range, theme));
    shafts.setColorAt(index, color);
    heads.setColorAt(index, color);
  }
  group.add(shafts, heads);
  return group;
}

export function frameVectorField(frame: CoordFrame, theme: CampusTheme): VectorField {
  const colors = theme === "dark" ? ["#ff897c", "#7cdaa6", "#78bafb"] : ["#c3453e", "#258458", "#286fb9"];
  return {
    id: frame.id,
    shaftRadius: frame.size * 0.021,
    vectors: [frame.xAxis, frame.yAxis, frame.zAxis].map((dir, i) => (
      { origin: frame.origin, dir, length: frame.size, color: colors[i] }
    )),
  };
}

export function angleArcCurve(arc: AngleArc, theme: CampusTheme): CurvePrimitive {
  const normal = new THREE.Vector3(...arc.normal).normalize();
  const start = new THREE.Vector3(...arc.startDir);
  start.addScaledVector(normal, -start.dot(normal)).normalize();
  const points: Vec3[] = [];
  if (normal.lengthSq() > EPSILON ** 2 && start.lengthSq() > EPSILON ** 2 && arc.radius > 0 && Number.isFinite(arc.angleRad)) {
    const segments = THREE.MathUtils.clamp(Math.ceil(Math.abs(arc.angleRad) * 16), 2, 120);
    const point = new THREE.Vector3();
    const center = new THREE.Vector3(...arc.center);
    for (let i = 0; i <= segments; i++) {
      point.copy(start).applyAxisAngle(normal, arc.angleRad * i / segments).multiplyScalar(arc.radius).add(center);
      points.push(point.toArray());
    }
  }
  return {
    id: arc.id, points, arrowEnd: arc.arrowEnd, radius: 0.014,
    material: { color: arc.color ?? materialDefinition("secondary", theme).color, unlit: true },
  };
}

export function sceneLabels(data: CampusSceneData, theme: CampusTheme): CampusLabel[] {
  const labels = [...data.labels];
  for (const frame of data.coordFrames) {
    const field = frameVectorField(frame, theme);
    frame.labels?.forEach((label, index) => {
      const vector = resolveVector(field.vectors[index]);
      if (!vector || !label) return;
      labels.push({ id: `${frame.id}:axis:${index}`, text: label,
        position: vector.origin.addScaledVector(vector.direction, vector.length * 1.13).toArray() });
    });
  }
  for (const arc of data.angleArcs) {
    if (!arc.label) continue;
    const { points } = angleArcCurve(arc, theme);
    const point = points[Math.floor(points.length / 2)];
    if (point) labels.push({ id: `${arc.id}:label`, position: point, text: arc.label, tone: "secondary" });
  }
  return labels;
}

export function buildParticles(particles: ParticleGroup, theme: CampusTheme, materials?: CampusMaterialCache) {
  const points = particles.points.filter((point) => point.every(Number.isFinite));
  if (!points.length || particles.radius <= EPSILON) return undefined;
  const geometry = new THREE.SphereGeometry(particles.radius, 10, 8);
  const material = meshMaterial({ color: particles.color, opacity: particles.opacity, roughness: 0.33 }, theme, undefined, materials);
  const mesh = new THREE.InstancedMesh(geometry, material, points.length);
  const matrix = new THREE.Matrix4();
  points.forEach(([x, y, z], i) => mesh.setMatrixAt(i, matrix.makeTranslation(x, y, z)));
  return mesh;
}

export function disposePrimitive(root: THREE.Object3D, disposeMaterials = true) {
  const materials = new Set<THREE.Material>();
  root.traverse((object) => {
    if (object instanceof THREE.InstancedMesh) object.dispose();
    if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
      object.geometry.dispose();
      if (!disposeMaterials) return;
      const entries: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
      entries.forEach((material) => materials.add(material));
    }
  });
  materials.forEach((material) => material.dispose());
}
