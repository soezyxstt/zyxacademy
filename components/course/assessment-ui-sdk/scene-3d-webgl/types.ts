import type { DiskSampleRule } from "@/lib/assessment-ui-sdk/revolution-disk-teaching";
import type { Paint, RevolutionDisplay } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import type { Axis3, Vec3 } from "@/lib/assessment-ui-sdk/scene-3d-model";
import type { SceneCamera } from "@/lib/assessment-ui-sdk/scene-3d-projection";

export type { SceneCamera };

export interface ProductionSceneOptions {
  display?: RevolutionDisplay;
  sliceCount?: number;
  selectedSlice?: number;
  sampleRule?: DiskSampleRule;
  isolated?: boolean;
  showAxes?: boolean;
  surfaceGrid?: boolean;
}

interface PaintedPrimitive {
  id: string;
  paint: Paint;
  opacity?: number;
}

export type SceneSolid = PaintedPrimitive & (
  | { kind: "box"; center: Vec3; size: Vec3 }
  | { kind: "cylinder"; center: Vec3; axis: Axis3; radius: number; topRadius: number; height: number }
  | { kind: "sphere"; center: Vec3; radius: number; dot?: boolean }
  | { kind: "slice"; axis: Axis3; from: number; to: number; inner: number; outer: number;
      method: "disk" | "washer" | "shell"; sample: number; active: boolean }
  | { kind: "thermal"; center: Vec3; axis: Axis3; thickness: number; area: number;
      hot: number; cold: number; shape: "slab" | "rod" | "surface"; mode: "conduction" | "convection" | "radiation" }
);

export interface SceneMesh extends PaintedPrimitive {
  kind: "surface" | "revolution";
  positions: Vec3[];
  indices: number[];
  elevation?: number[];
  grid?: number[];
}

export interface SceneCurve extends PaintedPrimitive {
  points: Vec3[];
  radius: number;
  dashed?: boolean;
  smooth?: boolean;
  metalness?: number;
}

export interface SceneArrow extends PaintedPrimitive {
  from: Vec3;
  to: Vec3;
  radius: number;
  dashed?: boolean;
}

export interface SceneLabelAnchor {
  id: string;
  position: Vec3;
  label: string;
  paint: Paint;
  axis?: boolean;
  lift?: number;
}

export interface SceneProjectionFrame {
  points: Vec3[];
  spheres: { center: Vec3; radius: number }[];
  min: Vec3;
  max: Vec3;
  center: Vec3;
  extent: number;
  verticalAxis: "y" | "z";
}

export interface ProductionScene {
  solids: SceneSolid[];
  meshes: SceneMesh[];
  curves: SceneCurve[];
  arrows: SceneArrow[];
  grid: Vec3[];
  labels: SceneLabelAnchor[];
  projection: SceneProjectionFrame;
}

export interface ProjectedScenePoint {
  /** Coordinates in CSS pixels relative to the lease container. */
  x: number;
  y: number;
  depth: number;
  visible: boolean;
}

export interface ProjectedSceneLabel extends SceneLabelAnchor, ProjectedScenePoint {
  /** Estimated room for the MathText pill, in CSS pixels. */
  width: number;
  height: number;
}

export type ProductionRenderMode = "webgl" | "svg";

export interface ProductionWebGLOptions {
  data: ProductionScene;
  camera: SceneCamera;
  /** Disable canvas gestures when the viewer handles gestures on its wrapper. */
  interactive?: boolean;
  onLeaseChange?: (active: boolean) => void;
  onModeChange?: (mode: ProductionRenderMode) => void;
  onCameraChange?: (nextCamera: SceneCamera) => void;
  onProjectedLabels?: (positions: ProjectedSceneLabel[]) => void;
}

export interface ProductionWebGLLease {
  update(data: ProductionScene): void;
  setCameraState(camera: SceneCamera): void;
  getCameraState(): SceneCamera;
  projectPoint(point: Vec3): ProjectedScenePoint | undefined;
  getMode(): ProductionRenderMode;
  /** Request the canvas again, including after another viewer has claimed it. */
  retryWebGL(): void;
  release(): void;
}
