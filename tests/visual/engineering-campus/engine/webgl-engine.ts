import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { CampusBounds, CampusCamera, CampusSceneData, Vec3 } from "../contract";
import {
  angleArcCurve, buildCurve, buildParticles, buildSolid, buildSurface, buildVectorField,
  CampusMaterialCache, disposePrimitive, frameVectorField, resolveClipPlanes,
  type CampusTheme,
} from "./primitives";

export type CampusCameraState = { position: Vec3; target: Vec3; fov: number };
export type CampusRenderStats = { drawCalls: number; triangles: number; backend: string };

const DEFAULT_FOV = 38;
const GRID_SIZE = 1;
export const campusViewport = { width: 640, height: 420 } as const;

function boundsExtent(bounds: CampusBounds) {
  return Math.max(0.25, new THREE.Vector3(...bounds.max).distanceTo(new THREE.Vector3(...bounds.min)));
}

export function campusCameraLimits(bounds: CampusBounds) {
  const extent = boundsExtent(bounds);
  return { near: extent / 700, far: extent * 20, minDistance: extent * 0.24, maxDistance: extent * 3.6 };
}

export function createCampusCamera(
  state: CampusCamera, bounds: CampusBounds, width: number = campusViewport.width, height: number = campusViewport.height,
) {
  const { near, far } = campusCameraLimits(bounds);
  const camera = new THREE.PerspectiveCamera(state.fov ?? DEFAULT_FOV, width / height, near, far);
  camera.position.set(...state.position);
  camera.lookAt(...state.target);
  camera.updateMatrixWorld();
  return camera;
}

export function createCampusOrbit(
  element: HTMLElement, home: CampusCamera, bounds: CampusBounds, draw: (camera: THREE.PerspectiveCamera) => void,
  camera = createCampusCamera(home, bounds),
  onCameraChange?: (camera: CampusCamera) => void,
) {
  const view = element.ownerDocument.defaultView!;
  const controls = new OrbitControls(camera, element);
  let frame: number | undefined;
  let settingCamera = false;

  controls.enableDamping = true;
  controls.dampingFactor = 0.11;
  controls.enablePan = true;
  controls.rotateSpeed = 0.75;
  controls.zoomSpeed = 0.8;
  controls.maxPolarAngle = Math.PI - 0.05;
  controls.minPolarAngle = 0.05;

  function render() {
    camera.updateMatrixWorld();
    draw(camera);
  }

  function tick() {
    frame = undefined;
    controls.update();
    render();
  }

  function getCameraState(): CampusCameraState {
    return { position: camera.position.toArray(), target: controls.target.toArray(), fov: camera.fov };
  }

  function notifyCameraChange() {
    onCameraChange?.(getCameraState());
  }

  function handleControlsChange() {
    if (settingCamera) return;
    notifyCameraChange();
    if (frame === undefined) frame = view.requestAnimationFrame(tick);
  }

  function setBounds(value: CampusBounds) {
    const limits = campusCameraLimits(value);
    camera.near = limits.near;
    camera.far = limits.far;
    camera.updateProjectionMatrix();
    controls.minDistance = limits.minDistance;
    controls.maxDistance = limits.maxDistance;
  }

  function setCameraState(state: CampusCamera) {
    settingCamera = true;
    // Consume pending motion before placing the camera at an exact target.
    controls.enableDamping = false;
    controls.update();
    camera.position.set(...state.position);
    camera.fov = state.fov ?? DEFAULT_FOV;
    camera.updateProjectionMatrix();
    controls.target.set(...state.target);
    controls.update();
    controls.enableDamping = true;
    settingCamera = false;
    notifyCameraChange();
  }

  function orbitBy(dTheta: number, dPhi: number) {
    if (!Number.isFinite(dTheta) || !Number.isFinite(dPhi)) return;
    const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta += dTheta;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi + dPhi, controls.minPolarAngle, controls.maxPolarAngle);
    camera.position.copy(controls.target).add(offset.setFromSpherical(spherical));
    camera.lookAt(controls.target);
    render();
    notifyCameraChange();
  }

  function setPanEnabled(enabled: boolean) {
    controls.enablePan = enabled;
    if (!enabled) {
      const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
      const homeTarget = new THREE.Vector3(...home.target);
      if (controls.target.distanceToSquared(homeTarget) > 1e-10) {
        setCameraState({
          position: homeTarget.clone().add(offset).toArray(),
          target: home.target,
          fov: camera.fov,
        });
        render();
      }
    }
  }

  setBounds(bounds);
  setCameraState(home);
  controls.addEventListener("change", handleControlsChange);
  return {
    camera, render, setBounds, orbitBy, setCameraState, getCameraState, setPanEnabled,
    reset() { setCameraState(home); render(); },
    resize(width: number, height: number) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
    dispose() {
      controls.removeEventListener("change", handleControlsChange);
      controls.dispose();
      if (frame !== undefined) view.cancelAnimationFrame(frame);
    },
  };
}

type Orbit = ReturnType<typeof createCampusOrbit>;
type EngineSession = {
  data: CampusSceneData;
  camera: CampusCamera;
  cameraState?: CampusCamera;
  theme?: CampusTheme;
  onRender?: (camera: THREE.PerspectiveCamera) => void;
  onCameraChange?: (camera: CampusCamera) => void;
};

export function createCampusWebGLEngine(canvas: HTMLCanvasElement, context: WebGL2RenderingContext) {
  const view = canvas.ownerDocument.defaultView!;
  const renderer = new THREE.WebGLRenderer({
    canvas, context, antialias: true, alpha: true, preserveDrawingBuffer: true,
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.localClippingEnabled = true;
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const debugRenderer = context.getExtension("WEBGL_debug_renderer_info");
  const backend = String(context.getParameter(debugRenderer?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER) ?? "WebGL2");
  const software = /SwiftShader/i.test(backend);
  if (software) renderer.transmissionResolutionScale = 0.5;
  const scene = new THREE.Scene();
  const contents = new THREE.Group();
  const materials = new CampusMaterialCache();
  scene.add(contents);

  const hemisphere = new THREE.HemisphereLight("#e8f3ff", "#8295a9", 1.75);
  const key = new THREE.DirectionalLight("#fff1db", 2.45);
  const fill = new THREE.DirectionalLight("#badbff", 1.2);
  const rim = new THREE.DirectionalLight("#f2f8ff", 1.3);
  key.position.set(3.2, 5.4, 4);
  fill.position.set(-4, 2, 1.4);
  rim.position.set(1.8, 3, -4.6);
  key.castShadow = true;
  key.shadow.mapSize.set(768, 768);
  key.shadow.normalBias = 0.015;
  scene.add(hemisphere, key, fill, rim);

  const grid = new THREE.GridHelper(GRID_SIZE, 20, "#597b90", "#597b90");
  grid.material.transparent = true;
  grid.material.depthWrite = false;
  grid.material.toneMapped = false;
  scene.add(grid);

  let environment: THREE.WebGLRenderTarget | undefined;
  function clearEnvironment() {
    scene.environment = null;
    environment?.dispose();
    environment = undefined;
  }

  function buildEnvironment() {
    clearEnvironment();
    const room = new RoomEnvironment();
    const pmrem = new THREE.PMREMGenerator(renderer);
    try {
      environment = pmrem.fromScene(room, 0.04);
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
    disposePrimitive(grid);
    renderer.dispose();
    throw error;
  }

  type Entry = { signature: string; object: THREE.Object3D };
  let entries = new Map<string, Entry>();
  let orbit: Orbit | undefined;
  let camera: THREE.PerspectiveCamera | undefined;
  let width: number = campusViewport.width;
  let height: number = campusViewport.height;
  let theme: CampusTheme = "light";
  let data: CampusSceneData | undefined;
  let onRender: EngineSession["onRender"];
  let initial = true;
  let frameBounds: string | undefined;
  let stats: CampusRenderStats = { backend, drawCalls: 0, triangles: 0 };

  function draw(camera: THREE.PerspectiveCamera) {
    if (context.isContextLost()) return;
    renderer.render(scene, camera);
    const { calls, triangles } = renderer.info.render;
    stats = { backend, drawCalls: calls, triangles };
    onRender?.(camera);
  }

  function resize(nextWidth: number, nextHeight: number) {
    if (nextWidth <= 0 || nextHeight <= 0) return;
    const dpr = Math.min(view.devicePixelRatio || 1, software ? 1 : 2);
    if (initial || width !== nextWidth || height !== nextHeight || dpr !== renderer.getPixelRatio()) {
      initial = false;
      width = nextWidth;
      height = nextHeight;
      renderer.setDrawingBufferSize(width, height, dpr);
    }
    orbit?.resize(width, height);
  }

  function setLayout(next: CampusSceneData) {
    const { bounds } = next;
    const boundsKey = JSON.stringify([bounds.min, bounds.max]);
    if (frameBounds !== boundsKey) {
      frameBounds = boundsKey;
      orbit?.setBounds(bounds);
      const span = Math.max(bounds.max[0] - bounds.min[0], bounds.max[2] - bounds.min[2], 1);
      grid.scale.setScalar(span * 1.3);
      grid.position.set(
        (bounds.min[0] + bounds.max[0]) / 2, bounds.min[1] - span * 0.045, (bounds.min[2] + bounds.max[2]) / 2,
      );
      const extent = boundsExtent(bounds) * 0.65;
      Object.assign(key.shadow.camera, { left: -extent, right: extent, bottom: -extent, top: extent, far: extent * 2 + 7 });
      key.shadow.camera.updateProjectionMatrix();
      renderer.shadowMap.needsUpdate = true;
    }
    grid.material.color.setStyle(theme === "dark" ? "#82a7bd" : "#597b90");
    grid.material.opacity = theme === "dark" ? 0.2 : 0.19;
    const shadows = next.solids.some((solid) => solid.castShadow) && next.solids.some((solid) => solid.receiveShadow);
    if (shadows && !renderer.shadowMap.enabled) renderer.shadowMap.needsUpdate = true;
    renderer.shadowMap.enabled = shadows;
  }

  function update(next: CampusSceneData, nextTheme = theme) {
    const incoming = new Map<string, Entry>();

    function add(key: string, factory: () => THREE.Object3D | undefined, ...parameters: unknown[]) {
      if (incoming.has(key)) return;
      const signature = JSON.stringify([nextTheme, ...parameters]);
      const old = entries.get(key);
      if (old?.signature === signature) {
        incoming.set(key, old);
        return;
      }
      const object = factory();
      if (!object) return;
      object.name = key;
      incoming.set(key, { object, signature });
    }

    function planes(indices: number[] | undefined) { return resolveClipPlanes(indices, next.clipPlanes); }

    try {
      const smallSphereRadius = software ? boundsExtent(next.bounds) * 0.012 : 0;
      for (const solid of next.solids) {
        const clipping = planes(solid.clipPlaneIndices);
        // Keep full detail for focal spheres and reduce tessellation on small hardware details.
        const detail = software && solid.kind === "sphere" && solid.radius <= smallSphereRadius ? "small-sphere" : "full";
        add(`solid:${solid.id}`, () => buildSolid(solid, nextTheme, clipping, materials, detail), solid, clipping, detail);
      }
      for (const curve of next.curves) {
        const clipping = planes(curve.clipPlaneIndices);
        add(`curve:${curve.id}`, () => buildCurve(curve, nextTheme, clipping, materials), curve, clipping);
      }
      for (const surface of next.surfaces) {
        const clipping = planes(surface.clipPlaneIndices);
        add(`surface:${surface.id}`, () => buildSurface(surface, nextTheme, clipping, materials), surface, clipping);
      }
      for (const field of next.vectorFields) {
        add(`field:${field.id}`, () => buildVectorField(field, nextTheme, materials), field);
      }
      for (const frame of next.coordFrames) {
        add(`frame:${frame.id}`, () => buildVectorField(frameVectorField(frame, nextTheme), nextTheme, materials), frame);
      }
      for (const arc of next.angleArcs) {
        add(`arc:${arc.id}`, () => buildCurve(angleArcCurve(arc, nextTheme), nextTheme, [], materials), arc);
      }
      for (const particles of next.particles ?? []) {
        add(`particles:${particles.id}`, () => buildParticles(particles, nextTheme, materials), particles);
      }
    } catch (error) {
      for (const [key, entry] of incoming) {
        if (entry !== entries.get(key)) disposePrimitive(entry.object, false);
      }
      materials.prune(contents);
      throw error;
    }

    for (const [key, entry] of incoming) {
      if (entries.get(key) === entry) continue;
      contents.add(entry.object);
      if (entry.object.castShadow) renderer.shadowMap.needsUpdate = true;
    }
    for (const [key, entry] of entries) {
      if (incoming.get(key) === entry) continue;
      contents.remove(entry.object);
      disposePrimitive(entry.object, false);
      if (entry.object.castShadow) renderer.shadowMap.needsUpdate = true;
    }
    entries = incoming;
    data = next;
    theme = nextTheme;
    setLayout(next);
    orbit?.render();
    materials.prune(contents);
  }

  function stop() {
    // Retain the last scene and its GPU resources for the next lease.
    orbit?.dispose();
    orbit = undefined;
    onRender = undefined;
    stats = { backend, drawCalls: 0, triangles: 0 };
  }

  function releaseResources() {
    stop();
    entries.forEach(({ object }) => disposePrimitive(object, false));
    entries.clear();
    contents.clear();
    data = undefined;
    frameBounds = undefined;
    materials.dispose();
    clearEnvironment();
    disposePrimitive(grid);
    key.shadow.dispose();
    key.shadow.map = null;
    key.shadow.mapPass = null;
  }

  return {
    start(session: EngineSession) {
      stop();
      onRender = session.onRender;
      // Three.js keys its transmission render target by camera.
      orbit = createCampusOrbit(canvas, session.camera, session.data.bounds, draw, camera, session.onCameraChange);
      camera = orbit.camera;
      resize(width, height);
      if (session.cameraState) orbit.setCameraState(session.cameraState);
      update(session.data, session.theme ?? "light");
    },
    update,
    resize(nextWidth: number, nextHeight: number) { resize(nextWidth, nextHeight); orbit?.render(); },
    setTheme(value: CampusTheme) { if (data && value !== theme) update(data, value); },
    orbitBy(dTheta: number, dPhi: number) { orbit?.orbitBy(dTheta, dPhi); },
    reset() { orbit?.reset(); },
    getCameraState() { return orbit?.getCameraState(); },
    setCameraState(state: CampusCamera) { orbit?.setCameraState(state); orbit?.render(); },
    setPanEnabled(enabled: boolean) { orbit?.setPanEnabled(enabled); },
    getStats() { return stats; },
    suspend: releaseResources,
    restore() {
      buildEnvironment();
      initial = true;
      resize(width, height);
      orbit?.render();
    },
    stop,
    dispose() {
      releaseResources();
      renderer.dispose();
    },
  };
}
