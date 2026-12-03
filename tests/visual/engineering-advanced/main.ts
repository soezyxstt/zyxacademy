import katex from "katex";
import type { Mark, SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { clamp, type Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import { projectScene, SCENE_HEIGHT, SCENE_WIDTH, scenePaint, shadeScenePaint, type SceneCamera } from "../../../lib/assessment-ui-sdk/scene-3d-projection";
import { fitCamera } from "../engineering-3d-prototype/camera";
import { initialValues, type AdvancedLab, type Control, type Values } from "./contract";
import { labs } from "./labs";
import { renderDetectorProjections } from "./detector-projections";

type Renderer = ReturnType<typeof import("../engineering-3d-prototype/webgl").activateScene>;
type LabState = { values: Values; camera: SceneCamera; selected: string; answered: boolean };
const elements = <Element extends HTMLElement>(id: string) => document.getElementById(id) as Element;
const stage = elements("stage");
const geometry = elements("geometry");
const labels = elements("labels");
const status = elements("status");
const activate = elements<HTMLButtonElement>("activate");
const controls = elements("controls");
const answer = elements<HTMLFormElement>("answer");
const check = elements<HTMLButtonElement>("check");
const feedback = elements("feedback");
const nav = elements("labs");
const names: Record<string, string> = { em: "Electromagnetics", fluids: "Fluid trajectories", heat: "Transient heat", vibration: "Vibration", vortex: "Vortex flow" };
const states = new Map(labs.map(lab => [lab.id, {
  values: initialValues(lab), camera: { ...lab.camera }, selected: "", answered: false,
}] as const));

let lab = labs[0];
let state: LabState = states.get(lab.id)!;
let frame: SceneFrame;
let renderer: Renderer | undefined;
let context: WebGL2RenderingContext | null = null;
let canvas: HTMLCanvasElement | undefined;
let loading = false;
let message = "SVG projection";

function create<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function displayFrame(input: SceneFrame): SceneFrame {
  // The legacy +depth projection uses a reflected screen basis.
  // Reflect the plotted coordinates so both renderers preserve physical handedness.
  const point = ([x, y, z]: Vec3): Vec3 => input.verticalAxis === "z" ? [x, z, y] : [x, y, -z];
  const marks = input.marks.map((mark): Mark => {
    if (mark.kind === "ball") return { ...mark, center: point(mark.center) };
    if (mark.kind === "text") return { ...mark, position: point(mark.position) };
    return { ...mark, points: mark.points.map(point) };
  });
  return { ...input, marks, fit: input.fit.map(point), verticalAxis: undefined };
}

function svgDrawing(drawing: ReturnType<typeof projectScene>["drawing"]) {
  return drawing.map(mark => {
    const color = scenePaint(mark.paint);
    if (mark.kind === "face") return `<polygon points="${mark.points}" fill="${shadeScenePaint(mark.paint, mark.light)}"
      fill-opacity="${mark.opacity ?? 1}" stroke="${color}" stroke-opacity="${mark.wire ? 0.44 : 0}" stroke-width="0.85"/>`;
    if (mark.kind === "ball") return `<circle cx="${mark.x}" cy="${mark.y}" r="${mark.radius}" fill="${color}" opacity="${mark.opacity ?? 1}"/>`;
    return `<g opacity="${mark.opacity ?? 1}"><polyline points="${mark.points}" fill="none" stroke="${color}"
      stroke-width="${mark.width}" stroke-linecap="round" stroke-linejoin="round"${mark.dashed ? ' stroke-dasharray="4 3"' : ""}/>${mark.arrow ? `<polygon points="${mark.arrow}" fill="${color}"/>` : ""}</g>`;
  }).join("");
}

function draw(updateGeometry = true) {
  if (updateGeometry) frame = displayFrame(lab.frame(state.values));
  const projected = projectScene(frame, "3d", "xy", false, state.camera);
  if (renderer && canvas) {
    renderer.draw(frame, state.camera, updateGeometry);
    if (canvas.parentElement !== geometry) geometry.replaceChildren(canvas);
  } else {
    geometry.innerHTML = `<svg aria-hidden="true" viewBox="0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}">${svgDrawing(projected.drawing)}</svg>`;
  }

  const anchorPositions = new Map(frame.marks.flatMap(mark => mark.kind === "text" ? [[mark.label, mark.position] as const] : []));
  const camera = fitCamera(frame, state.camera);
  const leaders = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  leaders.setAttribute("viewBox", `0 0 ${SCENE_WIDTH} ${SCENE_HEIGHT}`);
  leaders.setAttribute("aria-hidden", "true");
  leaders.classList.add("leaders");
  const overlays = projected.labels.map(label => {
    const anchor = anchorPositions.get(label.label);
    if (anchor) {
      const point = camera.project(anchor);
      if (Math.hypot(label.x - point.x, label.y - point.y) > 14) {
        const leader = document.createElementNS("http://www.w3.org/2000/svg", "line");
        leader.setAttribute("x1", String(point.x));
        leader.setAttribute("y1", String(point.y));
        leader.setAttribute("x2", String(label.x));
        leader.setAttribute("y2", String(label.y));
        leader.setAttribute("stroke", scenePaint(label.paint));
        leaders.append(leader);
      }
    }
    const marker = create("span");
    marker.className = "scene-label";
    marker.style.left = `${100 * label.x / SCENE_WIDTH}%`;
    marker.style.top = `${100 * label.y / SCENE_HEIGHT}%`;
    marker.style.color = scenePaint(label.paint);
    marker.dataset.text = label.label;
    if (/[\\_$^]/.test(label.label)) katex.render(label.label.replace(/^\$+|\$+$/g, ""), marker, { throwOnError: false });
    else marker.textContent = label.label;
    return marker;
  });
  labels.replaceChildren(leaders, ...overlays);
  stage.dataset.renderer = renderer ? "webgl" : "svg";
  status.textContent = loading ? "Starting WebGL…" : message;
  activate.disabled = loading || Boolean(renderer);
  activate.textContent = renderer ? "WebGL enabled" : message.startsWith("WebGL") ? "Retry WebGL" : "Enable WebGL";

  if (updateGeometry) {
    elements("detector-projections").hidden = lab.id !== "em";
    if (lab.id === "em") renderDetectorProjections(state.values);
    const readouts = lab.readouts(state.values).map(({ label, value }) => {
      const row = create("div");
      row.className = "readout";
      row.append(create("dt", label), create("dd", value));
      return row;
    });
    elements("readouts").replaceChildren(...readouts);
  }
}

function controlField(control: Control) {
  const row = create("div");
  row.className = "control";
  const label = create("label");
  label.htmlFor = `control-${control.id}`;
  const caption = create("span", control.label);
  label.append(caption);
  const value = state.values[control.id];
  let input: HTMLInputElement | HTMLSelectElement;

  if ("choices" in control) {
    input = create("select");
    input.replaceChildren(...control.choices.map(choice => {
      const item = create("option", choice.label);
      item.value = String(choice.value);
      return item;
    }));
    input.value = String(value);
  } else {
    const slider = create("input");
    const amount = create("span");
    amount.setAttribute("aria-hidden", "true");
    label.append(amount);
    const update = () => { amount.textContent = [slider.value, control.unit].filter(Boolean).join(" "); };
    slider.type = "range";
    slider.min = String(control.min);
    slider.max = String(control.max);
    slider.step = String(control.step);
    slider.value = String(value);
    update();
    slider.addEventListener("input", update);
    input = slider;
  }
  input.id = label.htmlFor;
  input.name = control.id;
  input.addEventListener("input", () => {
    state.values[control.id] = Number(input.value);
    queueDraw();
  });
  row.append(label, input);
  return row;
}

let drawPending = false;
function queueDraw() {
  if (drawPending) return;
  drawPending = true;
  requestAnimationFrame(() => {
    drawPending = false;
    draw();
  });
}

function showFeedback() {
  check.disabled = !state.selected;
  feedback.hidden = !state.answered;
  if (!state.answered) return;
  const correct = lab.challenge.choices.find(choice => choice.id === lab.challenge.correct)!;
  const result = state.selected === correct.id ? "Correct" : `Correct choice is ${correct.label}`;
  feedback.replaceChildren(create("strong", result), create("p", lab.challenge.explanation));
}

function renderLegend(current: AdvancedLab) {
  const legend = elements("legend");
  const entries = current.legend ?? [];
  legend.hidden = entries.length === 0;
  const items = entries.map(entry => {
    const li = create("li");
    const swatch = create("span");
    swatch.className = "swatch";
    swatch.style.setProperty("--mark", entry.color);
    swatch.setAttribute("aria-hidden", "true");
    li.append(swatch, create("span", entry.label));
    return li;
  });
  legend.replaceChildren(...items);
}

function pickLab() {
  const id = location.hash.slice(1);
  lab = labs.find(candidate => candidate.id === id) ?? labs[0];
  state = states.get(lab.id)!;
  elements("lab").dataset.lab = lab.id;
  elements("lab").lang = lab.locale ?? "en";
  elements("title").textContent = lab.title;
  elements("prompt").textContent = lab.prompt;
  elements("investigation").textContent = lab.challenge.question;
  stage.setAttribute("aria-label", lab.title);
  controls.replaceChildren(...lab.controls.map(controlField));
  renderLegend(lab);

  elements("question").textContent = "Choose your conclusion";
  elements("choices").replaceChildren(...lab.challenge.choices.map(choice => {
    const label = create("label");
    label.className = "choice";
    const field = create("input");
    field.type = "radio";
    field.name = "conclusion";
    field.value = choice.id;
    field.checked = state.selected === choice.id;
    field.addEventListener("change", () => {
      state.selected = field.value;
      state.answered = false;
      showFeedback();
    });
    label.append(field, create("span", choice.label));
    return label;
  }));
  elements("model").hidden = !lab.model;
  elements("assumptions").textContent = lab.model ?? "";
  const source = elements("source");
  source.hidden = !lab.source;
  if (lab.source) {
    const link = source.querySelector("a")!;
    link.href = lab.source.url;
    link.textContent = lab.source.label;
  }

  nav.querySelectorAll("a").forEach(link => {
    if (link.hash === `#${lab.id}`) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  showFeedback();
  draw();
}

function clearWebGL(loseContext = false) {
  const active = context;
  const target = canvas;
  canvas = undefined;
  context = null;
  renderer?.dispose();
  renderer = undefined;
  target?.remove();
  if (loseContext) active?.getExtension("WEBGL_lose_context")?.loseContext();
}

activate.addEventListener("click", async () => {
  const target = create("canvas");
  target.setAttribute("aria-hidden", "true");
  canvas = target;
  loading = true;
  draw(false);
  try {
    const active = target.getContext("webgl2", { antialias: true, alpha: true, preserveDrawingBuffer: true });
    if (!active) throw new Error("WebGL2 unavailable");
    context = active;
    target.addEventListener("webglcontextlost", () => {
      if (canvas !== target) return;
      clearWebGL();
      loading = false;
      message = "WebGL context lost. Showing SVG.";
      draw();
    });
    const { activateScene } = await import("../engineering-3d-prototype/webgl");
    if (canvas !== target) return;
    renderer = activateScene(target, active);
    loading = false;
    message = "WebGL depth rendering";
    draw();
  } catch {
    if (canvas !== target) return;
    clearWebGL(true);
    loading = false;
    message = "WebGL2 unavailable. Showing SVG.";
    draw();
  }
});

function orbit(dx: number, dy: number) {
  state.camera.yaw += dx;
  state.camera.pitch = clamp(state.camera.pitch + dy, -1.24, 1.24);
  draw(false);
}

elements("orbit").addEventListener("click", () => orbit(0.27, 0));
elements("reset").addEventListener("click", () => {
  state.camera = { ...lab.camera };
  draw(false);
});
stage.addEventListener("keydown", event => {
  const motion: Record<string, [number, number]> = { ArrowRight: [0.18, 0], ArrowLeft: [-0.18, 0], ArrowUp: [0, -0.13], ArrowDown: [0, 0.13] };
  const delta = motion[event.key];
  if (!delta) return;
  event.preventDefault();
  orbit(...delta);
});
let pointer: { id: number; x: number; y: number } | undefined;
stage.addEventListener("pointerdown", event => {
  if (!event.isPrimary || event.button !== 0) return;
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
  stage.setPointerCapture(event.pointerId);
});
stage.addEventListener("pointermove", event => {
  if (pointer?.id !== event.pointerId) return;
  orbit((event.clientX - pointer.x) * 0.007, (event.clientY - pointer.y) * 0.007);
  pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
});
stage.addEventListener("lostpointercapture", () => { pointer = undefined; });
answer.addEventListener("submit", event => {
  event.preventDefault();
  if (!state.selected) return;
  state.answered = true;
  showFeedback();
});
for (const entry of labs) {
  const link = create("a", names[entry.id] ?? entry.title);
  link.href = `#${entry.id}`;
  nav.append(link);
}
window.addEventListener("hashchange", pickLab);
window.addEventListener("pagehide", event => {
  if (!event.persisted) clearWebGL(true);
});
pickLab();
