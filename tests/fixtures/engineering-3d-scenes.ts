import type { Scene3dSpec } from "@/lib/assessment-ui-sdk/scene-3d-schema";
import { learningUiVisualSpecSchema } from "@/lib/materials/visual-contract";
import type { Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { LEARNING_UI_DISK } from "../../app/visual-fixtures/learning-ui/fixture-data";
import { engineeringDepthScene } from "./engineering-3d-depth";

const ring = (at: (angle: number) => Vec3, color: "muted" | "primary" | "secondary") =>
  Array.from({ length: 12 }, (_, i) => ({
    from: at(i * Math.PI / 6), to: at((i + 1) * Math.PI / 6), color,
  }));

const pipeRadius = 2;
const pipeRing = (x: number) => ring(angle => [x, pipeRadius * Math.cos(angle), pipeRadius * Math.sin(angle)], "muted");
const velocity = (radius: number) => `peak*(1-(${radius}/${pipeRadius})^2)`;
const profileRadii = [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2];
const pipeProfile = profileRadii.slice(1).map((r, i) => ({
  from: [velocity(profileRadii[i]), profileRadii[i], 0], to: [velocity(r), r, 0], color: "primary",
} satisfies NonNullable<Scene3dSpec["segments"]>[number]));

export const laminarPipeScene: Scene3dSpec = {
  summary: "Aliran berkembang penuh di pipa berjari-jari 2 cm. Panjang panah sebanding dengan laju aksial.",
  showAxes: false,
  parameters: [{ id: "peak", label: "Laju di pusat", symbol: "u_max", unit: "m/s", min: 1, max: 6, step: 0.5, defaultValue: 4 }],
  segments: [...pipeRing(-2.5), ...pipeRing(0), ...pipeProfile,
    { from: [-2.5, -2, 0], to: [0, -2, 0], color: "muted" },
    { from: [-2.5, 2, 0], to: [0, 2, 0], color: "muted" },
  ],
  vectors: [-1, 0, 1].map(y => ({ from: [0, y, 0], to: [velocity(y), y, 0] })),
  points: [{ position: [0, -2, 0], label: "$u(R)=0$" }, { position: [0, 2, 0] }],
  view2d: { plane: "xy", title: "Profil kecepatan pada diameter" },
  readouts: [
    { label: "Laju di pusat", expression: "peak", unit: "m/s" },
    { label: "Laju di setengah jari-jari", expression: velocity(1), unit: "m/s" },
    { label: "Laju di dinding", expression: velocity(2), unit: "m/s" },
    { label: "Laju rata-rata penampang", expression: "peak/2", unit: "m/s" },
  ],
};

const fieldRadii = [2, 4] as const;
const fieldColor = (radius: number) => radius === 2 ? "primary" as const : "secondary" as const;
const fieldMagnitude = (radius: number) => `20*abs(current)/${radius}`;

export const straightWireScene: Scene3dSpec = {
  summary: "Medan magnet mengitari kawat lurus panjang. Tandai arah arus dengan tangan kanan untuk menentukan arah medan.",
  showAxes: false,
  parameters: [{ id: "current", label: "Arus bertanda", symbol: "I", unit: "A", min: -6, max: 6, step: 1, defaultValue: 3 }],
  segments: [
    ...fieldRadii.flatMap(r => ring(angle => [r * Math.cos(angle), r * Math.sin(angle), 0], fieldColor(r))),
    { from: [0, 0, -3.5], to: [0, 0, 3.5], color: "muted" },
  ],
  vectors: [
    { from: [0, 0, 0], to: [0, 0, "current/2"], color: "success", label: "$I$" },
    ...fieldRadii.flatMap(r => ([
      { from: [r, 0, 0], to: [r, `current/${r}`, 0], color: fieldColor(r) },
      { from: [-r, 0, 0], to: [-r, `-current/${r}`, 0], color: fieldColor(r) },
      { from: [0, r, 0], to: [`-current/${r}`, r, 0], color: fieldColor(r) },
      { from: [0, -r, 0], to: [`current/${r}`, -r, 0], color: fieldColor(r) },
    ] satisfies NonNullable<Scene3dSpec["vectors"]>)),
  ],
  view2d: { plane: "xy", title: "Medan dilihat dari arah sumbu z positif" },
  readouts: fieldRadii.map(r => ({ label: `Medan pada ${r} cm`, expression: fieldMagnitude(r), unit: "μT" })),
};

const legacy: Scene3dSpec = {
  summary: "Vektor dengan komponen x dan z.",
  points: [{ position: [1, 0, 1], label: "$P$" }],
  vectors: [{ from: [0, 0, 0], to: [1, 0, 1] }],
};
const thermal: Scene3dSpec = {
  summary: "Kalor mengalir dari ujung panas ke ujung dingin.",
  thermalFields: [{ label: "Batang", shape: "rod", axis: "x", hot: 373, cold: 273, thickness: 2, conductivity: 4, area: 0.5 }],
  readouts: [{ label: "Laju panas", expression: "heatRate", unit: "W" }],
  defaultView: "2d",
  view2d: { plane: "profile" },
};
const animated: Scene3dSpec = {
  summary: "Posisi bola berubah seiring waktu.",
  animation: { min: 0, max: 2, durationSec: 4 },
  spheres: [{ id: "ball", position: ["t", "2*t-t^2", 0], radius: 0.12, label: "$P(t)$", trail: true }],
  readouts: [{ label: "Posisi mendatar", expression: "t", unit: "m" }, { label: "Tinggi", expression: "2*t-t^2", unit: "m" }],
};

export function sceneVisual(id: string, label: string, scene: Scene3dSpec) {
  return learningUiVisualSpecSchema.parse({
    id,
    kind: "learning_ui",
    label,
    description: scene.summary,
    learningObjective: "Hubungkan bentuk dan besaran yang terukur.",
    ui: { version: 1, blocks: [{ id: `${id}-scene`, type: "scene_3d", spec: scene }] },
    staticFallback: { type: "text", summary: label, content: scene.summary },
  });
}

const disk = LEARNING_UI_DISK.ui.blocks[0];
if (disk.type !== "scene_3d") throw new Error("Expected a disk scene");

export const engineeringBaselineScenes = [
  { id: "legacy", scene: legacy, visual: sceneVisual("legacy", "Vektor ruang", legacy) },
  { id: "disk", scene: disk.spec, visual: LEARNING_UI_DISK },
  { id: "thermal", scene: thermal, visual: sceneVisual("thermal", "Aliran kalor di batang", thermal) },
  { id: "animated", scene: animated, visual: sceneVisual("animated", "Lintasan bola", animated) },
  { id: "depth", scene: engineeringDepthScene, visual: sceneVisual("depth", "Balok berpotongan", engineeringDepthScene) },
  { id: "laminar-pipe", scene: laminarPipeScene, visual: sceneVisual("laminar-pipe", "Profil aliran laminar", laminarPipeScene) },
  { id: "straight-wire", scene: straightWireScene, visual: sceneVisual("straight-wire", "Medan magnet kawat lurus", straightWireScene) },
] as const;
