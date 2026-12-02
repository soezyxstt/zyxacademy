import { diskTeachingOptionsSchema, scene3dSpecSchema, type Scene3dSpec } from "@/lib/assessment-ui-sdk/scene-3d-schema";
import { normalizeLegacyGraphExpression } from "@/lib/zyra/canvas/expression";
import type { DiskTeachingOptions } from "@/lib/assessment-ui-sdk/revolution-disk-teaching";

type Vec3 = [number, number, number];
type Axis3 = "x" | "y" | "z";
type RevolutionMethod = "disk" | "washer" | "shell";

interface Scene3dPoint {
  position: Vec3;
  label?: string;
  color?: string;
}

interface Scene3dVector {
  from: Vec3;
  to: Vec3;
  label?: string;
  color?: string;
}

interface Scene3dSegment extends Scene3dVector {
  arrow?: boolean;
}

interface Scene3dBox {
  center: Vec3;
  size: Vec3;
  label?: string;
  color?: string;
}

interface Scene3dCylinder {
  center: Vec3;
  radius: number;
  topRadius: number;
  height: number;
  axis: Axis3;
  label?: string;
  color?: string;
}

interface Scene3dRevolution {
  fn: string;
  innerFn?: string;
  axis: "x" | "y";
  range: [number, number];
  method: RevolutionMethod;
  slices: number;
  diskTeaching?: DiskTeachingOptions;
  label?: string;
  color?: string;
}

interface Scene3dSurface {
  fn: string;
  xRange: [number, number];
  yRange: [number, number];
  steps: number;
  label?: string;
  color?: string;
}

interface Parsed3dPrimitives {
  points: Scene3dPoint[];
  vectors: Scene3dVector[];
  segments: Scene3dSegment[];
  boxes: Scene3dBox[];
  cylinders: Scene3dCylinder[];
  revolutions: Scene3dRevolution[];
  surfaces: Scene3dSurface[];
  showAxes: boolean;
  summary?: string;
}

function parseVec3(raw: unknown): Vec3 | null {
  if (Array.isArray(raw) && raw.length >= 3) {
    const [x, y, z] = raw.map(Number);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return [x, y, z];
    }
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    const x = Number(obj.x);
    const y = Number(obj.y);
    const z = Number(obj.z);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      return [x, y, z];
    }
  }
  return null;
}

function parseRange2(raw: unknown, fallback: [number, number]): [number, number] {
  if (Array.isArray(raw) && raw.length >= 2) {
    const a = Number(raw[0]);
    const b = Number(raw[1]);
    if (Number.isFinite(a) && Number.isFinite(b) && a !== b) {
      return a < b ? [a, b] : [b, a];
    }
  }
  return fallback;
}

function sanitizeExpression(raw: string): string {
  return normalizeLegacyGraphExpression(raw
    .trim()
    .replace(/^\$+|\$+$/g, "")
    .replace(/^[a-zA-Z]\s*\(\s*[a-zA-Z]\s*(?:,\s*[a-zA-Z]\s*)?\)\s*=\s*/, "")
    .replace(/^[yzr]\s*=\s*/i, "")
    .replace(/\\sqrt\{([^}]+)\}/g, "sqrt($1)")
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, "(($1)/($2))")
    .replace(/\\pi\b/g, "pi")
    .replace(/\\sin\b/g, "sin")
    .replace(/\\cos\b/g, "cos")
    .replace(/\\tan\b/g, "tan")
    .replace(/\\ln\b/g, "log")
    .replace(/\\cdot/g, "*"));
}

function parseRevolutionSpec(rec: Record<string, unknown>): Scene3dRevolution | null {
  const fnRaw = rec.fn ?? rec.formula ?? rec.expression ?? rec.outerFn ?? rec.curve;
  if (typeof fnRaw !== "string" || !fnRaw.trim()) return null;
  const innerRaw = rec.innerFn ?? rec.innerFormula ?? rec.innerCurve;
  const innerFn = typeof innerRaw === "string" && innerRaw.trim() ? innerRaw.trim() : undefined;
  const axis: "x" | "y" = rec.axis === "y" || rec.axis === "Y" ? "y" : "x";
  const range = parseRange2(rec.range ?? rec.xRange ?? rec.yRange ?? rec.domain, [0, 2]);
  const rawMethod = typeof rec.method === "string" ? rec.method.toLowerCase() : "";
  const method: RevolutionMethod =
    rawMethod === "shell" || rawMethod === "kulit_tabung"
      ? "shell"
      : rawMethod === "washer" || rawMethod === "cincin" || innerFn
        ? "washer"
        : "disk";
  const rawSlices = Number(rec.slices ?? rec.partitions ?? rec.n ?? 8);
  const slices = Number.isFinite(rawSlices) ? Math.max(3, Math.min(24, Math.round(rawSlices))) : 8;
  const diskOptions = diskTeachingOptionsSchema.safeParse(rec.diskTeaching);
  return {
    fn: sanitizeExpression(fnRaw),
    diskTeaching: diskOptions.success && method === "disk" && axis === "x" ? diskOptions.data : undefined,
    innerFn: innerFn ? sanitizeExpression(innerFn) : undefined,
    axis,
    range,
    method,
    slices,
    label: typeof rec.label === "string" ? rec.label : undefined,
    color: typeof rec.color === "string" ? rec.color : undefined,
  };
}

function parseSurfaceSpec(rec: Record<string, unknown>): Scene3dSurface | null {
  const fnRaw = rec.fn ?? rec.formula ?? rec.expression ?? rec.z;
  if (typeof fnRaw !== "string" || !fnRaw.trim()) return null;
  const xRange = parseRange2(rec.xRange ?? rec.range, [-2, 2]);
  const yRange = parseRange2(rec.yRange ?? rec.range, [-2, 2]);
  const rawSteps = Number(rec.steps ?? rec.resolution ?? 10);
  const steps = Number.isFinite(rawSteps) ? Math.max(4, Math.min(18, Math.round(rawSteps))) : 10;
  return {
    fn: sanitizeExpression(fnRaw),
    xRange,
    yRange,
    steps,
    label: typeof rec.label === "string" ? rec.label : undefined,
    color: typeof rec.color === "string" ? rec.color : undefined,
  };
}

function extract3dPrimitives(spec: Record<string, unknown>): Parsed3dPrimitives {
  const points: Scene3dPoint[] = [];
  const vectors: Scene3dVector[] = [];
  const segments: Scene3dSegment[] = [];
  const boxes: Scene3dBox[] = [];
  const cylinders: Scene3dCylinder[] = [];
  const revolutions: Scene3dRevolution[] = [];
  const surfaces: Scene3dSurface[] = [];

  // Top-level revolution or surface shorthand
  if (spec.type === "revolution" || spec.type === "solid_of_revolution" || spec.kind === "revolution") {
    const rev = parseRevolutionSpec(spec);
    if (rev) revolutions.push(rev);
  } else if (spec.revolution && typeof spec.revolution === "object" && !Array.isArray(spec.revolution)) {
    const rev = parseRevolutionSpec(spec.revolution as Record<string, unknown>);
    if (rev) revolutions.push(rev);
  }

  if (spec.type === "surface" || spec.kind === "surface") {
    const surf = parseSurfaceSpec(spec);
    if (surf) surfaces.push(surf);
  } else if (spec.surface && typeof spec.surface === "object" && !Array.isArray(spec.surface)) {
    const surf = parseSurfaceSpec(spec.surface as Record<string, unknown>);
    if (surf) surfaces.push(surf);
  }

  const rawPoints = Array.isArray(spec.points) ? spec.points : [];
  for (const item of rawPoints) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const position = parseVec3(rec.position ?? rec.coords ?? rec);
    if (position) {
      points.push({
        position,
        label: typeof rec.label === "string" ? rec.label : undefined,
        color: typeof rec.color === "string" ? rec.color : undefined,
      });
    }
  }

  const rawVectors = Array.isArray(spec.vectors) ? spec.vectors : [];
  for (const item of rawVectors) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const from = parseVec3(rec.from ?? rec.origin) ?? [0, 0, 0];
    const to = parseVec3(rec.to ?? rec.end ?? rec.direction ?? rec);
    if (to) {
      vectors.push({
        from,
        to,
        label: typeof rec.label === "string" ? rec.label : undefined,
        color: typeof rec.color === "string" ? rec.color : undefined,
      });
    }
  }

  const rawSegments = Array.isArray(spec.segments) ? spec.segments : [];
  for (const item of rawSegments) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const from = parseVec3(rec.from ?? rec.start);
    const to = parseVec3(rec.to ?? rec.end);
    if (from && to) {
      segments.push({
        from,
        to,
        arrow: rec.arrow === true,
        label: typeof rec.label === "string" ? rec.label : undefined,
        color: typeof rec.color === "string" ? rec.color : undefined,
      });
    }
  }

  const rawObjects = Array.isArray(spec.objects)
    ? spec.objects
    : Array.isArray(spec.primitives)
      ? spec.primitives
      : [];
  for (const item of rawObjects) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const kind =
      typeof rec.type === "string"
        ? rec.type.toLowerCase()
        : typeof rec.kind === "string"
          ? rec.kind.toLowerCase()
          : "";
    if (kind === "box" || kind === "cube" || kind === "prism") {
      const center = parseVec3(rec.center ?? rec.position) ?? [0, 0, 0];
      const size =
        parseVec3(rec.size ?? rec.dimensions) ??
        (typeof rec.edge === "number" && Number.isFinite(rec.edge)
          ? [rec.edge, rec.edge, rec.edge]
          : [2, 2, 2]);
      boxes.push({
        center,
        size,
        label: typeof rec.label === "string" ? rec.label : undefined,
        color: typeof rec.color === "string" ? rec.color : undefined,
      });
    } else if (kind === "revolution" || kind === "solid_of_revolution" || kind === "lathe") {
      const rev = parseRevolutionSpec(rec);
      if (rev) revolutions.push(rev);
    } else if (kind === "surface") {
      const surf = parseSurfaceSpec(rec);
      if (surf) surfaces.push(surf);
    } else if (kind === "cylinder" || kind === "disk" || kind === "cone") {
      const center = parseVec3(rec.center ?? rec.position) ?? [0, 0, 0];
      const radius = Number(rec.radius ?? rec.r ?? 1);
      const topRadius =
        kind === "cone"
          ? Number(rec.topRadius ?? 0)
          : Number(rec.topRadius ?? rec.radius ?? rec.r ?? 1);
      const height = Number(rec.height ?? rec.thickness ?? (kind === "disk" ? 0.35 : 2));
      const axis: Axis3 =
        rec.axis === "x" || rec.axis === "y" || rec.axis === "z" ? rec.axis : "y";
      if (Number.isFinite(radius) && Number.isFinite(height) && radius > 0 && height > 0) {
        cylinders.push({
          center,
          radius,
          topRadius: Number.isFinite(topRadius) && topRadius >= 0 ? topRadius : radius,
          height,
          axis,
          label: typeof rec.label === "string" ? rec.label : undefined,
          color: typeof rec.color === "string" ? rec.color : undefined,
        });
      }
    } else if (kind === "vector" || kind === "line" || kind === "segment") {
      const from = parseVec3(rec.from ?? rec.start) ?? [0, 0, 0];
      const to = parseVec3(rec.to ?? rec.end ?? rec.direction);
      if (to) {
        const endpoints = {
          from,
          to,
          label: typeof rec.label === "string" ? rec.label : undefined,
          color: typeof rec.color === "string" ? rec.color : undefined,
        };
        if (kind === "vector") vectors.push(endpoints);
        else segments.push({ ...endpoints, arrow: rec.arrow === true });
      }
    } else if (kind === "point" || kind === "sphere") {
      const position = parseVec3(rec.position ?? rec.center);
      if (position) {
        points.push({
          position,
          label: typeof rec.label === "string" ? rec.label : undefined,
          color: typeof rec.color === "string" ? rec.color : undefined,
        });
      }
    }
  }

  const summary =
    typeof spec.summary === "string" && spec.summary.trim()
      ? spec.summary.trim()
      : typeof spec.description === "string" && spec.description.trim()
        ? spec.description.trim()
        : undefined;

  return {
    points,
    vectors,
    segments,
    boxes,
    cylinders,
    revolutions,
    surfaces,
    showAxes: spec.showAxes !== false && spec.axes !== false,
    summary,
  };
}

const colors = new Set(["primary", "secondary", "success", "warning", "error", "muted"]);
function annotation<T extends { color?: string }>(item: T) {
  return { ...item, color: item.color === "destructive" ? "error" : colors.has(item.color ?? "") ? item.color : undefined };
}

/** Compatibility for older assessment blocks that predate the validated scene contract. */
export function parseLegacyScene3d(spec: Record<string, unknown>): Scene3dSpec | null {
  // The early block renderer allowed canonical scenes with an omitted summary.
  if (typeof spec.summary !== "string" || !spec.summary.trim()) {
    const canonical = scene3dSpecSchema.safeParse({ ...spec, summary: "Visual 3D interaktif" });
    if (canonical.success) return canonical.data;
  }
  if (["defaultView", "view2d", "parameters", "readouts", "animation", "spheres", "bonds", "thermalFields", "collision"].some(key => key in spec)) return null;
  const legacy = extract3dPrimitives(spec);
  const candidate = scene3dSpecSchema.safeParse({
    points: legacy.points.map(annotation),
    vectors: legacy.vectors.map(annotation),
    segments: legacy.segments.map(annotation),
    objects: [
      ...legacy.boxes.map(item => ({ ...annotation(item), type: "box" })),
      ...legacy.cylinders.map(item => ({ ...annotation(item), type: "cylinder" })),
      ...legacy.revolutions.filter(item => item !== legacy.revolutions[0] || !item.diskTeaching)
        .map(item => ({ ...annotation(item), type: "revolution" })),
      ...legacy.surfaces.map(item => ({ ...annotation(item), type: "surface" })),
    ],
    revolution: legacy.revolutions[0]?.diskTeaching ? annotation(legacy.revolutions[0]) : undefined,
    showAxes: legacy.showAxes,
    summary: legacy.summary ?? "Visual 3D interaktif",
  });
  return candidate.success ? candidate.data : null;
}
