import { detectorFluxComponents } from "./em";
import type { Values } from "./contract";

function axis(component: string, label: string, value: number, extent: number, color: string) {
  const center = 120;
  const delta = 100 * value / extent;
  const tip = center + delta;
  const arrowhead = tip - Math.sign(delta) * Math.min(9, Math.abs(delta));
  const magnitude = Math.abs(value);
  const reading = magnitude < 1e-8 ? "zero" : `${value < 0 ? "negative" : "positive"}, ${magnitude.toFixed(3)} watts per square metre`;
  const shaft = magnitude < 1e-8
    ? `<circle cx="${center}" cy="15" r="3.2" fill="${color}"/>`
    : `<line data-projection x1="${center}" y1="15" x2="${tip}" y2="15" stroke="${color}" stroke-linecap="round" stroke-width="3.5"/>
      <polygon points="${tip},15 ${arrowhead},10 ${arrowhead},20" fill="${color}"/>`;
  return `<figure>
    <figcaption>${label}</figcaption>
    <svg data-component="${component}" viewBox="0 0 240 42" role="img" aria-label="${label}, ${reading}">
      <line data-normal-axis x1="20" y1="15" x2="220" y2="15" stroke="var(--muted-foreground)" stroke-width="1"/>
      <line x1="${center}" y1="7" x2="${center}" y2="23" stroke="var(--muted-foreground)" stroke-width="1"/>
      ${shaft}
      <text x="20" y="36" text-anchor="middle">−n</text>
      <text x="${center}" y="36" text-anchor="middle">0</text>
      <text x="220" y="36" text-anchor="middle">+n</text>
    </svg>
  </figure>`;
}

export function renderDetectorProjections(values: Values) {
  const [snapshot, mean] = detectorFluxComponents(values);
  const extent = Math.ceil(Math.max(1, Math.abs(snapshot), Math.abs(mean)) * 2) / 2;
  const scale = document.getElementById("projection-scale")!;
  scale.textContent = `Shared scale ±${extent} W/m²`;
  const axes = document.getElementById("projection-axes")!;
  axes.innerHTML = axis("snapshot", "At the trigger", snapshot, extent, "var(--color-status-success)") +
    axis("cycle-mean", "Cycle mean", mean, extent, "var(--color-status-error)");
}
