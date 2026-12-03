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

type LabelBox = { x: number; y: number; halfWidth: number; halfHeight: number };

const labelGap = 2;
const overlaps = (a: LabelBox, b: LabelBox) =>
  Math.abs(a.x - b.x) < a.halfWidth + b.halfWidth + labelGap &&
  Math.abs(a.y - b.y) < a.halfHeight + b.halfHeight + labelGap;

function findLabelPosition(anchor: LabelBox, placed: LabelBox[], width: number, height: number) {
  if (!placed.some(box => overlaps(anchor, box))) return anchor;

  let nearest: LabelBox | undefined;
  let bestDistance = Infinity;
  // A closest free position is on the anchor's row or column, or against the edge of a placed box.
  const columns = [anchor.x, ...placed.flatMap(box => {
    const clearance = anchor.halfWidth + box.halfWidth + labelGap;
    return [box.x - clearance, box.x + clearance];
  })];
  for (const x of columns) {
    const distanceX = (x - anchor.x) ** 2;
    if (x < anchor.halfWidth || x > width - anchor.halfWidth || distanceX >= bestDistance) continue;
    const blockers = placed.filter(box => Math.abs(x - box.x) < anchor.halfWidth + box.halfWidth + labelGap);
    const rows = [anchor.y, ...blockers.flatMap(box => {
      const clearance = anchor.halfHeight + box.halfHeight + labelGap;
      return [box.y - clearance, box.y + clearance];
    })];
    for (const y of rows) {
      const distance = distanceX + (y - anchor.y) ** 2;
      if (y < anchor.halfHeight || y > height - anchor.halfHeight || distance >= bestDistance) continue;
      const candidate = { ...anchor, x, y };
      if (blockers.some(box => overlaps(candidate, box))) continue;
      nearest = candidate;
      bestDistance = distance;
    }
  }
  return nearest;
}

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
            position: "absolute", left: "0", top: "0", visibility: "hidden", whiteSpace: "nowrap", fontSize: "0.75rem",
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
      const projected: { element: HTMLSpanElement; box: LabelBox }[] = [];
      for (const { element, position } of elements.values()) {
        const anchor = projectCampusPoint(position, camera, width, height, vector);
        if (!anchor.visible) continue;
        const halfWidth = element.offsetWidth / 2;
        const halfHeight = element.offsetHeight / 2;
        if (2 * halfWidth > width || 2 * halfHeight > height) continue;
        projected.push({ element, box: {
          x: Math.min(width - halfWidth, Math.max(halfWidth, anchor.x)),
          y: Math.min(height - halfHeight, Math.max(halfHeight, anchor.y)),
          halfWidth, halfHeight,
        } });
      }

      const placed: LabelBox[] = [];
      const positions = new Map<HTMLSpanElement, LabelBox>();
      const crowded: typeof projected = [];
      for (const entry of projected) {
        if (projected.some(other => other !== entry && overlaps(entry.box, other.box))) {
          crowded.push(entry);
        } else {
          placed.push(entry.box);
          positions.set(entry.element, entry.box);
        }
      }
      for (const { element, box } of crowded) {
        const position = findLabelPosition(box, placed, width, height);
        if (!position) continue;
        placed.push(position);
        positions.set(element, position);
      }
      for (const { element } of elements.values()) {
        const position = positions.get(element);
        element.style.visibility = position ? "visible" : "hidden";
        if (!position) continue;
        element.style.transform = `translate3d(${position.x.toFixed(2)}px, ${position.y.toFixed(2)}px, 0) translate(-50%, -50%)`;
      }
    },
    dispose() {
      elements.clear();
      layer.remove();
    },
  };
}
