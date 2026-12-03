import { engineeringDepthScene } from "../../fixtures/engineering-3d-depth";
import { buildSceneFrame, type Mark, type SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { add, mul, resolveScene, type Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import { DEFAULT_SCENE_CAMERA } from "../../../lib/assessment-ui-sdk/scene-3d-projection";

type Lesson = {
  title: string;
  description: string;
  formula?: string;
  source?: { label: string; url?: string };
  annotation: string;
  control?: { label: string; min: number; max: number; step: number; initial: number; unit: string };
  flatView?: { label: string; plane: "xy" | "xz" };
  readout?: (value: number, reversed: boolean, flat: boolean) => string;
  frame: (value: number, reversed: boolean, flat: boolean) => SceneFrame;
};

function line(points: Vec3[], paint: Mark["paint"], width = 1.5, arrow = false, opacity = 1): Mark {
  return { kind: "line", points, paint, width, arrow, opacity };
}

function math(position: Vec3, label: string, paint: Mark["paint"] = "foreground"): Mark {
  return { kind: "text", position, label, paint };
}

function anchor(position: Vec3, label: string, paint: Mark["paint"] = "secondary"): Mark[] {
  return [{ kind: "ball", center: position, radius: 0.043, paint }, math(position, label, paint)];
}

function circlePoints(
  point: (angle: number) => Vec3,
  start = 0,
  end = 2 * Math.PI,
  steps = 48,
) {
  return Array.from({ length: steps + 1 }, (_, index) => point(start + (end - start) * index / steps));
}

const radiusCm = 2;
const speedAt = (fraction: number) => 1 - fraction * fraction;

function pipeFrame(radius: number, _reversed: boolean, flat: boolean): SceneFrame {
  const fraction = radius / radiusCm;
  const pipeRadius = 1.15;
  const at = (x: number, angle: number): Vec3 => [x, pipeRadius * Math.cos(angle), pipeRadius * Math.sin(angle)];
  const tail = -1.45;
  const profile = (s: number): Vec3 => [tail + 2.4 * speedAt(s), pipeRadius * s, 0];
  const fit: Vec3[] = [[-2.7, -1.18, -1.18], [2.7, 1.18, 1.18]];
  if (flat) return {
    fit: [[-0.85, -1.18, 0], [3.2, 1.53, 0]],
    axes: ["u", "y/R", "z"],
    marks: [
      line([[0, -1.18, 0], [0, 1.34, 0]], "muted", 1, true),
      line([[0, 0, 0], [3.2, 0, 0]], "muted", 1, true),
      line(Array.from({ length: 41 }, (_, i) => {
        const s = i / 20 - 1;
        return [2.4 * speedAt(s), pipeRadius * s, 0];
      }), "primary", 3.3),
      line([[0, pipeRadius * fraction, 0], [2.4 * speedAt(fraction), pipeRadius * fraction, 0]], "secondary", 2, true),
      ...anchor([2.4 * speedAt(fraction), pipeRadius * fraction, 0], "u(r)"),
      math([-0.78, 1.34, 0], "y/R"),
      math([3.2, 0, 0], "u"),
    ],
  };

  const marks: Mark[] = [];
  for (let i = 0; i < 32; i++) {
    const a = Math.PI * i / 32;
    const b = Math.PI * (i + 1) / 32;
    marks.push({ kind: "face", points: [at(-2.65, a), at(-2.65, b), at(2.65, b), at(2.65, a)], paint: "muted", opacity: 0.25 });
  }
  for (const x of [-2.65, 2.65]) marks.push(line(circlePoints(angle => at(x, angle)), "muted", 1.35));
  marks.push(line([at(-2.65, 0), at(2.65, 0)], "muted"), line([at(-2.65, Math.PI), at(2.65, Math.PI)], "muted"));
  marks.push(line(circlePoints(angle => at(tail, angle)), "muted", 1.05, false, 0.57));
  for (let i = -4; i <= 4; i++) {
    const s = i / 5;
    const tip = profile(s);
    marks.push(line([[tail, tip[1], 0], tip], "primary", 2.15, true, 0.9));
  }
  marks.push(line(Array.from({ length: 41 }, (_, i) => profile(i / 20 - 1)), "primary", 2.05));
  const sample = profile(fraction);
  marks.push(line([[tail, 0, 0], [tail, sample[1], 0]], "secondary", 1.4));
  if (fraction !== 1) marks.push(line([[tail, sample[1], 0], sample], "secondary", 3.25, true));
  marks.push(...anchor(sample, "u(r)"));
  return { marks, fit, axes: ["x", "y", "z"] };
}

export function fieldMicrotesla(cm: number) {
  return 200 / cm;
}

export function wireProbe(radius: number, flat: boolean, angle = -0.37) {
  const radial: Vec3 = [Math.cos(angle), 0, -Math.sin(angle)];
  const tangent: Vec3 = [Math.sin(angle), 0, Math.cos(angle)];
  const point: Vec3 = add(mul(radial, radius * 0.16), [0, flat ? 0 : 0.92, 0]);
  return { point, radial, tangent };
}

export function wireFrame(radius: number, reversed: boolean, flat: boolean, options?: { angle?: number; geometryOnly?: boolean }): SceneFrame {
  const direction = reversed ? -1 : 1;
  const wireRadius = 0.13;
  const marks: Mark[] = [];
  // The shared +depth projector reflects the screen basis. Flip z for this
  // right-handed field so circulation is counterclockwise when current points toward the viewer.
  const at = (r: number, height: number, angle: number): Vec3 => [r * Math.cos(angle), height, -r * Math.sin(angle)];
  const fit: Vec3[] = [[-1.91, -2.3, -1.91], [1.91, 2.3, 1.91]];
  if (!flat) {
    for (let i = 0; i < 24; i++) {
      const a = 2 * Math.PI * i / 24;
      const b = 2 * Math.PI * (i + 1) / 24;
      marks.push({ kind: "face", points: [at(wireRadius, -2.28, a), at(wireRadius, -2.28, b),
        at(wireRadius, 2.28, b), at(wireRadius, 2.28, a)], paint: "muted" });
    }
    for (const y of [-2.28, 2.28]) {
      marks.push({ kind: "face", points: circlePoints(angle => at(wireRadius, y, angle), 0, 2 * Math.PI, 24).slice(0, -1), paint: "muted" });
    }
    marks.push(line([[-0.26, -1.72 * direction, 0], [-0.26, 1.72 * direction, 0]], "secondary", 2.4, true));
    marks.push(math([-0.38, 1.72 * direction, 0], "I"));
  } else {
    marks.push({ kind: "ball", center: [0, 0, 0], radius: wireRadius, paint: "muted" });
    marks.push(math([0, 0, 0], reversed ? "I \\otimes" : "I \\odot", "secondary"));
  }

  if (options?.geometryOnly) return { marks, fit, axes: ["x", "y", "z"] };

  for (const y of flat ? [0] : [-0.92, 0.92]) {
    for (const r of [0.57, 1.06, 1.88]) {
      marks.push(line(circlePoints(angle => at(r, y, angle)), "primary", 1.8, false, 0.8));
      for (const angle of [0.34, 2.38, 4.5]) {
        marks.push(line(circlePoints(theta => at(r, y, theta), angle, angle - 0.25 * direction, 4), "primary", 2.45, true));
      }
    }
  }

  const { point, tangent } = wireProbe(radius, flat, options?.angle);
  const tip = add(point, mul(tangent, 0.032 * fieldMicrotesla(radius) * direction));
  marks.push(line([[0, point[1], 0], point], "secondary", 1.3));
  marks.push(line([point, tip], "secondary", 3.15, true));
  marks.push(...anchor(point, "\\vec{B}"));
  return { marks, fit, axes: ["x", "y", "z"] };
}

export const lessons = {
  depth: {
    title: "Intersecting solids",
    description: "Two opaque solids cross. The foreground solid changes across the overlap.",
    annotation: "The h sub A label and green marker identify the top of the blue solid A.",
    frame: () => {
      const model = resolveScene(engineeringDepthScene, {}, 0);
      const frame = buildSceneFrame(engineeringDepthScene, model, {}, 0, { view: "3d" });
      // Attach the annotation to the exposed top of A in this lab.
      const label = frame.marks.find(mark => mark.kind === "text");
      if (label) {
        label.position = [-2.55, 1.06, 0.35];
        frame.marks.push({ kind: "ball", center: label.position, radius: 0.10, paint: "success" });
      }
      return frame;
    },
  },
  pipe: {
    title: "Laminar flow in a pipe",
    description: "In a fully developed flow, the velocity profile has the same shape along the pipe. Arrow length shows axial speed. At the wall, the fluid is stationary.",
    annotation: "The u of r label marks the speed at the selected distance from the center.",
    formula: "u(r) = u_{\\max}\\left[1-\\left(\\frac{r}{R}\\right)^2\\right]",
    source: { label: "Munson et al., Fundamentals of Fluid Mechanics, 7th edition, §8.2.1, p. 409" },
    control: { label: "Distance from pipe center", min: 0, max: 2, step: 0.1, initial: 1, unit: "cm" },
    flatView: { label: "Velocity profile", plane: "xy" },
    readout: (r: number) => `Axial speed ${(0.08 * speedAt(r / radiusCm)).toFixed(3)} m/s`,
    frame: pipeFrame,
  },
  wire: {
    title: "Magnetic field around a wire",
    description: "The field circles a long straight wire. Point your right thumb along the current to find the direction of the field. The highlighted tangent gets shorter farther from the wire.",
    annotation: "I marks current. The B arrow marks the magnetic field tangent at the selected distance.",
    formula: "B(r) = \\frac{\\mu_0 |I|}{2\\pi r},\\qquad |I|=10\\,\\mathrm{A}",
    source: { label: "OpenStax University Physics, §12.2", url: "https://openstax.org/books/university-physics-volume-2/pages/12-2-magnetic-field-due-to-a-thin-straight-wire" },
    control: { label: "Distance from wire axis", min: 4, max: 11, step: 1, initial: 5, unit: "cm" },
    flatView: { label: "Cross-section", plane: "xz" },
    readout: (r: number, reversed: boolean, flat: boolean) => {
      const direction = flat ? (reversed ? "away from you" : "toward you") : (reversed ? "down" : "up");
      return `Field ${fieldMicrotesla(r).toFixed(1)} µT · Current ${direction}`;
    },
    frame: wireFrame,
  },
} satisfies Record<string, Lesson>;

export type LessonId = keyof typeof lessons;
export const lessonCameras = {
  depth: DEFAULT_SCENE_CAMERA,
  pipe: { yaw: 0.77, pitch: -0.35, zoom: 1.26 },
  wire: { yaw: 0.49, pitch: -0.55, zoom: 1.55 },
} satisfies Record<LessonId, typeof DEFAULT_SCENE_CAMERA>;
export function getLesson(id: LessonId): Lesson {
  return lessons[id];
}
