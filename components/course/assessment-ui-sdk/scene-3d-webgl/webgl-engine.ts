import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { clamp, dot, sub, type Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { SCENE_HEIGHT, SCENE_WIDTH, type SceneCamera } from "@/lib/assessment-ui-sdk/scene-3d-projection";
import { readScenePalette, ScenePrimitives } from "./primitives";
import { createWebGLResourceCheck } from "./resource-check";
import type {
  ProductionScene, ProjectedSceneLabel, ProjectedScenePoint, SceneProjectionFrame,
} from "./types";

function configureProjection(
  camera: THREE.PerspectiveCamera, frame: SceneProjectionFrame, state: SceneCamera, width: number, height: number,
) {
  const { yaw, pitch, zoom } = state;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // The SVG projection applies yaw about vertical, then pitch about screen X.
  const right: Vec3 = [cy, 0, -sy];
  const up: Vec3 = [-sy * sp, cp, -cy * sp];
  const depth: Vec3 = [sy * cp, sp, cy * cp];
  if (frame.verticalAxis === "z") {
    for (const axis of [right, up, depth]) [axis[1], axis[2]] = [-axis[2], axis[1]];
  }

  const distance = frame.extent * 5;
  let halfWidth = frame.extent / 4, halfHeight = frame.extent / 6;
  const fit = (point: Vec3, radius = 0) => {
    const local = sub(point, frame.center);
    const perspective = 1 / Math.max(0.24, 1 + dot(depth, local) / distance);
    halfWidth = Math.max(halfWidth, (Math.abs(dot(right, local)) + radius) * perspective);
    halfHeight = Math.max(halfHeight, (Math.abs(dot(up, local)) + radius) * perspective);
  };
  for (const point of frame.points) fit(point);
  for (const sphere of frame.spheres) fit(sphere.center, sphere.radius);
  const scale = Math.min(SCENE_WIDTH * 0.36 / halfWidth, SCENE_HEIGHT * 0.35 / halfHeight) * zoom;
  const cssScale = scale * Math.min(width / SCENE_WIDTH, height / SCENE_HEIGHT);

  // SVG approaches objects along positive depth with positive X on screen.
  // Reflect world Z for Three's right-handed camera and preserve face winding.
  camera.matrixAutoUpdate = false;
  camera.matrixWorldInverse.set(
    right[0], right[1], -right[2], -dot(right, frame.center),
    up[0], up[1], -up[2], -dot(up, frame.center),
    -depth[0], -depth[1], depth[2], dot(depth, frame.center) - distance,
    0, 0, 0, 1,
  );
  camera.matrix.copy(camera.matrixWorldInverse).invert();
  camera.updateMatrixWorld(true);
  const near = distance * 0.24;
  const far = distance * 3;
  const x = width * near / (2 * distance * cssScale), y = height * near / (2 * distance * cssScale);
  camera.near = near;
  camera.far = far;
  camera.projectionMatrix.makePerspective(-x, x, y, -y, near, far);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  return { distance, cssScale };
}

export function createProductionSceneCamera(
  frame: SceneProjectionFrame, state: SceneCamera, width: number = SCENE_WIDTH, height: number = SCENE_HEIGHT,
) {
  const camera = new THREE.PerspectiveCamera();
  configureProjection(camera, frame, state, width, height);
  return camera;
}

export function projectProductionPoint(
  point: Vec3, camera: THREE.Camera, width: number = SCENE_WIDTH, height: number = SCENE_HEIGHT, target = new THREE.Vector3(),
): ProjectedScenePoint {
  const { x, y, z } = target.set(point[0], point[1], -point[2]).project(camera);
  return {
    x: (x + 1) * width / 2, y: (1 - y) * height / 2, depth: z,
    visible: Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && Math.abs(x) <= 1 && Math.abs(y) <= 1 && Math.abs(z) <= 1,
  };
}

const labelOffsets = [
  [0, 0], [0, -23], [0, 23], [-38, -23], [38, -23], [-38, 23], [38, 23],
  [0, -46], [0, 46], [-68, 0], [68, 0], [-68, -46], [68, -46], [-68, 46], [68, 46],
] as const;

function projectLabels(
  labels: ProductionScene["labels"], depth: number, cssScale: number, camera: THREE.Camera, width: number, height: number,
) {
  const projected: ProjectedSceneLabel[] = [];
  const point = new THREE.Vector3();
  for (const label of labels) {
    const anchor = projectProductionPoint(label.position, camera, width, height, point);
    if (!anchor.visible) continue;
    let lift = 0;
    if (label.lift) {
      point.set(label.position[0], label.position[1], -label.position[2]).applyMatrix4(camera.matrixWorldInverse);
      lift = label.lift * cssScale * depth / -point.z;
    }
    const w = Math.min(label.axis ? 95 : 122, label.label.length * 8 + 14);
    const h = !label.axis && label.label.length > 13 ? 34 : 20;
    if (w + 6 > width || h + 6 > height) continue;
    for (const [dx, dy] of labelOffsets) {
      const x = clamp(anchor.x + dx + (label.axis ? 4 : 0), w / 2 + 3, width - w / 2 - 3);
      const y = clamp(anchor.y + dy - lift - (label.axis ? 6 : 8), h / 2 + 3, height - h / 2 - 3);
      if (projected.some(other => Math.abs(other.x - x) < (other.width + w) / 2 + 3
        && Math.abs(other.y - y) < (other.height + h) / 2 + 2)) continue;
      projected.push({ ...label, ...anchor, x, y, width: w, height: h });
      break;
    }
  }
  return projected;
}

export function createProductionWebGLEngine(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
  const window = canvas.ownerDocument.defaultView!;
  const resourceCheck = createWebGLResourceCheck(context);
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
  let shaderError = false;
  renderer.debug.checkShaderErrors = true;
  renderer.debug.onShaderError = () => { shaderError = true; };
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);

  const debug = context.getExtension("WEBGL_debug_renderer_info");
  const software = /SwiftShader/i.test(String(context.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER)));
  if (software) renderer.transmissionResolutionScale = 0.5;

  const scene = new THREE.Scene();
  const contents = new THREE.Group();
  contents.scale.z = -1;
  scene.add(contents);
  const hemisphere = new THREE.HemisphereLight("#e8f3ff", "#8295a9", 1.75);
  const key = new THREE.DirectionalLight("#fff1db", 2.45);
  const fill = new THREE.DirectionalLight("#badbff", 1.2);
  const rim = new THREE.DirectionalLight("#f2f8ff", 1.3);
  scene.add(hemisphere, key, fill, rim);

  let environment: THREE.WebGLRenderTarget | undefined;
  function buildEnvironment() {
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    try {
      resourceCheck.invalidate();
      shaderError = false;
      const target = pmrem.fromScene(room, 0.04);
      try {
        resourceCheck.assertReady();
        if (shaderError) throw new Error("Could not compile or link the WebGL environment shaders");
      } catch (error) {
        target.dispose();
        throw error;
      }
      environment = target;
      scene.environment = environment.texture;
      scene.environmentIntensity = 1.15;
    } finally {
      pmrem.dispose();
      room.dispose();
    }
  }

  try {
    buildEnvironment();
  } catch (error) {
    renderer.dispose();
    resourceCheck.clearErrors();
    throw error;
  }

  type Entry = { signature: string; object: THREE.Object3D };
  let entries = new Map<string, Entry>();
  let paletteSignature = "";
  let primitives: ScenePrimitives | undefined;
  let data: ProductionScene | undefined;
  let width: number = SCENE_WIDTH, height: number = SCENE_HEIGHT;
  let sizeDirty = true;
  let ready = false;
  const camera = new THREE.PerspectiveCamera();

  function clearScene() {
    if (primitives) {
      for (const entry of entries.values()) primitives.release(entry.object);
    }
    entries.clear();
    contents.clear();
    primitives?.prune(contents);
    data = undefined;
    ready = false;
  }

  function resize(nextWidth: number, nextHeight: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, software ? 1 : 2);
    if (sizeDirty || width !== nextWidth || height !== nextHeight || dpr !== renderer.getPixelRatio()) {
      width = nextWidth;
      height = nextHeight;
      resourceCheck.invalidate();
      renderer.setDrawingBufferSize(width, height, dpr);
      sizeDirty = false;
    }
  }

  function update(next: ProductionScene, host: HTMLElement, refreshPalette = false) {
    let nextPaletteSignature = paletteSignature;
    if (!primitives || refreshPalette) {
      const palette = readScenePalette(host);
      nextPaletteSignature = Object.values(palette).map(color => color.getHexString()).join(":");
      if (primitives) primitives.setPalette(palette);
      else primitives = new ScenePrimitives(palette);
    }
    if (next === data && paletteSignature === nextPaletteSignature) return;
    const resources = primitives;
    const incoming = new Map<string, Entry>();
    const paletteChanged = nextPaletteSignature !== paletteSignature;

    function add(id: string, descriptor: unknown, build: () => THREE.Object3D | undefined) {
      const signature = JSON.stringify(descriptor);
      const old = entries.get(id);
      if (old?.signature === signature && !paletteChanged) {
        incoming.set(id, old);
        return;
      }
      resourceCheck.invalidate();
      const object = build();
      if (object) {
        resourceCheck.trackFirstRender(object);
        incoming.set(id, { signature, object });
      }
    }

    try {
      for (const solid of next.solids) add(solid.id, solid, () => resources.solid(solid));
      for (const mesh of next.meshes) add(mesh.id, mesh, () => resources.mesh(mesh));
      for (const curve of next.curves) add(curve.id, curve, () => resources.curve(curve));
      const { center, verticalAxis } = next.projection;
      if (next.arrows.length) add("arrows", [center, next.arrows], () => resources.arrows(next.arrows, center));
      if (next.grid.length) add("grid", [center, next.grid], () => resources.grid(next.grid, center));

      const studio = (light: THREE.Object3D, x: number, y: number, z: number) => {
        if (verticalAxis === "z") light.position.set(x, -z, -y);
        else light.position.set(x, y, -z);
      };
      studio(hemisphere, 0, 1, 0);
      studio(key, 3.2, 5.4, 4);
      studio(fill, -4, 2, 1.4);
      studio(rim, 1.8, 3, -4.6);
    } catch (error) {
      for (const [id, entry] of incoming) if (entry !== entries.get(id)) resources.release(entry.object);
      resources.prune(contents);
      throw error;
    }

    for (const [id, entry] of entries) {
      if (incoming.get(id) === entry) continue;
      contents.remove(entry.object);
      resources.release(entry.object);
    }
    for (const [id, entry] of incoming) if (entries.get(id) !== entry) contents.add(entry.object);
    entries = incoming;
    data = next;
    paletteSignature = nextPaletteSignature;
    resources.prune(contents);
  }

  function suspend() {
    clearScene();
    primitives?.dispose();
    primitives = undefined;
    scene.environment = null;
    environment?.dispose();
    environment = undefined;
  }

  return {
    update,
    resize,
    clearScene,
    render(state: SceneCamera, includeLabels: boolean) {
      if (!data || context.isContextLost()) return undefined;
      const { distance, cssScale } = configureProjection(camera, data.projection, state, width, height);
      shaderError = false;
      renderer.render(scene, camera);
      if (context.isContextLost()) {
        ready = false;
        return undefined;
      }
      // Three can complete a render after a nullable allocation or failed upload.
      // Do not hide the SVG until new GPU resources have produced a valid frame.
      resourceCheck.assertReady();
      if (shaderError) throw new Error("Could not compile or link the WebGL scene shaders");
      ready = true;
      return includeLabels ? projectLabels(data.labels, distance, cssScale, camera, width, height) : [];
    },
    projectPoint(point: Vec3) { return ready ? projectProductionPoint(point, camera, width, height) : undefined; },
    suspend,
    restore() {
      // GPU render targets and cached materials are recreated after Three restores the context.
      if (!environment) buildEnvironment();
      sizeDirty = true;
    },
    dispose() {
      suspend();
      renderer.dispose();
      resourceCheck.clearErrors();
    },
  };
}
