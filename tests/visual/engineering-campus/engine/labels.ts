import katex from "katex";
import { Vector3, type Camera } from "three";
import type { CampusLabel, Vec3 } from "../contract";
import type { CampusTheme } from "./primitives";

const htmlCache = new Map<string, string>();

export function renderLabelTex(tex: string): string {
  const cached = htmlCache.get(tex);
  if (cached !== undefined) return cached;
  const html = katex.renderToString(tex, { throwOnError: false, output: "html" });
  if (htmlCache.size >= 512) htmlCache.delete(htmlCache.keys().next().value!);
  htmlCache.set(tex, html);
  return html;
}

export function projectCampusPoint(
  position: Vec3, camera: Camera, width: number, height: number, target = new Vector3(),
) {
  target.set(...position).project(camera);
  const { x, y, z } = target;
  const finite = Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z);
  return {
    x: (x + 1) * width / 2,
    y: (1 - y) * height / 2,
    depth: z,
    visible: finite && Math.abs(x) <= 1 && Math.abs(y) <= 1 && Math.abs(z) <= 1,
  };
}

const tones = {
  neutral: { token: "--foreground", light: "#263b4a", dark: "#edf4fa" },
  primary: { token: "--primary", light: "#147a98", dark: "#68cbe2" },
  secondary: { token: "--status-warning", light: "#a45420", dark: "#f1ac78" },
  success: { token: "--status-success", light: "#287751", dark: "#6bd4a6" },
  warning: { token: "--status-warning", light: "#906014", dark: "#f3c56d" },
  error: { token: "--destructive", light: "#bb4136", dark: "#ff9889" },
};

export function createLabelLayer(container: HTMLElement) {
  const layer = container.ownerDocument.createElement("div");
  layer.className = "campus-labels";
  Object.assign(layer.style, { position: "absolute", inset: "0", pointerEvents: "none", overflow: "hidden" });
  container.append(layer);
  const elements = new Map<string, {
    element: HTMLSpanElement; position: Vec3; tex?: string; text?: string;
  }>();
  const vector = new Vector3();

  return {
    setLabels(labels: CampusLabel[], theme: CampusTheme) {
      const background = theme === "dark" ? "#152430" : "#f5f8fa";
      layer.style.setProperty("--campus-label-fallback", background);
      const current = new Set<string>();
      for (const label of labels) {
        if (!label.tex && !label.text) continue;
        current.add(label.id);
        const previous = elements.get(label.id);
        const element = previous?.element ?? container.ownerDocument.createElement("span");
        if (!previous) {
          element.className = "campus-label";
          Object.assign(element.style, {
            position: "absolute", left: "0", top: "0", whiteSpace: "nowrap", fontSize: "0.75rem",
            fontWeight: "600", lineHeight: "1", padding: "0.24em 0.4em", borderRadius: "0.25rem",
            background: "var(--campus-label-background, var(--background, var(--campus-label-fallback)))",
          });
          layer.append(element);
        }
        if (previous?.tex !== label.tex || previous?.text !== label.text) {
          if (label.tex) {
            element.innerHTML = renderLabelTex(label.tex);
            element.setAttribute("aria-label", label.text || label.tex);
          } else {
            element.textContent = label.text ?? "";
            element.removeAttribute("aria-label");
          }
        }
        elements.set(label.id, { element, position: label.position, tex: label.tex, text: label.text });
        const tone = label.tone ?? "neutral";
        element.dataset.tone = tone;
        element.style.color = `var(${tones[tone].token}, ${tones[tone][theme]})`;
      }
      for (const [id, { element }] of elements) {
        if (current.has(id)) continue;
        element.remove();
        elements.delete(id);
      }
    },
    project(camera: Camera, width: number, height: number) {
      for (const { element, position } of elements.values()) {
        const anchor = projectCampusPoint(position, camera, width, height, vector);
        element.hidden = !anchor.visible;
        if (anchor.visible) {
          element.style.transform = `translate3d(${anchor.x.toFixed(2)}px, ${anchor.y.toFixed(2)}px, 0) translate(-50%, -50%)`;
        }
      }
    },
    dispose() {
      elements.clear();
      layer.remove();
    },
  };
}
