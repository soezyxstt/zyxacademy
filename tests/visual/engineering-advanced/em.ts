import type { Mark, SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { add, cross, dot, mul, norm, sub, unit, type Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import type { AdvancedLab, Values } from "./contract";

export const electricScale = 30; // V/m
const impedance = 376.730313668; // Vacuum wave impedance in ohms
const lightSpeed = 299792458; // m/s
export const fluxScale = electricScale ** 2 / impedance;
export const detectorNormal = unit([1, 2, -1]);
const kA = unit([1, 2, 2]), kB = unit([-2, 2, 1]);
const pA = unit([2, -1, 0]), pB = unit([1, 1, 0]);
const qB = cross(kB, pB);
const magneticA = cross(kA, pA);
const magneticB = cross(kB, pB);
const magneticQuadratureB = cross(kB, qB);
const period = 2 * Math.PI;
const radians = (degrees: number) => degrees * Math.PI / 180;

type WaveSettings = { phase: number; polarization: number };

export function fieldAt(point: Vec3, time: number, settings: WaveSettings) {
  // Coordinate units are metres at wavelength 1 m. Time is measured in optical periods.
  const phiA = period * (dot(kA, point) - time);
  const phiB = period * (dot(kB, point) - time) + radians(settings.phase);
  const ellipse = radians(settings.polarization);
  const a = Math.cos(phiA);
  const b = 0.85 * Math.cos(ellipse) * Math.cos(phiB);
  const quadrature = 0.85 * Math.sin(ellipse) * Math.sin(phiB);
  const electric = add(mul(pA, a), add(mul(pB, b), mul(qB, quadrature)));
  const magnetic = add(mul(magneticA, a), add(mul(magneticB, b), mul(magneticQuadratureB, quadrature)));
  return { electric, magnetic, flux: mul(cross(electric, magnetic), fluxScale) };
}

export function meanFluxAt(point: Vec3, settings: WaveSettings): Vec3 {
  // For two fields at one frequency, E(t) and B(t) each have cos and sin coefficients.
  // The mixed products average to zero and both squared terms average to one half.
  const cosineProduct = fieldAt(point, 0, settings).flux;
  const sineProduct = fieldAt(point, 0.25, settings).flux;
  return mul(add(cosineProduct, sineProduct), 0.5);
}

const detectorX = [-0.35, 0.35];
const detectorY = 0.15;
export const emChallengeSettings = { phase: 180, polarization: 30, slice: 0.30, time: 0.35 };

function sample(values: Values) {
  const point: Vec3 = [detectorX[values.port], detectorY, values.slice];
  const settings = { phase: values.phase, polarization: values.polarization };
  return { point, ...fieldAt(point, values.time, settings), mean: meanFluxAt(point, settings) };
}

export function detectorFluxComponents(values: Values): [number, number] {
  const { flux, mean } = sample(values);
  return [dot(flux, detectorNormal), dot(mean, detectorNormal)];
}

function line(points: Vec3[], paint: Mark["paint"], width = 1, opacity = 1): Mark {
  return { kind: "line", points, paint, width, opacity };
}

function vector(origin: Vec3, offset: Vec3, paint: Mark["paint"], label?: string, width = 2.4): Mark[] {
  if (norm(offset) < 1e-6) return [];
  const end = add(origin, offset);
  return [
    { kind: "line", points: [origin, end], paint, width, arrow: true },
    ...(label ? [{ kind: "text" as const, position: end, paint, label }] : []),
  ];
}

function boundary(): Mark[] {
  const length = 0.64;
  const corners: Vec3[] = Array.from({ length: 8 }, (_, bits) => [
    bits & 1 ? length : -length,
    bits & 2 ? length : -length,
    bits & 4 ? length : -length,
  ]);
  return corners.flatMap((corner, bits) => [1, 2, 4].flatMap(axis =>
    bits & axis ? [] : [line([corner, corners[bits | axis]], "muted", 0.75, 0.28)],
  ));
}

function emFrame(values: Values): SceneFrame {
  const { point, electric, magnetic, flux, mean } = sample(values);
  const z = values.slice;
  const outer = 0.62;
  const corners: Vec3[] = [[-outer, -outer, z], [outer, -outer, z], [outer, outer, z], [-outer, outer, z]];
  const marks: Mark[] = [
    ...boundary(),
    { kind: "face", points: corners, paint: "primary", opacity: 0.07 },
    line([...corners, corners[0]], "muted", 1.5, 0.55),
  ];
  for (const tick of [-0.3, 0, 0.3]) {
    marks.push(line([[-outer, tick, z], [outer, tick, z]], "muted", 0.7, 0.32));
    marks.push(line([[tick, -outer, z], [tick, outer, z]], "muted", 0.7, 0.32));
  }

  const crossSectionVector = (probe: Vec3) => {
    const instant = fieldAt(probe, values.time, { phase: values.phase, polarization: values.polarization });
    return values.overlay === 1 ? mul(instant.electric, 0.095) : mul(instant.flux, 0.041 / fluxScale);
  };
  for (const x of [-0.52, -0.17, 0.18, 0.51]) {
    for (const y of [-0.48, -0.15, 0.43]) {
      const probe: Vec3 = [x, y, z];
      marks.push(...vector(probe, crossSectionVector(probe), values.overlay === 1 ? "primary" : "success", undefined, 1.1));
    }
  }

  detectorX.forEach((x, index) => {
    const port: Vec3 = [x, detectorY, z];
    const labelAt = add(port, [0, -0.08, 0.05]);
    marks.push({ kind: "ball", center: port, radius: index === values.port ? 0.039 : 0.027, paint: "foreground" },
      { kind: "text", position: labelAt, paint: "foreground", label: index === 0 ? "A" : "B" });
  });

  const arm = mul(unit(cross(detectorNormal, [0, 0, 1])), 0.15);
  const rise = mul(unit(cross(detectorNormal, arm)), 0.14);
  const face: Vec3[] = [sub(sub(point, arm), rise), add(sub(point, rise), arm), add(add(point, arm), rise), add(sub(point, arm), rise)];
  marks.push({ kind: "face", points: face, paint: "warning", opacity: 0.22 },
    line([...face, face[0]], "warning", 1.3),
    ...vector(point, mul(detectorNormal, 0.42), "warning", String.raw`\hat n`));

  if (values.overlay === 1) {
    marks.push(...vector(point, mul(electric, 0.30), "primary", "E", 3.1),
      ...vector(point, mul(magnetic, 0.30), "secondary", "cB", 3.1));
  } else {
    marks.push(...vector(point, mul(flux, 0.32 / fluxScale), "success", "S", 3.1),
      ...vector(point, mul(mean, 0.32 / fluxScale), "error", String.raw`\bar S`, 3.1));
  }

  const axes: Vec3 = [-0.63, -0.62, -0.61];
  marks.push(...vector(axes, [0.25, 0, 0], "muted", "x", 1.4),
    ...vector(axes, [0, 0.26, 0], "muted", "y", 1.4),
    ...vector(axes, [0, 0, 0.31], "muted", "z", 1.4));

  const incident: Vec3 = [0.04, -0.30, -0.60];
  marks.push(...vector(incident, mul(kA, 0.37), "primary", "k_1", 1.7),
    ...vector(incident, mul(kB, 0.37), "secondary", "k_2", 1.7));

  return { marks, fit: [[-0.64, -0.64, -0.64], [0.64, 0.64, 0.64]], axes: ["x", "y", "z"], verticalAxis: "z" };
}

const components = (vector: Vec3, factor: number) => `(${vector.map(value => (value * factor).toFixed(2)).join(", ")})`;

export const emLab: AdvancedLab = {
  id: "em",
  title: "When does the detector see reverse power?",
  prompt: "Two coherent vacuum waves cross in a one-metre-wavelength setup. A detector has a fixed positive normal n pointing along (1, 2, −1). Set the slice to z = 0.30 m, the wave-2 phase to 180°, its ellipticity angle to 30°, and the trigger to 0.35 periods. Inspect both ports. Read the signed projections in the detector-normal view, or check them with the dot product of the XYZ readings and the normal.",
  model: "Both waves use wavelength 1 m and period 3.34 ns. Their propagation directions are (1, 2, 2)/3 and (−2, 2, 1)/3. Wave 1 has a 30 V/m peak. The two transverse components of wave 2 have peaks 25.5 cos β and 25.5 sin β V/m in quadrature. At β = 0° wave 2 is linear; at β = 45° it is circular. The field pair is coherent at one frequency. Cycle-mean flux includes its interference terms.",
  camera: { yaw: 0.74, pitch: -0.48, zoom: 1.17 },
  controls: [
    { id: "slice", label: "Slice z", min: -0.55, max: 0.55, step: 0.05, initial: 0, unit: "m" },
    { id: "port", label: "Detector port", choices: [{ value: 0, label: "A · x = −0.35 m" }, { value: 1, label: "B · x = +0.35 m" }], initial: 0 },
    { id: "time", label: "Trigger time", min: 0, max: 1, step: 0.05, initial: 0.10, unit: "T" },
    { id: "phase", label: "Wave-2 phase", min: 0, max: 360, step: 15, initial: 0, unit: "°" },
    { id: "polarization", label: "Wave-2 ellipticity angle", min: 0, max: 45, step: 5, initial: 0, unit: "°" },
    { id: "overlay", label: "Vectors on the slice", choices: [{ value: 0, label: "Snapshot and mean flux" }, { value: 1, label: "Electric and magnetic fields" }], initial: 0 },
  ],
  legend: [
    { label: "Instantaneous flux S", color: "var(--color-status-success)" },
    { label: "Cycle-mean flux", color: "var(--color-status-error)" },
    { label: "Detector normal n", color: "var(--color-status-warning)" },
    { label: "Electric field E", color: "var(--brand-primary)" },
    { label: "Magnetic direction cB", color: "var(--color-brand-secondary)" },
  ],
  frame: emFrame,
  readouts(values) {
    const { point, electric, magnetic, flux, mean } = sample(values);
    const angle = norm(flux) > 1e-7 && norm(mean) > 1e-7
      ? Math.acos(Math.max(-1, Math.min(1, dot(unit(flux), unit(mean))))) * 180 / Math.PI
      : null;
    return [
      { label: "Probe position (x, y, z)", value: `${components(point, 1)} m` },
      { label: "Electric field E", value: `${components(electric, electricScale)} V/m` },
      { label: "Magnetic field B", value: `${components(magnetic, electricScale * 1e9 / lightSpeed)} nT` },
      { label: "Snapshot flux S", value: `${components(flux, 1)} W/m²` },
      { label: "Cycle-mean flux", value: `${components(mean, 1)} W/m²` },
      { label: "Angle between fluxes", value: angle === null ? "Undefined at zero flux" : `${angle.toFixed(1)}°` },
    ];
  },
  challenge: {
    question: "Which port has positive cycle-mean flux along the detector normal and negative flux at the trigger?",
    choices: [
      { id: "only-a", label: "Port A only" }, { id: "only-b", label: "Port B only" },
      { id: "both", label: "Both ports" }, { id: "neither", label: "Neither port" },
    ],
    correct: "only-a",
    explanation: "At port A the normal components are −0.396 W/m² at the trigger and +0.474 W/m² over a full cycle. At port B the components are +2.228 W/m² and +1.437 W/m². The oblique normal samples x, y, and z together. Substituting one snapshot for the cycle-mean would reverse the conclusion at port A.",
  },
  source: { label: "OpenStax University Physics, §§16.2 and 16.3", url: "https://openstax.org/books/university-physics-volume-2/pages/16-3-energy-carried-by-electromagnetic-waves" },
};
