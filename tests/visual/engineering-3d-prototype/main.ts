import katex from "katex";
import { clamp } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import type { SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { projectScene, SCENE_HEIGHT, SCENE_WIDTH, scenePaint, shadeScenePaint } from "../../../lib/assessment-ui-sdk/scene-3d-projection";
import { getLesson, lessonCameras, lessons, type LessonId } from "./lessons";

type AcceleratedScene = ReturnType<typeof import("./webgl").activateScene>;
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const stage = byId("stage");
const graphic = byId("graphic");
const labels = byId("labels");
const status = byId("status");
const activate = byId<HTMLButtonElement>("activate");
const view = byId<HTMLButtonElement>("view");
const orbit = byId<HTMLButtonElement>("orbit");
const reset = byId<HTMLButtonElement>("reset");
const slider = byId<HTMLInputElement>("sample");
const reverse = byId<HTMLButtonElement>("reverse");

function lessonFromHash() {
  const id = location.hash.slice(1);
  return Object.hasOwn(lessons, id) ? id as LessonId : "depth";
}

let id = lessonFromHash();
let lesson = getLesson(id);
let camera = { ...lessonCameras[id] };
let flat = false;
let reversed = false;
let sample = 0;
let frame: SceneFrame;
let canvas: HTMLCanvasElement | undefined;
let accelerated: AcceleratedScene | undefined;
let context: WebGL2RenderingContext | undefined;
let loading = false;
let message = "SVG projection";

function svgDrawing(drawing: ReturnType<typeof projectScene>["drawing"]) {
  return drawing.map(mark => {
    const color = scenePaint(mark.paint);
    if (mark.kind === "face") return `<polygon points="${mark.points}" fill="${shadeScenePaint(mark.paint, mark.light)}"
      fill-opacity="${mark.opacity ?? 1}" stroke="${color}" stroke-opacity="${mark.wire ? 0.45 : 0}" stroke-width="0.85"/>`;
    if (mark.kind === "ball") return `<circle cx="${mark.x}" cy="${mark.y}" r="${mark.radius}" fill="${color}"/>`;
    return `<g opacity="${mark.opacity ?? 1}"><polyline points="${mark.points}" fill="none" stroke="${color}"
      stroke-width="${mark.width}" stroke-linecap="round" stroke-linejoin="round"/>${mark.arrow ? `<polygon points="${mark.arrow}" fill="${color}"/>` : ""}</g>`;
  }).join("");
}

function draw(updateGeometry = false) {
  if (updateGeometry) frame = lesson.frame(sample, reversed, flat);
  const plane = lesson.flatView?.plane ?? "xy";
  const textMarks = frame.marks.filter(mark => mark.kind === "text");
  const projection = flat ? undefined : accelerated;
  if (projection && canvas) {
    projection.draw(frame, camera, updateGeometry);
    if (canvas.parentElement !== graphic) graphic.replaceChildren(canvas);
  } else {
    const svg = projectScene(frame, flat ? "2d" : "3d", plane, false, camera);
    graphic.innerHTML = `<svg aria-hidden="true" viewBox="0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}">${svgDrawing(svg.drawing)}</svg>`;
  }

  labels.replaceChildren();
  for (const mark of textMarks) {
    let point;
    if (projection) {
      point = projection.project(mark.position);
    } else {
      // A radius-zero dot gives the underlying SVG position without text collision offsets.
      const anchorFrame: SceneFrame = { ...frame, marks: [
        ...frame.marks, { kind: "ball", center: mark.position, radius: 0, dot: true, paint: "success", opacity: 0 },
      ] };
      point = projectScene(anchorFrame, flat ? "2d" : "3d", plane, false, camera).drawing.find(item => item.kind === "ball" && item.opacity === 0);
    }
    if (!point || !("x" in point)) continue;
    const anchor = document.createElement("div");
    anchor.className = "label-mark";
    anchor.dataset.label = mark.label;
    anchor.style.color = scenePaint(mark.paint);
    anchor.style.left = `${point.x / SCENE_WIDTH * 100}%`;
    anchor.style.top = `${point.y / SCENE_HEIGHT * 100}%`;
    const content = document.createElement("span");
    katex.render(mark.label.replace(/^\$|\$$/g, ""), content, { throwOnError: false });
    anchor.append(content);
    labels.append(anchor);
  }

  status.textContent = loading ? "Starting WebGL…" : flat ? "Linked 2D view" : message;
  stage.dataset.renderer = projection ? "webgl" : "svg";
  stage.setAttribute("aria-label", flat ? lesson.flatView?.label ?? lesson.title : lesson.title);
  activate.disabled = loading || flat || Boolean(accelerated);
  activate.textContent = accelerated ? "WebGL enabled" : message.startsWith("WebGL") ? "Retry WebGL" : "Enable WebGL";
  view.setAttribute("aria-pressed", String(flat));
  orbit.disabled = reset.disabled = flat;
  byId("camera-help").hidden = flat;
  byId("sample-value").textContent = lesson.control ? `${sample} ${lesson.control.unit}` : "";
  slider.setAttribute("aria-valuetext", byId("sample-value").textContent ?? "");
  byId("reading").textContent = lesson.readout?.(sample, reversed, flat) ?? "";
  reverse.setAttribute("aria-pressed", String(reversed));
}

function clearWebGL(release: boolean) {
  const previousContext = context;
  canvas = undefined;
  accelerated?.dispose();
  accelerated = undefined;
  context = undefined;
  if (release) previousContext?.getExtension("WEBGL_lose_context")?.loseContext();
}

function selectLesson() {
  id = lessonFromHash();
  lesson = getLesson(id);
  camera = { ...lessonCameras[id] };
  clearWebGL(true);
  flat = false;
  reversed = false;
  loading = false;
  message = "SVG projection";
  sample = lesson.control?.initial ?? 0;
  document.querySelectorAll<HTMLAnchorElement>("nav a").forEach(link => {
    if (link.hash === `#${id}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  byId("title").textContent = lesson.title;
  byId("description").textContent = lesson.description;
  byId("figure-annotation").textContent = lesson.annotation;
  const formula = byId("formula");
  formula.hidden = !lesson.formula;
  if (lesson.formula) katex.render(lesson.formula, formula, { throwOnError: false });
  view.hidden = !lesson.flatView;
  view.textContent = lesson.flatView?.label ?? "";
  byId("values").hidden = !lesson.control;
  reverse.hidden = id !== "wire";
  if (lesson.control) {
    slider.min = String(lesson.control.min);
    slider.max = String(lesson.control.max);
    slider.step = String(lesson.control.step);
    slider.value = String(sample);
    byId("control-label").textContent = lesson.control.label;
  }

  const source = byId("source");
  source.hidden = !lesson.source;
  if (lesson.source) {
    source.textContent = lesson.source.label;
    if (lesson.source.url) {
      const link = document.createElement("a");
      link.href = lesson.source.url;
      link.textContent = lesson.source.label;
      source.replaceChildren(link);
    }
  }
  draw(true);
}

activate.addEventListener("click", async () => {
  const target = document.createElement("canvas");
  target.setAttribute("aria-hidden", "true");
  canvas = target;
  loading = true;
  draw();
  try {
    const requested = target.getContext("webgl2", { antialias: true, alpha: true, preserveDrawingBuffer: true });
    if (!requested) throw new Error("WebGL2 unavailable");
    context = requested;
    target.addEventListener("webglcontextlost", () => {
      if (canvas !== target) return;
      clearWebGL(false);
      loading = false;
      message = "WebGL context lost. Showing SVG.";
      draw();
    });
    const { activateScene } = await import("./webgl");
    if (canvas !== target) return;
    accelerated = activateScene(target, requested);
    loading = false;
    message = "WebGL2 depth rendering";
    draw(true);
  } catch {
    if (canvas !== target) return;
    clearWebGL(true);
    loading = false;
    message = "WebGL2 unavailable. Showing SVG.";
    draw();
  }
});

view.addEventListener("click", () => { flat = !flat; draw(true); });
slider.addEventListener("input", () => { sample = slider.valueAsNumber; draw(true); });
reverse.addEventListener("click", () => { reversed = !reversed; draw(true); });
reset.addEventListener("click", () => { camera = { ...lessonCameras[id] }; draw(); });

function rotate(dx: number, dy: number) {
  if (flat) return;
  camera.yaw += dx;
  camera.pitch = clamp(camera.pitch + dy, -1.25, 1.25);
  draw();
}

orbit.addEventListener("click", () => rotate(0.26, 0));
stage.addEventListener("keydown", event => {
  const rotations: Record<string, [number, number]> = {
    ArrowLeft: [-0.18, 0], ArrowRight: [0.18, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12],
  };
  if (flat || !rotations[event.key]) return;
  event.preventDefault();
  rotate(...rotations[event.key]);
});
let pointer: { id: number; x: number; y: number } | null = null;
stage.addEventListener("pointerdown", event => {
  if (flat || !event.isPrimary || event.button !== 0) return;
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  stage.setPointerCapture(pointer.id);
});
stage.addEventListener("pointermove", event => {
  if (pointer?.id !== event.pointerId) return;
  rotate((event.clientX - pointer.x) * 0.007, (event.clientY - pointer.y) * 0.007);
  pointer.x = event.clientX;
  pointer.y = event.clientY;
});
stage.addEventListener("lostpointercapture", () => { pointer = null; });
window.addEventListener("hashchange", selectLesson);
selectLesson();
