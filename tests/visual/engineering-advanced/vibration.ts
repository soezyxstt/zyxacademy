import type { Mark, SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import type { Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import type { AdvancedLab, Values } from "./contract";

type Coordinates = [heave: number, roll: number];
type Phasor = { real: number; imaginary: number };

const deckHeight = 0.63;
const halfLength = 1.23;
const halfWidth = 0.95;
const plateHalfThickness = 0.061;
const forcePeak = 40;
const mountPositions = [-0.74, 0.74];
const mountStiffness = [18_000, 42_000];

export const vibrationModel = {
  mass: 420,
  inertia: 120,
  dampingTime: 0.006,
  stiffness: [
    mountStiffness[0] + mountStiffness[1],
    mountStiffness[0] * mountPositions[0] + mountStiffness[1] * mountPositions[1],
    mountStiffness[0] * mountPositions[0] ** 2 + mountStiffness[1] * mountPositions[1] ** 2,
  ],
  forcePeak,
};

export const vibrationSites = {
  A: [-1.00, -0.82],
  B: [1.00, 0.82],
  P: [-0.59, -0.25],
  Q: [0.59, 0.25],
} as const;

const { mass, inertia, dampingTime, stiffness: [kHeave, kCoupling, kRoll] } = vibrationModel;

function chassisModes() {
  const a = kHeave / mass;
  const b = kCoupling / Math.sqrt(mass * inertia);
  const d = kRoll / inertia;
  const midpoint = (a + d) / 2;
  const spread = Math.hypot((a - d) / 2, b);
  return [midpoint - spread, midpoint + spread].map(eigenvalue => {
    const heave = b / Math.sqrt(mass);
    const roll = (eigenvalue - a) / Math.sqrt(inertia);
    const normalizer = Math.hypot(Math.sqrt(mass) * heave, Math.sqrt(inertia) * roll);
    const vector: Coordinates = [heave / normalizer, roll / normalizer];
    return { eigenvalue, frequency: Math.sqrt(eigenvalue) / (2 * Math.PI), vector };
  });
}

export const vibrationModes = chassisModes();

export const localVertical = ([heave, roll]: Coordinates, lateral: number) => heave + lateral * roll;

// Mass-normal modes diagonalize C because the mount dashpots have C = dampingTime * K.
export function drivenChassis(frequency: number, forceLateral: number): [Phasor, Phasor] {
  const omega = 2 * Math.PI * frequency;
  const response: [Phasor, Phasor] = [{ real: 0, imaginary: 0 }, { real: 0, imaginary: 0 }];
  for (const { eigenvalue, vector } of vibrationModes) {
    const real = eigenvalue - omega ** 2;
    const imaginary = omega * dampingTime * eigenvalue;
    const modalForce = forcePeak * localVertical(vector, forceLateral);
    const factor = modalForce / (real ** 2 + imaginary ** 2);
    response.forEach((coordinate, index) => {
      coordinate.real += vector[index] * factor * real;
      coordinate.imaginary -= vector[index] * factor * imaginary;
    });
  }
  return response;
}

export function sensorResponse([heave, roll]: [Phasor, Phasor], lateral: number): Phasor {
  return {
    real: heave.real + lateral * roll.real,
    imaginary: heave.imaginary + lateral * roll.imaginary,
  };
}

const magnitude = ({ real, imaginary }: Phasor) => Math.hypot(real, imaginary);
const radians = (degrees: number) => degrees * Math.PI / 180;
const degrees = (angle: number) => angle * 180 / Math.PI;
const atPhase = ({ real, imaginary }: Phasor, phase: number) => real * Math.cos(phase) - imaginary * Math.sin(phase);
const pad = (setting: number) => setting === 0 ? "P" : "Q";

export function vibrationSnapshot(values: Values): Coordinates {
  const phase = radians(values.phase);
  if (values.view === 0) {
    const [heave, roll] = drivenChassis(values.frequency, vibrationSites[pad(values.forceSite)][1]);
    return [atPhase(heave, phase), atPhase(roll, phase)];
  }
  const { vector } = vibrationModes[values.view - 1];
  // Isolated mode shapes have arbitrary amplitude. Set the outer-edge peak to 15 mm solely for viewing.
  const edgePeak = Math.max(Math.abs(localVertical(vector, -halfWidth)), Math.abs(localVertical(vector, halfWidth)));
  const scale = 0.015 * Math.cos(phase) / edgePeak;
  return [vector[0] * scale, vector[1] * scale];
}

type Stroke = Omit<Extract<Mark, { kind: "line" }>, "kind" | "points" | "paint">;
const line = (points: Vec3[], paint: Mark["paint"], stroke: Stroke = {}): Mark => ({ kind: "line", points, paint, ...stroke });
const face = (points: Vec3[], paint: Mark["paint"], opacity?: number): Mark => ({ kind: "face", points, paint, opacity });
const text = (position: Vec3, label: string, paint: Mark["paint"] = "foreground"): Mark => ({ kind: "text", position, label, paint });
const ball = (center: Vec3, radius: number, paint: Mark["paint"], opacity?: number): Mark => ({ kind: "ball", center, radius, paint, opacity });

function deckLoop(y: number): Vec3[] {
  return [[-halfLength, y, -halfWidth], [halfLength, y, -halfWidth], [halfLength, y, halfWidth], [-halfLength, y, halfWidth]];
}

function spring(start: Vec3, seat: Vec3) {
  const turns = 6;
  const coil: Vec3[] = [];
  for (let index = 0; index <= turns * 9; index++) {
    const fraction = index / (turns * 9);
    const angle = fraction * turns * 2 * Math.PI;
    const height = 0.12 + 0.76 * fraction;
    const x = start[0] + height * (seat[0] - start[0]) + 0.094 * Math.cos(angle);
    const y = start[1] + height * (seat[1] - start[1]);
    const z = start[2] + height * (seat[2] - start[2]) + 0.094 * Math.sin(angle);
    coil.push([x, y, z]);
  }
  return [start, ...coil, seat];
}

function chassisFrame(values: Values): SceneFrame {
  const [heave, roll] = vibrationSnapshot(values);
  const sine = Math.sin(roll * values.scale);
  const cosine = Math.cos(roll * values.scale);
  const translate = heave * values.scale;
  const move = ([x, y, z]: Vec3): Vec3 => [
    x, deckHeight + translate + (y - deckHeight) * cosine + z * sine, z * cosine - (y - deckHeight) * sine,
  ];

  const lowerY = deckHeight - plateHalfThickness;
  const topY = deckHeight + plateHalfThickness;
  const lower = deckLoop(lowerY).map(move);
  const upper = deckLoop(topY).map(move);
  const rest = deckLoop(topY);
  const marks: Mark[] = [
    face([[-1.44, 0, -1.11], [1.44, 0, -1.11], [1.44, 0, 1.11], [-1.44, 0, 1.11]], "muted", 0.2),
    face(upper, "primary", 0.83),
    face(lower, "primary", 0.45),
    line([...rest, rest[0]], "muted", { width: 1.4, dashed: true, opacity: 0.78 }),
  ];
  for (let index = 0; index < upper.length; index++) {
    const next = (index + 1) % upper.length;
    marks.push(face([upper[index], upper[next], lower[next], lower[index]], "primary", 0.53));
  }
  marks.push(line([...upper, upper[0]], "primary", { width: 1.9 }));

  for (const [index, lateral] of mountPositions.entries()) {
    const start: Vec3 = [0, 0.056, lateral];
    const seat = move([0, lowerY, lateral]);
    marks.push(
      face([[-0.20, 0.046, lateral - 0.16], [0.20, 0.046, lateral - 0.16],
        [0.20, 0.046, lateral + 0.16], [-0.20, 0.046, lateral + 0.16]], "muted"),
      line(spring(start, seat), "foreground", { width: 1.8 }),
      line([[0.19, 0.056, lateral], move([0.19, lowerY, lateral])], "muted", { width: 2.3 }),
      text([-0.19, 0.20, lateral + (index === 0 ? -0.12 : 0.12)], index === 0 ? "k_L" : "k_R"),
    );
  }

  for (const [label, [x, lateral]] of Object.entries(vibrationSites)) {
    const sensor = label === "A" || label === "B";
    const origin: Vec3 = [x, topY, lateral];
    const current = move(origin);
    const paint = sensor ? "secondary" : "success";
    marks.push(ball(origin, 0.022, "muted", 0.85), ball(current, sensor ? 0.045 : 0.038, paint));
    if (Math.abs(current[1] - origin[1]) > 0.008) {
      marks.push(line([origin, current], paint, { width: sensor ? 2.4 : 1.6, arrow: true }));
    }
    const labelX = current[0] + (x < 0 ? -0.064 : 0.068);
    marks.push(text([labelX, current[1] + 0.095, current[2]], label, paint));
  }

  if (values.view === 0) {
    const [x, lateral] = vibrationSites[pad(values.forceSite)];
    const point = move([x, topY, lateral]);
    const force = Math.cos(radians(values.phase));
    const anchor: Vec3 = [point[0], point[1] + 0.05, point[2]];
    const end: Vec3 = [point[0], anchor[1] + 0.47 * Math.abs(force), point[2]];
    if (Math.abs(force) > 0.035) marks.push(line(force >= 0 ? [anchor, end] : [end, anchor], "error", { width: 3.3, arrow: true }));
    marks.push(text([end[0] + 0.13, end[1] + 0.09, end[2]], Math.abs(force) > 0.035 ? "F" : "F=0", "error"));
  }

  return { marks, fit: [[-1.49, -0.02, -1.19], [1.49, 1.50, 1.19]], axes: ["x", "y", "z"] };
}

function fixed(value: number, digits: number) {
  return (Math.abs(value) < 0.5 * 10 ** -digits ? 0 : value).toFixed(digits);
}

function phaseDifference(a: Phasor, b: Phasor) {
  const productReal = a.real * b.real + a.imaginary * b.imaginary;
  const productImaginary = b.imaginary * a.real - b.real * a.imaginary;
  return Math.abs(degrees(Math.atan2(productImaginary, productReal)));
}

export const vibrationLab: AdvancedLab = {
  id: "vibration",
  title: "Heave and roll of a two-mount chassis",
  prompt: "A guided chassis can only rise and roll. Two preloaded mounts hold it level at rest, 18 kN/m on the left and 42 kN/m on the right. Orbit the upper mode and compare pads P and Q and corner sensors A and B at 0° and 180°. In Driven response, sweep near the natural frequencies, vary the phase, and move the same 40 N peak force between P and Q.",
  model: "The two mounts lie 0.74 m from the centerline. The chassis has a mass of 420 kg and a roll inertia of 120 kg·m². For small vibration, point travel is h + zθ, where z is its signed lateral offset. The steady harmonic response solves (K − ω²M + iωC)q = F[1, z] for a force at offset z and uses mount damping C = (0.006 s)K.",
  camera: { yaw: 0.71, pitch: -0.53, zoom: 1.28 },
  legend: [
    { label: "Moving deck", color: "var(--brand-primary)" },
    { label: "Rest outline", color: "var(--muted-foreground)" },
    { label: "Sensors A and B", color: "var(--color-brand-secondary)" },
    { label: "Actuator pads P and Q", color: "var(--color-status-success)" },
  ],
  controls: [
    { id: "view", label: "View", initial: 2, choices: [
      { value: 2, label: "Upper mode" }, { value: 1, label: "Lower mode" }, { value: 0, label: "Driven response" },
    ] },
    { id: "phase", label: "Phase", initial: 0, min: 0, max: 360, step: 15, unit: "°" },
    { id: "frequency", label: "Drive frequency", initial: 2.81, min: 1, max: 3.5, step: 0.01, unit: "Hz" },
    { id: "forceSite", label: "Actuator pad", initial: 1, choices: [{ value: 0, label: "P" }, { value: 1, label: "Q" }] },
    { id: "scale", label: "Motion scale", initial: 10, choices: [
      { value: 1, label: "1×" }, { value: 5, label: "5×" }, { value: 10, label: "10×" },
    ] },
  ],
  frame: chassisFrame,
  readouts(values) {
    const [heave, roll] = vibrationSnapshot(values);
    const positions = [
      { label: "Natural frequencies", value: vibrationModes.map(mode => `${fixed(mode.frequency, 2)} Hz`).join(" / ") },
      { label: "Heave now", value: `${fixed(heave * 1000, 2)} mm` },
      { label: "Roll now", value: `${fixed(degrees(roll), 2)}°` },
    ];
    if (values.view !== 0) return [...positions, { label: "Mode display", value: "15 mm edge peak before display scaling" }];

    const response = drivenChassis(values.frequency, vibrationSites[pad(values.forceSite)][1]);
    const a = sensorResponse(response, vibrationSites.A[1]);
    const b = sensorResponse(response, vibrationSites.B[1]);
    return [...positions,
      { label: "Sensor A / B peaks", value: `${fixed(magnitude(a) * 1000, 2)} / ${fixed(magnitude(b) * 1000, 2)} mm` },
      { label: "Sensor phase separation", value: `${fixed(phaseDifference(a, b), 0)}°` },
    ];
  },
  challenge: {
    question: "Where should the actuator go to excite the upper mode as little as possible? When that mode vibrates on its own, how do sensors A and B move vertically?",
    choices: [
      { id: "p-together", label: "Pad P. A and B move together." },
      { id: "q-opposite", label: "Pad Q. A and B move in opposite directions." },
      { id: "p-opposite", label: "Pad P. A and B move in opposite directions." },
      { id: "q-together", label: "Pad Q. A and B move together." },
    ],
    correct: "p-opposite",
    explanation: "At each point, the vertical motion is heave plus lateral offset times roll in radians. In the upper mode those terms cancel along a line about 0.25 m toward the softer mount. Pad P lies almost on that line, so a vertical force there couples weakly to the mode. A and B lie on opposite sides of it. Driving at 2.81 Hz, moving the force from Q to P drops sensor B's peak from 4.46 to 0.13 mm. A frequency-response plot locates the peak. The 3D view shows which pads and sensor stations lie on each side of the nodal line.",
  },
  source: {
    label: "MIT OpenCourseWare, Vibration of multi-degree-of-freedom systems",
    url: "https://ocw.mit.edu/courses/2-003sc-engineering-dynamics-fall-2011/pages/vibration-of-multi-degree-of-freedom-systems/",
  },
};
