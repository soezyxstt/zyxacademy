import type { Scene3dSpec } from "../../../lib/assessment-ui-sdk/scene-3d-schema";

export type Vec3 = [number, number, number];
export type Vec2 = [number, number];
export type ScalarRange = [number, number];

export type MaterialPresetName =
  | "steel" | "brass" | "copper" | "aluminum" | "darkSteel"
  | "glass" | "acrylic" | "water" | "oil" | "rubber" | "ceramic"
  | "coilA" | "coilB" | "coilC" | "accent" | "primary" | "secondary"
  | "success" | "warning" | "error" | "muted";

export type CustomMaterial = {
  color: string;
  metalness?: number;
  roughness?: number;
  opacity?: number;
  transmission?: number;
  emissive?: string;
  emissiveIntensity?: number;
  wireframe?: boolean;
  unlit?: boolean;
};

export type MaterialPreset = MaterialPresetName | CustomMaterial;
export type ColormapName = "coolwarm" | "viridis" | "inferno" | "turbo";
/** Keeps world-space points where normal · point + constant is nonnegative. */
export type ClipPlaneDef = { normal: Vec3; constant: number };
export type CampusBounds = { min: Vec3; max: Vec3 };
export type CampusCamera = { position: Vec3; target: Vec3; fov?: number };

export type CylinderShape = {
  kind: "cylinder";
  /** Bottom and top centers. The cylinder is built along local +Y before alignment. */
  from: Vec3;
  to: Vec3;
  radiusTop: number;
  radiusBottom?: number;
  innerRadius?: number;
  /** Omits axial caps while retaining the wall faces along a longitudinal cut. */
  openEnded?: boolean;
  /** Radians from local +Z toward +X. */
  thetaStart?: number;
  thetaLength?: number;
  radialSegments?: number;
};

export type RingShape = {
  kind: "ring" | "annulus";
  center: Vec3;
  normal: Vec3;
  innerRadius: number;
  outerRadius: number;
  thickness?: number;
  /** Radians from local +X toward +Y, with the ring lying in local XY. */
  thetaStart?: number;
  thetaLength?: number;
};

export type SolidPrimitive = {
  id: string;
  material: MaterialPreset;
  clipPlaneIndices?: number[];
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Local XYZ Euler angles in radians, applied before alignment to the authored axis. */
  rotation?: Vec3;
  /** World-space offset for centered or endpoint solids, or the origin of a prism. */
  position?: Vec3;
} & (
  | CylinderShape
  | { kind: "box"; center: Vec3; size: Vec3 }
  | RingShape
  | { kind: "sphere"; center: Vec3; radius: number }
  | { kind: "torus"; center: Vec3; normal: Vec3; radius: number; tube: number; arc?: number }
  /** Extrudes the local XY outline from local z = 0 to depth. */
  | { kind: "extrudedSlotRing" | "polygonPrism"; points2d: Vec2[]; holes2d?: Vec2[][]; depth: number }
);

export type CurvePrimitive = {
  kind?: "curve3d" | "tube3d";
  id: string;
  points: Vec3[];
  radius?: number;
  material?: MaterialPreset;
  /** Samples correspond to points. Explicit colors take precedence over scalars. */
  colors?: string[];
  scalars?: number[];
  colormap?: ColormapName;
  scalarRange?: ScalarRange;
  dashed?: boolean;
  arrowEnd?: boolean;
  clipPlaneIndices?: number[];
};

export type SurfacePrimitive = {
  id: string;
  uCount: number;
  vCount: number;
  /** XYZ triples in row-major order, with u varying fastest. */
  positions: Float32Array | number[];
  scalars?: Float32Array | number[];
  colormap?: ColormapName;
  scalarRange?: ScalarRange;
  material?: MaterialPreset;
  opacity?: number;
  doubleSided?: boolean;
  unlitScalar?: boolean;
  wireframeOverlay?: boolean;
  clipPlaneIndices?: number[];
};

export type FieldVector = { origin: Vec3; dir: Vec3; length: number; scalar?: number; color?: string };
export type VectorField = {
  id: string;
  vectors: FieldVector[];
  colormap?: ColormapName;
  scalarRange?: ScalarRange;
  defaultColor?: string;
  shaftRadius?: number;
  headRadius?: number;
  headLengthRatio?: number;
};

export type CoordFrame = {
  id: string;
  origin: Vec3;
  xAxis: Vec3;
  yAxis: Vec3;
  zAxis: Vec3;
  size: number;
  labels?: [string, string, string];
};

export type AngleArc = {
  id: string;
  center: Vec3;
  normal: Vec3;
  startDir: Vec3;
  angleRad: number;
  radius: number;
  color?: string;
  arrowEnd?: boolean;
  label?: string;
};

export type ParticleGroup = { id: string; points: Vec3[]; radius: number; color: string; opacity?: number };
export type LabelTone = "neutral" | "primary" | "secondary" | "success" | "warning" | "error";
export type CampusLabel = { id: string; position: Vec3; tex?: string; text?: string; tone?: LabelTone };
export type CampusReadout = { label: string; tex?: string; value: string; unit?: string; emphasis?: boolean };
export type CampusLinked2d = { title: string; svg: string; ariaLabel: string; caption?: string };
export type CampusColorbar = { label: string; unit: string; colormap: ColormapName; min: number; max: number; ticks?: number[] };

export type CampusSceneData = {
  bounds: CampusBounds;
  clipPlanes?: ClipPlaneDef[];
  solids: SolidPrimitive[];
  curves: CurvePrimitive[];
  surfaces: SurfacePrimitive[];
  vectorFields: VectorField[];
  coordFrames: CoordFrame[];
  angleArcs: AngleArc[];
  particles?: ParticleGroup[];
  labels: CampusLabel[];
  readouts: CampusReadout[];
  linked2d: CampusLinked2d;
  colorbar?: CampusColorbar;
};

type ControlBase = {
  id: string;
  label: string;
  resetsPhase?: boolean;
  disabledWhen?: (state: Record<string, number>) => boolean;
};
export type LabControl = ControlBase & (
  | { kind: "slider"; min: number; max: number; step: number; unit?: string; format?: (value: number) => string }
  | { kind: "select"; options: Array<{ value: number; label: string; values?: Record<string, number> }> }
  /** Toggle values use 0 for off and 1 for on. */
  | { kind: "toggle" }
);

export type CampusLab = {
  id: string;
  courseCode: string;
  courseName: string;
  discipline: "Teknik Mesin" | "Teknik Elektro" | "Matematika" | "Fisika";
  sourceRef: string;
  title: string;
  subtitle: string;
  prompt: string;
  modelNotes: string;
  camera: CampusCamera;
  controls: LabControl[];
  defaults: Record<string, number>;
  animation?: { defaultPlaying?: boolean; speedRadPerSec: number; label?: string; continuous?: boolean };
  legend: Array<{ label: string; color: string }>;
  challenge: { question: string; choices: Array<{ id: string; label: string }>; correctId: string; explanation: string };
  sample(state: Record<string, number>, phaseRad: number): CampusSceneData;
  buildBaselineSpec(state: Record<string, number>, phaseRad: number): Scene3dSpec;
};
