import * as THREE from "three";
import type { Mark, SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { dot, type Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import { SCENE_HEIGHT, SCENE_WIDTH, scenePaint, type SceneCamera } from "../../../lib/assessment-ui-sdk/scene-3d-projection";
import { fitCamera } from "./camera";

const colors = {
  foreground: "#20353e",
  muted: "#79939a",
  primary: "#167e99",
  secondary: "#c46a17",
  success: "#257553",
  error: "#ab382e",
  warning: "#a47315",
};

export function activateScene(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
  renderer.setPixelRatio(2);
  renderer.setSize(SCENE_WIDTH, SCENE_HEIGHT, false);
  renderer.setClearColor("#eff5f5", 0);

  const scene = new THREE.Scene();
  const contents = new THREE.Group();
  scene.add(contents);
  const camera = new THREE.PerspectiveCamera();
  camera.matrixWorldAutoUpdate = false;

  function clear() {
    for (const child of [...contents.children] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[]) {
      child.geometry.dispose();
      child.material.dispose();
      contents.remove(child);
    }
  }

  const tokens = getComputedStyle(document.documentElement);
  // Application theme tokens can use OKLCH, which Three.js does not parse.
  const sampler = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const palette = new Map<string, THREE.Color>();
  function color(paint: Mark["paint"]) {
    const cssPaint = scenePaint(paint);
    const fallback = typeof paint === "string" ? colors[paint] : colors.muted;
    const style = cssPaint.startsWith("var(")
      ? tokens.getPropertyValue(cssPaint.slice(4, -1)).trim() || fallback
      : cssPaint;
    const cached = palette.get(style);
    if (cached) return cached;
    const rendered = new THREE.Color();
    if (style.startsWith("#")) {
      rendered.setStyle(style);
    } else if (sampler && CSS.supports("color", style)) {
      sampler.clearRect(0, 0, 1, 1);
      sampler.fillStyle = style;
      sampler.fillRect(0, 0, 1, 1);
      const [red, green, blue] = sampler.getImageData(0, 0, 1, 1).data;
      rendered.setRGB(red / 255, green / 255, blue / 255, THREE.SRGBColorSpace);
    } else {
      rendered.setStyle(fallback);
    }
    palette.set(style, rendered);
    return rendered;
  }

  function mesh(geometry: THREE.BufferGeometry, mark: Exclude<Mark, { kind: "text" }>) {
    const opacity = mark.opacity ?? 1;
    const material = new THREE.MeshBasicMaterial({
      color: color(mark.paint), transparent: opacity < 1, opacity,
      depthWrite: opacity === 1, side: THREE.DoubleSide,
    });
    const object = new THREE.Mesh(geometry, material);
    contents.add(object);
    return object;
  }

  function place(frame: SceneFrame, state: SceneCamera) {
    const { right, up, forward, center, distance, scale } = fitCamera(frame, state);
    camera.near = distance / 100;
    camera.far = distance * 3;
    camera.aspect = SCENE_WIDTH / SCENE_HEIGHT;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(SCENE_HEIGHT / (2 * distance * scale)));
    camera.updateProjectionMatrix();

    camera.matrixWorldInverse.set(
      ...right, -dot(right, center),
      ...up, -dot(up, center),
      -forward[0], -forward[1], -forward[2], dot(forward, center) - distance,
      0, 0, 0, 1,
    );
    camera.matrixWorld.copy(camera.matrixWorldInverse).invert();
    return Math.min(1, distance / 15);
  }

  function draw(frame: SceneFrame, state: SceneCamera, updateGeometry: boolean) {
    const strokeScale = place(frame, state);
    if (updateGeometry) {
      clear();
      const vector = (coordinates: Vec3) => new THREE.Vector3(...coordinates);
      for (const mark of frame.marks) {
        if (mark.kind === "text") continue;
        if (mark.kind === "ball") {
          const ball = mesh(new THREE.SphereGeometry(mark.radius || 0.025, 16, 12), mark);
          ball.position.copy(vector(mark.center));
          continue;
        }
        if (mark.kind === "face") {
          const positions = [];
          for (let i = 1; i < mark.points.length - 1; i++) {
            positions.push(...mark.points[0], ...mark.points[i], ...mark.points[i + 1]);
          }
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
          const surface = mesh(geometry, mark);
          const normal = vector(mark.points[1]).sub(vector(mark.points[0])).cross(vector(mark.points[2]).sub(vector(mark.points[0]))).normalize();
          const lift = 0.17 * Math.abs(normal.dot(new THREE.Vector3(0.27, 0.75, -0.6))) - 0.13;
          if (typeof mark.paint === "string") surface.material.color.multiplyScalar(1 + lift);
          continue;
        }
        const path = new THREE.CurvePath<THREE.Vector3>();
        for (let i = 1; i < mark.points.length; i++) {
          const a = vector(mark.points[i - 1]), b = vector(mark.points[i]);
          if (a.distanceToSquared(b) > 1e-10) path.add(new THREE.LineCurve3(a, b));
        }
        if (!path.curves.length) continue;
        const length = path.getLength();
        const radius = (mark.width ?? 1.5) * 0.008 * strokeScale;
        mesh(new THREE.TubeGeometry(path, path.curves.length, radius, 5, false), mark);
        if (mark.arrow) {
          const end = path.getPoint(1);
          const direction = end.clone().sub(path.getPoint(Math.max(0, 1 - 0.07 / length))).normalize();
          const height = Math.min(0.16 * strokeScale, length * 0.55);
          const head = mesh(new THREE.ConeGeometry(radius * 2.6, height, 12), mark);
          head.position.copy(end).addScaledVector(direction, -height / 2);
          head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
        }
      }
    }
    renderer.render(scene, camera);
  }

  function project(point: Vec3) {
    const ndc = new THREE.Vector3(...point).project(camera);
    return { x: (ndc.x + 1) * SCENE_WIDTH / 2, y: (1 - ndc.y) * SCENE_HEIGHT / 2 };
  }

  return {
    draw, project,
    dispose() {
      clear();
      renderer.dispose();
    },
  };
}
