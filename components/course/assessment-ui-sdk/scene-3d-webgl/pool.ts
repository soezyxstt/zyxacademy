import { clamp } from "@/lib/assessment-ui-sdk/scene-3d-model";
import type {
  ProductionRenderMode, ProductionScene, ProductionWebGLOptions, ProductionWebGLLease, SceneCamera,
} from "./types";

declare global {
  interface Window {
    __ZYX_SCENE3D_FORCE_SVG__?: boolean;
    /** Call with false to restore the simulated loss. */
    __ZYX_SCENE3D_SIMULATE_CONTEXT_LOSS__?: (lost?: boolean) => void;
  }
}

type Engine = ReturnType<typeof import("./webgl-engine").createProductionWebGLEngine>;
type Lease = {
  container: HTMLElement;
  options: Omit<ProductionWebGLOptions, "data" | "camera">;
  data: ProductionScene;
  camera: SceneCamera;
  mode: ProductionRenderMode;
  failed: boolean;
};
const pools = new WeakMap<Document, ReturnType<typeof createDocumentPool>>();

function createDocumentPool(document: Document, view: Window & typeof globalThis) {
  const canvas = document.createElement("canvas");
  canvas.dataset.scene3dWebgl = "";
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, {
    position: "absolute", inset: "0", width: "100%", height: "100%", display: "none",
    touchAction: "none", userSelect: "none",
  });
  const leases = new Set<Lease>();
  const pointers = new Map<number, { x: number; y: number }>();
  let active: Lease | undefined;
  let engine: Engine | undefined;
  let context: WebGL2RenderingContext | undefined;
  let extension: WEBGL_lose_context | null = null;
  let generation = 0;
  let pending: number | undefined;
  let loading: number | undefined;
  let resize: ResizeObserver | undefined;
  let theme: MutationObserver | undefined;
  let refreshPalette = true;
  let lost = false;
  let simulated = false;
  let restoring = false;
  let unavailable = false;

  function clearPointers() {
    for (const pointer of pointers.keys()) {
      if (canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
    }
    pointers.clear();
    canvas.style.cursor = "grab";
  }

  function showSvg(lease: Lease) {
    const changed = lease.mode === "webgl";
    lease.mode = "svg";
    if (active === lease) {
      clearPointers();
      canvas.style.display = "none";
      canvas.remove();
      engine?.clearScene();
    }
    if (changed) {
      lease.options.onProjectedLabels?.([]);
      lease.options.onModeChange?.("svg");
    }
  }

  function fail(lease: Lease) {
    lease.failed = true;
    showSvg(lease);
  }

  function blocked(lease: Lease) {
    return lost || unavailable || lease.failed || Boolean(view.__ZYX_SCENE3D_FORCE_SVG__);
  }

  function draw(lease: Lease, token: number) {
    if (active !== lease || generation !== token || !engine || blocked(lease)) return;
    const width = lease.container.clientWidth, height = lease.container.clientHeight;
    if (width <= 0 || height <= 0) {
      showSvg(lease);
      return;
    }
    try {
      if (canvas.parentNode !== lease.container) lease.container.prepend(canvas);
      const interactive = lease.options.interactive !== false;
      canvas.style.pointerEvents = interactive ? "auto" : "none";
      canvas.style.cursor = interactive ? (pointers.size ? "grabbing" : "grab") : "";
      engine.resize(width, height);
      engine.update(lease.data, lease.container, refreshPalette);
      refreshPalette = false;
      const labels = engine.render(lease.camera, Boolean(lease.options.onProjectedLabels));
      if (!labels) {
        showSvg(lease);
        return;
      }
      canvas.style.display = "block";
      const changed = lease.mode === "svg";
      lease.mode = "webgl";
      lease.options.onProjectedLabels?.(labels);
      if (changed && active === lease && generation === token) lease.options.onModeChange?.("webgl");
    } catch {
      fail(lease);
      // Discard cached programs so a retry can compile them on the same context.
      engine?.dispose();
      engine = undefined;
    }
  }

  async function start(lease: Lease, token: number) {
    if (loading === token) return;
    loading = token;
    try {
      const { createProductionWebGLEngine } = await import("./webgl-engine");
      if (active !== lease || generation !== token || blocked(lease)) return;
      if (!context) {
        context = canvas.getContext("webgl2", { alpha: true, antialias: true, depth: true }) ?? undefined;
        if (!context) {
          unavailable = true;
          return;
        }
        extension = context.getExtension("WEBGL_lose_context");
      }
      if (context.isContextLost()) return;
      engine ??= createProductionWebGLEngine(canvas, context);
      draw(lease, token);
    } catch {
      if (active === lease && generation === token) fail(lease);
    } finally {
      if (loading === token) loading = undefined;
    }
  }

  function schedule() {
    const lease = active;
    if (!lease) return;
    if (blocked(lease)) {
      if (lease.mode === "webgl") showSvg(lease);
      return;
    }
    if (pending !== undefined) return;
    const token = generation;
    pending = view.requestAnimationFrame(() => {
      pending = undefined;
      if (active !== lease || generation !== token || blocked(lease)) return;
      if (engine) draw(lease, token);
      else if (lease.container.clientWidth > 0 && lease.container.clientHeight > 0) void start(lease, token);
    });
  }

  function claim(next: Lease | undefined) {
    if (active === next) return;
    const token = ++generation;
    if (pending !== undefined) view.cancelAnimationFrame(pending);
    pending = undefined;
    resize?.disconnect();
    theme?.disconnect();
    view.removeEventListener("resize", schedule);
    const previous = active;
    if (previous) {
      showSvg(previous);
      active = undefined;
      previous.options.onLeaseChange?.(false);
    }
    if (token !== generation || !next || !leases.has(next)) return;
    active = next;
    refreshPalette = true;
    if (view.ResizeObserver) {
      resize ??= new view.ResizeObserver(schedule);
      resize.observe(next.container);
    }
    if (view.MutationObserver) {
      theme ??= new view.MutationObserver(() => {
        refreshPalette = true;
        schedule();
      });
      theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    }
    view.addEventListener("resize", schedule);
    next.options.onLeaseChange?.(true);
    schedule();
  }

  function recoverContext() {
    if (!restoring) return;
    view.setTimeout(() => {
      if (restoring && lost && context?.isContextLost()) {
        restoring = false;
        extension?.restoreContext();
      }
    }, 0);
  }

  function enterLoss() {
    lost = true;
    if (active) showSvg(active);
    if (context?.isContextLost()) engine?.suspend();
    recoverContext();
  }

  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    enterLoss();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    // Let Three's restoration listener reinitialize renderer internals first.
    view.setTimeout(() => {
      if (context?.isContextLost()) return;
      lost = false;
      simulated = false;
      restoring = false;
      extension = context?.getExtension("WEBGL_lose_context") ?? null;
      try {
        engine?.restore();
        if (active) active.failed = false;
        schedule();
      } catch {
        engine?.dispose();
        engine = undefined;
        if (active) fail(active);
      }
    }, 0);
  });
  view.__ZYX_SCENE3D_SIMULATE_CONTEXT_LOSS__ = (value = true) => {
    if (value && !lost) {
      simulated = true;
      extension?.loseContext();
      enterLoss();
    } else if (!value && simulated) {
      if (extension && context?.isContextLost()) {
        restoring = true;
        recoverContext();
      } else {
        lost = false;
        simulated = false;
        schedule();
      }
    }
  };

  function cameraChange(lease: Lease, camera: SceneCamera) {
    if (camera.yaw === lease.camera.yaw && camera.pitch === lease.camera.pitch && camera.zoom === lease.camera.zoom) return;
    lease.camera = camera;
    lease.options.onCameraChange?.(camera);
    schedule();
  }

  canvas.addEventListener("pointerdown", event => {
    if (!active || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.stopPropagation();
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.style.cursor = "grabbing";
  });
  canvas.addEventListener("pointermove", event => {
    const previous = pointers.get(event.pointerId);
    if (!previous || !active) return;
    event.stopPropagation();
    const { clientX: x, clientY: y } = event;
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    pointers.set(event.pointerId, { x, y });
    const camera = active.camera;
    if (other) {
      const before = Math.hypot(previous.x - other.x, previous.y - other.y);
      const after = Math.hypot(x - other.x, y - other.y);
      if (before > 0) cameraChange(active, { ...camera, zoom: clamp(camera.zoom * after / before, 0.5, 2.4) });
    } else {
      cameraChange(active, { ...camera, yaw: camera.yaw + (x - previous.x) * 0.012,
        pitch: clamp(camera.pitch + (y - previous.y) * 0.012, -1.4, 1.4) });
    }
  });
  function endPointer(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) return;
    event.stopPropagation();
    if (pointers.size === 0) canvas.style.cursor = "grab";
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  canvas.addEventListener("lostpointercapture", endPointer);
  canvas.addEventListener("wheel", event => {
    if (!active || event.deltaY === 0) return;
    event.preventDefault();
    event.stopPropagation();
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1);
    const { camera } = active;
    cameraChange(active, { ...camera, zoom: clamp(camera.zoom * Math.exp(-pixels * 0.002), 0.5, 2.4) });
  }, { passive: false });

  return {
    lease(container: HTMLElement, { data, camera, ...options }: ProductionWebGLOptions): ProductionWebGLLease {
      const lease: Lease = { container, options, data, camera, mode: "svg", failed: false };
      leases.add(lease);
      options.onModeChange?.("svg");
      claim(lease);
      return {
        update(data) {
          if (!leases.has(lease)) return;
          lease.data = data;
          if (active === lease) schedule();
        },
        setCameraState(camera) {
          if (!leases.has(lease)) return;
          if (camera.yaw === lease.camera.yaw && camera.pitch === lease.camera.pitch && camera.zoom === lease.camera.zoom) return;
          lease.camera = camera;
          if (active === lease) schedule();
        },
        getCameraState() { return lease.camera; },
        projectPoint(point) { return active === lease && lease.mode === "webgl" ? engine?.projectPoint(point) : undefined; },
        getMode() { return lease.mode; },
        retryWebGL() {
          if (!leases.delete(lease)) return;
          leases.add(lease);
          lease.failed = false;
          unavailable = false;
          claim(lease);
          schedule();
        },
        release() {
          if (!leases.delete(lease)) return;
          if (active === lease) claim([...leases].at(-1));
        },
      };
    },
  };
}

/** The container provides layout and a live SVG fallback while this lease waits for WebGL. */
export function leaseProductionWebGL(container: HTMLElement, options: ProductionWebGLOptions): ProductionWebGLLease {
  const document = container.ownerDocument;
  const view = document.defaultView;
  if (!view) throw new Error("The scene renderer requires a document with a window");
  let pool = pools.get(document);
  if (!pool) {
    pool = createDocumentPool(document, view);
    pools.set(document, pool);
  }
  return pool.lease(container, options);
}
