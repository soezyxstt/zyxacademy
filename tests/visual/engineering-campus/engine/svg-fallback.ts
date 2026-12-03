import * as THREE from "three";
import type { CampusCamera, CampusSceneData, CurvePrimitive, Vec3, VectorField } from "../contract";
import { colormapHex, getScalarRange } from "./colormaps";
import { projectCampusPoint } from "./labels";
import {
  angleArcCurve, buildSolidGeometry, curveSampleColor, fallbackOpacity, frameVectorField,
  materialDefinition, resolveClipPlanes, resolveVector, sceneLabels, vectorColor, type CampusTheme,
} from "./primitives";
import { campusViewport, createCampusCamera } from "./webgl-engine";

export type SvgFallbackOptions = {
  width?: number;
  height?: number;
  theme?: CampusTheme;
  ariaLabel?: string;
  includeLabels?: boolean;
};

const escapeXml = (value: string) => value.replace(/[&<>"']/g, (character) => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" }[character]!
));
const px = (value: number) => value.toFixed(2);
const LIGHT = new THREE.Vector3(0.42, 0.77, 0.48).normalize();
type Mark = { z: number; markup: string };
type ScreenPoint = { x: number; y: number; z: number };
const pointString = (point: ScreenPoint) => `${px(point.x)},${px(point.y)}`;
const isFinitePoint = (point: THREE.Vector3) => Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);

function clipPolygon(points: THREE.Vector3[], planes: THREE.Plane[]) {
  let clipped = points;
  for (const plane of planes) {
    if (clipped.length < 3) return [];
    const output: THREE.Vector3[] = [];
    let prior = clipped.at(-1)!;
    let priorDistance = plane.distanceToPoint(prior);
    for (const current of clipped) {
      const distance = plane.distanceToPoint(current);
      if ((priorDistance >= 0) !== (distance >= 0)) {
        output.push(prior.clone().lerp(current, priorDistance / (priorDistance - distance)));
      }
      if (distance >= 0) output.push(current);
      prior = current;
      priorDistance = distance;
    }
    clipped = output;
  }
  return clipped;
}

function clipLine(a: THREE.Vector3, b: THREE.Vector3, planes: THREE.Plane[]) {
  let start = 0;
  let end = 1;
  for (const plane of planes) {
    const da = plane.distanceToPoint(a);
    const db = plane.distanceToPoint(b);
    if (da < 0 && db < 0) return undefined;
    if (da < 0) start = Math.max(start, da / (da - db));
    if (db < 0) end = Math.min(end, da / (da - db));
    if (start >= end) return undefined;
  }
  return [a.clone().lerp(b, start), a.clone().lerp(b, end)] as const;
}

export function renderSvgFallback(
  data: CampusSceneData,
  view: CampusCamera | THREE.PerspectiveCamera,
  options: SvgFallbackOptions = {},
) {
  const { width = campusViewport.width, height = campusViewport.height,
    theme = "light", ariaLabel = "Diagram 3D", includeLabels = true } = options;
  const camera = view instanceof THREE.PerspectiveCamera ? view : createCampusCamera(view, data.bounds, width, height);
  camera.updateMatrixWorld();
  const matrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(matrix).planes;
  const marks: Mark[] = [];
  const grid: Mark[] = [];

  const project = (point: THREE.Vector3): ScreenPoint => {
    const ndc = point.clone().applyMatrix4(matrix);
    return { x: (ndc.x + 1) * width / 2, y: (1 - ndc.y) * height / 2, z: ndc.z };
  };

  function face(points: THREE.Vector3[], paint: string, opacity: number, planes: THREE.Plane[], wireframe = false) {
    if (opacity <= 0 || points.some((point) => !isFinitePoint(point))) return;
    const projected = clipPolygon(points, planes).map(project);
    if (projected.length < 3 || projected.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z))) return;
    const color = escapeXml(paint);
    const fill = wireframe ? "none" : color;
    const area = projected.reduce((sum, { x, y }, i) => {
      const next = projected[(i + 1) % projected.length];
      return sum + x * next.y - y * next.x;
    }, 0);
    if (Math.abs(area) < 0.025) return;
    marks.push({
      z: projected.reduce((sum, point) => sum + point.z, 0) / projected.length,
      markup: `<polygon points="${projected.map(pointString).join(" ")}" fill="${fill}" stroke="${color}" stroke-width="${wireframe ? 0.75 : opacity >= 1 ? 0.3 : 0}" opacity="${px(opacity)}"/>`,
    });
  }

  function line(
    a: THREE.Vector3, b: THREE.Vector3, color: string, thickness: number, planes: THREE.Plane[],
    { dashOffset, arrow = false, opacity = 1, output = marks }:
      { dashOffset?: number; arrow?: boolean; opacity?: number; output?: Mark[] } = {},
  ) {
    if (!isFinitePoint(a) || !isFinitePoint(b)) return;
    const clipped = clipLine(a, b, planes);
    if (!clipped) return;
    const [start, stop] = clipped.map(project);
    const distance = Math.hypot(stop.x - start.x, stop.y - start.y);
    if (!Number.isFinite(distance) || distance < 0.05) return;
    const stroke = escapeXml(color);
    const dash = dashOffset === undefined ? "" : ` stroke-dasharray="4 4" stroke-dashoffset="${px(dashOffset)}"`;
    let markup = `<path d="M${pointString(start)}L${pointString(stop)}" fill="none" stroke="${stroke}" stroke-width="${px(thickness)}" stroke-linecap="round" opacity="${px(opacity)}"${dash}/>`;
    if (arrow && clipped[1].distanceToSquared(b) < 1e-12) {
      const dx = (stop.x - start.x) / distance;
      const dy = (stop.y - start.y) / distance;
      const size = Math.min(distance * 0.55, Math.max(4.5, thickness * 3.2));
      const left = { x: stop.x - size * dx - size * 0.43 * dy, y: stop.y - size * dy + size * 0.43 * dx, z: stop.z };
      const right = { x: stop.x - size * dx + size * 0.43 * dy, y: stop.y - size * dy - size * 0.43 * dx, z: stop.z };
      markup += `<polygon points="${pointString(stop)} ${pointString(left)} ${pointString(right)}" fill="${stroke}"/>`;
    }
    output.push({ z: (start.z + stop.z) / 2 - 0.000002, markup });
  }

  function sphere(center: THREE.Vector3, radius: number, color: string, opacity: number) {
    if (!isFinitePoint(center) || radius <= 0 || frustum.some((plane) => plane.distanceToPoint(center) < 0)) return;
    const anchor = project(center);
    const edge = project(center.clone().add(new THREE.Vector3(1, 0, 0).transformDirection(camera.matrixWorld).multiplyScalar(radius)));
    const size = Math.hypot(anchor.x - edge.x, anchor.y - edge.y);
    if (!Number.isFinite(size) || size < 0.2) return;
    marks.push({ z: anchor.z, markup: `<circle cx="${px(anchor.x)}" cy="${px(anchor.y)}" r="${px(size)}" fill="${escapeXml(color)}" opacity="${px(opacity)}"/>` });
  }

  const planesFor = (indices?: number[]) => [...frustum, ...resolveClipPlanes(indices, data.clipPlanes)];

  const { min, max } = data.bounds;
  const span = Math.max(max[0] - min[0], max[2] - min[2], 1);
  const halfGrid = span * 0.65;
  const gridY = min[1] - span * 0.045;
  const xGrid = (min[0] + max[0]) / 2;
  const zGrid = (min[2] + max[2]) / 2;
  const gridColor = theme === "dark" ? "#82a7bd" : "#597b90";
  for (let i = -10; i <= 10; i++) {
    const offset = halfGrid * i / 10;
    const style = { opacity: theme === "dark" ? 0.2 : 0.19, output: grid };
    line(new THREE.Vector3(xGrid + offset, gridY, zGrid - halfGrid), new THREE.Vector3(xGrid + offset, gridY, zGrid + halfGrid), gridColor, 0.7, frustum, style);
    line(new THREE.Vector3(xGrid - halfGrid, gridY, zGrid + offset), new THREE.Vector3(xGrid + halfGrid, gridY, zGrid + offset), gridColor, 0.7, frustum, style);
  }

  for (const solid of data.solids) {
    const built = buildSolidGeometry(solid, "svg");
    if (!built) continue;
    const { geometry, position, quaternion, doubleSided } = built;
    const material = materialDefinition(solid.material, theme);
    const opacity = fallbackOpacity(solid.material) ?? 1;
    const planes = planesFor(solid.clipPlaneIndices);
    const tris = geometry.index;
    const positions = geometry.getAttribute("position");
    const normals = geometry.getAttribute("normal");
    if (positions) {
      const vertices = Array.from({ length: positions.count }, (_, i) =>
        new THREE.Vector3().fromBufferAttribute(positions, i).applyQuaternion(quaternion).add(position),
      );
      const count = tris?.count ?? positions.count;
      const normal = new THREE.Vector3();
      const edge = new THREE.Vector3();
      const lightNormal = new THREE.Vector3();
      const color = new THREE.Color(material.color);
      const tint = new THREE.Color();
      for (let i = 0; i + 2 < count; i += 3) {
        const indices = tris ? [tris.getX(i), tris.getX(i + 1), tris.getX(i + 2)] : [i, i + 1, i + 2];
        const [a, b, c] = indices.map((index) => vertices[index]);
        normal.subVectors(b, a).cross(edge.subVectors(c, a));
        const front = normal.dot(edge.subVectors(camera.position, a)) > 0;
        if (!front && !doubleSided && opacity >= 1) continue;
        if (normals) {
          normal.set(0, 0, 0);
          for (const index of indices) normal.add(lightNormal.fromBufferAttribute(normals, index));
          normal.applyQuaternion(quaternion);
        }
        normal.normalize();
        if (!front) normal.negate();
        const light = material.unlit ? 1 : 0.55 + 0.59 * Math.max(0, normal.dot(LIGHT));
        face([a, b, c], `#${tint.copy(color).multiplyScalar(light).getHexString()}`, opacity, planes, material.wireframe);
      }
    }
    geometry.dispose();
  }

  function renderCurve(curve: CurvePrimitive) {
    const planes = planesFor(curve.clipPlaneIndices);
    const opacity = fallbackOpacity(curve.material) ?? 1;
    const range = getScalarRange(curve.scalars ?? [], curve.scalarRange);
    const points = curve.points.map((point) => new THREE.Vector3(...point));
    const radius = curve.radius ?? (curve.kind === "tube3d" ? 0.022 : 0.013);
    let dashOffset = 0;
    for (let i = 1; i < points.length; i++) {
      const distance = Math.max(camera.near, -points[i - 1].clone().applyMatrix4(camera.matrixWorldInverse).z);
      const thickness = THREE.MathUtils.clamp(radius * height * camera.projectionMatrix.elements[5] / distance, 0.85, 18);
      line(points[i - 1], points[i], curveSampleColor(curve, i, range, theme), thickness, planes,
        { dashOffset: curve.dashed ? dashOffset : undefined, arrow: curve.arrowEnd && i === points.length - 1, opacity });
      if (curve.dashed) {
        const a = project(points[i - 1]);
        const b = project(points[i]);
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (Number.isFinite(length)) dashOffset = (dashOffset - length) % 8;
      }
    }
  }

  for (const curve of data.curves) renderCurve(curve);

  for (const surface of data.surfaces) {
    const { positions, scalars, uCount, vCount, colormap = "viridis", material, wireframeOverlay } = surface;
    if (!Number.isInteger(uCount) || !Number.isInteger(vCount) || uCount < 2 || vCount < 2 || positions.length !== uCount * vCount * 3) continue;
    const validScalars = scalars?.length === uCount * vCount ? scalars : undefined;
    const opacity = surface.opacity ?? fallbackOpacity(material) ?? 1;
    const range = getScalarRange(validScalars ?? [], surface.scalarRange);
    const base = materialDefinition(material ?? "accent", theme).color;
    const planes = planesFor(surface.clipPlaneIndices);
    const stride = Math.max(1, Math.ceil(Math.max(uCount, vCount) / 25));
    const contour = theme === "dark" ? "#c5d8e7" : "#304e63";
    const vertex = (index: number) => new THREE.Vector3().fromArray(positions, index * 3);
    for (let v = 0; v < vCount - 1; v += stride) {
      for (let u = 0; u < uCount - 1; u += stride) {
        const nextU = Math.min(u + stride, uCount - 1);
        const nextV = Math.min(v + stride, vCount - 1);
        const indices = [v * uCount + u, v * uCount + nextU, nextV * uCount + nextU, nextV * uCount + u];
        const [a, b, c, d] = indices.map(vertex);
        const normal = b.clone().sub(a).cross(d.clone().sub(a));
        const front = normal.dot(camera.position.clone().sub(a)) > 0;
        if (!front && surface.doubleSided === false) continue;
        const value = validScalars ? indices.reduce((sum, index) => sum + validScalars[index], 0) / 4 : 0;
        const color = validScalars ? colormapHex(colormap, value, range) : base;
        face([a, b, c, d], color, opacity, planes);
        if (wireframeOverlay) {
          line(a, b, contour, 0.55, planes, { opacity: 0.38 });
          line(a, d, contour, 0.55, planes, { opacity: 0.38 });
          if (nextU === uCount - 1) line(b, c, contour, 0.55, planes, { opacity: 0.38 });
          if (nextV === vCount - 1) line(d, c, contour, 0.55, planes, { opacity: 0.38 });
        }
      }
    }
  }

  function renderField(field: VectorField) {
    const range = getScalarRange(field.vectors.map(({ scalar }) => scalar ?? NaN), field.scalarRange);
    for (const vector of field.vectors) {
      const resolved = resolveVector(vector);
      if (!resolved) continue;
      const { origin, direction, length } = resolved;
      const target = origin.clone().addScaledVector(direction, length);
      const depth = Math.max(camera.near, -origin.clone().applyMatrix4(camera.matrixWorldInverse).z);
      const thickness = THREE.MathUtils.clamp((field.shaftRadius ?? 0.012) * height * camera.projectionMatrix.elements[5] / depth, 0.9, 9);
      line(origin, target, vectorColor(field, vector, range, theme), thickness, frustum, { arrow: true });
    }
  }

  for (const field of data.vectorFields) renderField(field);
  for (const frame of data.coordFrames) renderField(frameVectorField(frame, theme));
  for (const arc of data.angleArcs) renderCurve(angleArcCurve(arc, theme));
  for (const particles of data.particles ?? []) {
    for (const point of particles.points) sphere(new THREE.Vector3(...point), particles.radius, particles.color, particles.opacity ?? 1);
  }

  const labelMarkup = includeLabels ? sceneLabels(data, theme).map((label) => {
    const text = label.text || label.tex;
    const anchor = projectCampusPoint(label.position, camera, width, height);
    if (!text || !anchor.visible) return "";
    const color = theme === "dark" ? "#edf4fa" : "#263641";
    const outline = theme === "dark" ? "#17222b" : "#f5f8fa";
    return `<text x="${px(anchor.x)}" y="${px(anchor.y)}" text-anchor="middle" dominant-baseline="middle" fill="${color}" stroke="${outline}" stroke-width="3" stroke-linejoin="round" paint-order="stroke" font-size="12" font-weight="600">${escapeXml(text)}</text>`;
  }).join("") : "";

  marks.sort((a, b) => b.z - a.z);
  const title = escapeXml(ariaLabel);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" height="100%" role="img" aria-label="${title}" style="display:block"><title>${title}</title>${grid.map(({ markup }) => markup).join("")}${marks.map(({ markup }) => markup).join("")}${labelMarkup}</svg>`;
}
