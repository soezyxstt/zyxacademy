import type { CampusCamera, CampusSceneData } from "../contract";
import { createLabelLayer } from "./labels";
import { sceneLabels, type CampusTheme } from "./primitives";
import { renderSvgFallback } from "./svg-fallback";
import {
  campusViewport, createCampusOrbit, createCampusWebGLEngine, type CampusCameraState, type CampusRenderStats,
} from "./webgl-engine";

export type CampusRenderMode = "webgl" | "svg";
export type CampusLeaseOptions = {
  data: CampusSceneData;
  camera: CampusCamera;
  theme?: CampusTheme;
  ariaLabel?: string;
  onModeChange?: (mode: CampusRenderMode) => void;
  onCameraChange?: (camera: CampusCamera) => void;
};

export type CampusRendererLease = {
  update(data: CampusSceneData): void;
  setTheme(theme: CampusTheme): void;
  orbitBy(dTheta: number, dPhi: number): void;
  reset(): void;
  getCameraState(): CampusCameraState | undefined;
  setCameraState(state: CampusCamera): void;
  setPanEnabled(enabled: boolean): void;
  getStats(): CampusRenderStats;
  getMode(): CampusRenderMode;
  retryWebGL(): void;
  release(): void;
};

declare global {
  interface Window {
    __CAMPUS_3D_FORCE_WEBGL_FAIL__?: boolean;
    /** Pass false to restore. Without an argument, simulate a loss. */
    __CAMPUS_3D_SIMULATE_CONTEXT_LOSS__?: (lost?: boolean) => void;
  }
}

type Engine = ReturnType<typeof createCampusWebGLEngine>;
type ActiveLease = { generation: number; release: () => void; lose: () => void; restore: () => void };
const svgStats: CampusRenderStats = { backend: "SVG", drawCalls: 0, triangles: 0 };
const documentPools = new WeakMap<Document, ReturnType<typeof createDocumentPool>>();

function createDocumentPool(document: Document) {
  const ownerView = document.defaultView;
  if (!ownerView) throw new Error("The campus renderer requires a window.");
  const view = ownerView;

  const canvas = document.createElement("canvas");
  canvas.className = "campus-webgl";
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, { width: "100%", height: "100%", display: "none", position: "absolute", inset: "0" });
  let engine: Engine | undefined;
  let context: WebGL2RenderingContext | undefined;
  let lossExtension: WEBGL_lose_context | null = null;
  let active: ActiveLease | undefined;
  let generation = 0;
  let lost = false;
  let simulated = false;
  let restoreRequested = false;

  function restoreNativeContext() {
    // WebGL enables recovery once dispatch of the cancelled loss event finishes.
    view.setTimeout(() => {
      if (!restoreRequested || !lost || !context?.isContextLost()) return;
      restoreRequested = false;
      lossExtension?.restoreContext();
    }, 0);
  }

  function enterLoss() {
    if (lost) return;
    lost = true;
    active?.lose();
    if (context?.isContextLost()) engine?.suspend();
    if (restoreRequested) restoreNativeContext();
  }

  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    enterLoss();
  });

  canvas.addEventListener("webglcontextrestored", () => {
    // Native event dispatch can run microtasks between this listener and Three.js's listener.
    view.setTimeout(() => {
      if (context?.isContextLost()) return;
      lost = false;
      simulated = false;
      restoreRequested = false;
      lossExtension = context?.getExtension("WEBGL_lose_context") ?? null;
      try {
        engine?.restore();
        active?.restore();
      } catch {
        engine?.dispose();
        engine = undefined;
        active?.lose();
      }
    }, 0);
  });

  view.__CAMPUS_3D_SIMULATE_CONTEXT_LOSS__ = (value = true) => {
    if (value) {
      if (lost || simulated) return;
      simulated = true;
      if (lossExtension) lossExtension.loseContext();
      else enterLoss();
    } else if (simulated) {
      if (lossExtension && context?.isContextLost()) {
        restoreRequested = true;
        if (lost) restoreNativeContext();
      } else {
        lost = false;
        simulated = false;
        active?.restore();
      }
    }
  };

  function acquire() {
    if (lost || context?.isContextLost() || view.__CAMPUS_3D_FORCE_WEBGL_FAIL__) return undefined;
    if (engine) return engine;
    if (!context) {
      context = canvas.getContext("webgl2", {
        alpha: true, antialias: true, depth: true, preserveDrawingBuffer: true,
      }) ?? undefined;
      lossExtension = context?.getExtension("WEBGL_lose_context") ?? null;
    }
    if (!context || context.isContextLost()) return undefined;
    engine = createCampusWebGLEngine(canvas, context);
    return engine;
  }

  return {
    lease(container: HTMLElement, options: CampusLeaseOptions): CampusRendererLease {
      active?.release();
      const token = ++generation;
      const host = document.createElement("div");
      host.className = "campus-renderer";
      host.dataset.campusRenderMode = "svg";
      Object.assign(host.style, {
        position: "relative", width: "100%", height: "100%", overflow: "hidden", aspectRatio: "640 / 420",
      });

      const svg = document.createElement("div");
      svg.className = "campus-svg";
      Object.assign(svg.style, { position: "absolute", inset: "0", touchAction: "none" });
      host.append(svg);
      container.append(host);
      const labels = createLabelLayer(host);
      let data = options.data;
      let theme = options.theme ?? "light";
      let mode: CampusRenderMode = "svg";
      let panEnabled = true;
      let current: Engine | undefined;
      let fallback: ReturnType<typeof createCampusOrbit> | undefined;
      let force = Boolean(view.__CAMPUS_3D_FORCE_WEBGL_FAIL__);
      let frame: number | undefined;
      let width: number = campusViewport.width;
      let height: number = campusViewport.height;
      let measured = false;

      function ownsLease() { return active?.generation === token; }

      function drawLabels(camera: ReturnType<typeof createCampusOrbit>["camera"]) {
        if (ownsLease()) labels.project(camera, width, height);
      }

      function updateLabels() {
        labels.setLabels(sceneLabels(data, theme), theme);
      }

      function showMode(next: CampusRenderMode) {
        if (mode === next) return;
        mode = next;
        host.dataset.campusRenderMode = mode;
        options.onModeChange?.(mode);
      }

      function displaySvg(state?: CampusCamera) {
        if (current) {
          const previous = current;
          state ??= previous.getCameraState();
          current = undefined;
          previous.stop();
        }
        canvas.style.display = "none";
        svg.style.display = "block";
        svg.removeAttribute("aria-hidden");
        if (!fallback) {
          fallback = createCampusOrbit(svg, options.camera, data.bounds, (camera) => {
            if (!ownsLease() || mode !== "svg") return;
            svg.innerHTML = renderSvgFallback(data, camera, {
              width, height, theme, ariaLabel: options.ariaLabel, includeLabels: false,
            });
            drawLabels(camera);
          }, undefined, options.onCameraChange);
        }
        if (state) fallback.setCameraState(state);
        fallback.setPanEnabled(panEnabled);
        fallback.resize(width, height);
        showMode("svg");
        fallback.render();
      }

      function activateWebGL() {
        if (!ownsLease() || current || !measured) return;
        const state = fallback?.getCameraState();
        try {
          const acquired = acquire();
          if (!acquired) return;
          host.insertBefore(canvas, svg);
          canvas.style.display = "block";
          acquired.resize(width, height);
          acquired.start({
            data, theme, camera: options.camera, cameraState: state, onRender: drawLabels,
            onCameraChange: options.onCameraChange,
          });
          acquired.setPanEnabled(panEnabled);
          if (context?.isContextLost()) {
            acquired.stop();
            canvas.style.display = "none";
            return;
          }
          current = acquired;
        } catch {
          engine?.stop();
          canvas.style.display = "none";
          return;
        }
        fallback?.dispose();
        fallback = undefined;
        svg.style.display = "none";
        svg.setAttribute("aria-hidden", "true");
        svg.replaceChildren();
        showMode("webgl");
      }

      function scheduleWebGL() {
        if (frame !== undefined || current || lost || force || !measured) return;
        function activate() {
          frame = undefined;
          activateWebGL();
        }
        // Give the SVG a paint before cold PMREM work. A warm renderer already has its environment.
        frame = view.requestAnimationFrame(engine ? activate : () => {
          frame = view.requestAnimationFrame(activate);
        });
      }

      function measure() {
        if (!ownsLease()) return;
        const nextWidth = Math.round(host.clientWidth);
        const nextHeight = Math.round(host.clientHeight);
        if (nextWidth <= 0 || nextHeight <= 0 || (measured && width === nextWidth && height === nextHeight)) return;
        measured = true;
        width = nextWidth;
        height = nextHeight;
        if (current) current.resize(width, height);
        else if (fallback) {
          fallback.resize(width, height);
          fallback.render();
        }
        scheduleWebGL();
      }

      const observer = new view.ResizeObserver(measure);
      function release() {
        if (!ownsLease()) return;
        active = undefined;
        observer.disconnect();
        if (frame !== undefined) view.cancelAnimationFrame(frame);
        fallback?.dispose();
        current?.stop();
        labels.dispose();
        host.remove();
      }

      active = { generation: token, release, lose: () => displaySvg(), restore: scheduleWebGL };
      updateLabels();
      measure();
      displaySvg();
      observer.observe(host);
      scheduleWebGL();
      options.onModeChange?.("svg");

      return {
        update(next) {
          if (!ownsLease()) return;
          data = next;
          updateLabels();
          fallback?.setBounds(data.bounds);
          const nextForce = Boolean(view.__CAMPUS_3D_FORCE_WEBGL_FAIL__);
          if (nextForce !== force) {
            force = nextForce;
            if (force && current) {
              displaySvg();
              return;
            }
            scheduleWebGL();
          }
          if (current) {
            try {
              current.update(data);
            } catch {
              displaySvg();
            }
          } else {
            fallback?.render();
          }
        },
        setTheme(next) {
          if (!ownsLease() || theme === next) return;
          theme = next;
          updateLabels();
          if (current) current.setTheme(theme);
          else fallback?.render();
        },
        orbitBy(dTheta, dPhi) { if (ownsLease()) (current ?? fallback)?.orbitBy(dTheta, dPhi); },
        reset() { if (ownsLease()) (current ?? fallback)?.reset(); },
        getCameraState() { return ownsLease() ? (current ?? fallback)?.getCameraState() : undefined; },
        setCameraState(state) {
          if (!ownsLease()) return;
          if (current) current.setCameraState(state);
          else {
            fallback?.setCameraState(state);
            fallback?.render();
          }
        },
        setPanEnabled(enabled) {
          if (!ownsLease()) return;
          panEnabled = enabled;
          current?.setPanEnabled(enabled);
          fallback?.setPanEnabled(enabled);
        },
        getStats() { return ownsLease() && current ? current.getStats() : svgStats; },
        getMode() { return mode; },
        retryWebGL() {
          if (!ownsLease()) return;
          force = Boolean(view.__CAMPUS_3D_FORCE_WEBGL_FAIL__);
          if (force && current) displaySvg();
          else scheduleWebGL();
        },
        release,
      };
    },
  };
}

export function leaseCampusRenderer(container: HTMLElement, options: CampusLeaseOptions): CampusRendererLease {
  const document = container.ownerDocument;
  let pool = documentPools.get(document);
  if (!pool) {
    pool = createDocumentPool(document);
    documentPools.set(document, pool);
  }
  return pool.lease(container, options);
}

export const campusRendererPool = { lease: leaseCampusRenderer };
