import type { Mark, SceneFrame } from "../../../lib/assessment-ui-sdk/scene-3d-geometry";
import { add, mul, type Vec3 } from "../../../lib/assessment-ui-sdk/scene-3d-model";
import type { AdvancedLab, Values } from "./contract";
import {
  FLUID_DURATION, FLUID_SECTION_Z, FLUID_SEED, FLUID_STEP,
  fluidCrossing, fluidSample, fluidVelocity, traceFluid, type FluidSample, type FluidTrace,
} from "./fluids-model";

const phaseA = 0;
const phaseB = 1.5;
const alternateSeed: Vec3 = [0.2, 0.45, -0.6];
const width = 0.88;
const point = (x: number, y: number, z = FLUID_SECTION_Z): Vec3 => [x, y, z];
const circleSeeds = Array.from({ length: 10 }, (_, i) => {
  const angle = i * 2 * Math.PI / 10;
  return point(0.66 * Math.cos(angle), 0.66 * Math.sin(angle), FLUID_SEED[2]);
});

function withCrossing(trace: FluidTrace) {
  return { trace, crossing: fluidCrossing(trace) };
}
function phaseTraces(phase: number) {
  return {
    particles: [FLUID_SEED, alternateSeed].map(seed => ({
      moving: withCrossing(traceFluid(seed, phase)),
      frozen: withCrossing(traceFluid(seed, phase, FLUID_DURATION, FLUID_STEP, true)),
    })),
    cohort: circleSeeds.map(seed => withCrossing(traceFluid(seed, phase))),
  };
}
const simulations = { [phaseA]: phaseTraces(phaseA), [phaseB]: phaseTraces(phaseB) };

function traceThrough(data: ReturnType<typeof withCrossing>, elapsed: number) {
  const at = data.crossing && data.crossing.elapsed <= elapsed ? data.crossing : fluidSample(data.trace, elapsed);
  return [...data.trace.samples.filter((sample, i) => i % 2 === 0 && sample.elapsed < at.elapsed)
    .map(sample => sample.position), at.position];
}

function pathsFor({ phase, elapsed, comparison, seed }: Values) {
  const releasePhase = phase === phaseB ? phaseB : phaseA;
  const seconds = Number.isFinite(elapsed) ? Math.min(FLUID_DURATION, Math.max(0, elapsed)) : 0;
  const selected = seed === 1 ? 1 : 0;
  const { cohort, particles } = simulations[releasePhase];
  return {
    cohort, ...particles[selected], label: selected ? "Q" : "P", releasePhase, seconds, showFrozen: comparison !== 0,
  };
}

const gridSteps = [-width, -0.44, 0, 0.44, width];
const grid: Mark[] = gridSteps.flatMap(offset => [
  { kind: "line", points: [point(-width, offset), point(width, offset)], paint: "muted", width: offset === 0 ? 1.45 : 0.65, opacity: 0.54 },
  { kind: "line", points: [point(offset, -width), point(offset, width)], paint: "muted", width: offset === 0 ? 1.45 : 0.65, opacity: 0.54 },
]);
const collector: Vec3[] = [point(-width, -width), point(0, -width), point(0, 0), point(-width, 0)];
const outlet: Mark[] = [
  ...grid,
  { kind: "face", points: collector, paint: "success", opacity: 0.16 },
  { kind: "line", points: [...collector, collector[0]], paint: "success", width: 2.2 },
  { kind: "text", position: point(-0.48, -0.48, 0.87), label: "Kolektor", paint: "success" },
  { kind: "text", position: point(width + 0.04, 0, 0.86), label: "+x", paint: "foreground" },
  { kind: "text", position: point(0, width + 0.04, 0.86), label: "+y", paint: "foreground" },
  { kind: "text", position: point(width, width, 0.93), label: "z = 0,80 m", paint: "foreground" },
  { kind: "line", points: [point(-width, -width, -0.76), point(-width, -width, 0.92)], paint: "muted", width: 0.95 },
];
const velocitySeeds = [-0.55, 0.52].flatMap(x =>
  [-0.55, 0.52].flatMap(y => [-0.42, 0.1, 0.6].map(z => point(x, y, z))));
const fit = [point(-1.05, -1.05, -0.82), point(1.05, 1.05, 1.15)];

function pathline(points: Vec3[], selected: boolean): Mark[] {
  const tip = points.at(-1)!;
  const line: Mark = {
    kind: "line", points, paint: selected ? "primary" : "muted", width: selected ? 4 : 1.25, opacity: selected ? 1 : 0.36,
  };
  const ball: Mark = {
    kind: "ball", center: tip, radius: selected ? 0.052 : 0.024, paint: selected ? "primary" : "muted",
  };
  return points.length > 1 ? [line, ball] : [ball];
}

function renderFrame(values: Values): SceneFrame {
  const { cohort, moving, frozen, label, releasePhase, seconds, showFrozen } = pathsFor(values);
  const marks: Mark[] = [...outlet];
  for (const origin of velocitySeeds) {
    const end = add(origin, mul(fluidVelocity(releasePhase + seconds, origin), 0.25));
    marks.push({ kind: "line", points: [origin, end], paint: "muted", arrow: true, width: 1.05, opacity: 0.46 });
  }
  for (const trajectory of cohort) marks.push(...pathline(traceThrough(trajectory, seconds), false));
  const actual = traceThrough(moving, seconds);
  marks.push(...pathline(actual, true));
  marks.push({ kind: "text", position: actual.at(-1)!, label, paint: "primary" });
  if (showFrozen) {
    const comparison = traceThrough(frozen, FLUID_DURATION);
    for (let i = 0; i < comparison.length - 1; i += 3) {
      marks.push({ kind: "line", points: comparison.slice(i, i + 3), paint: "secondary", width: 2.5 });
    }
    const tip = comparison.at(-1)!;
    marks.push({ kind: "ball", center: tip, radius: 0.038, paint: "secondary" },
      { kind: "text", position: tip, label: "Medan beku", paint: "secondary" });
  }
  return { marks, fit, axes: ["x", "y", "z"], verticalAxis: "z" };
}

const decimal = new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const coordinates = (sample: FluidSample) =>
  `(${decimal.format(sample.position[0])}, ${decimal.format(sample.position[1])}) m`;

export const fluidsLab: AdvancedLab = {
  id: "fluids",
  locale: "id",
  title: "Ke mana partikel keluar?",
  prompt: "Pada model tak termampatkan, laju ke atas berubah menurut posisi saat sumbu regangan berputar. Kamu melepas partikel dari P pada kedua fase. Coba geser waktu dan putar gambar untuk menemukan titik tembus biru. Kolektor hijau ada di x < 0 dan y < 0 pada z = 0,80 m. Kamu bisa membandingkannya dengan garis jingga, hasil medan yang dibekukan saat pelepasan. Jejak biru berhenti saat menembus.",
  camera: { yaw: 0.72, pitch: -0.59, zoom: 1.04 },
  model: "Medan kecepatan mengikuti sumbu yang berputar terhadap z sebesar 0,90 rad/s. Dalam koordinat yang ikut berputar, laju relatifnya (0,28 z′, 0, 0,40 + 0,28 x′) m/s. Partikel mengikuti medan yang diberikan ini. Model mengabaikan dinding, difusi, dan dinamika tekanan.",
  legend: [
    { label: "Lintasan partikel", color: "var(--brand-primary)" },
    { label: "Garis medan beku", color: "var(--color-brand-secondary)" },
    { label: "Kolektor", color: "var(--color-status-success)" },
  ],
  source: {
    label: "MIT Unified Engineering, Fluid Kinematics",
    url: "https://web.mit.edu/16.unified/www/FALL/fluids/Lectures/f08.pdf",
  },
  controls: [
    { id: "seed", label: "Titik pelepasan", choices: [{ value: 0, label: "P" }, { value: 1, label: "Q" }], initial: 0 },
    { id: "phase", label: "Fase pelepasan", choices: [{ value: phaseA, label: "0 s" }, { value: phaseB, label: "1,5 s" }], initial: phaseA },
    { id: "elapsed", label: "Waktu sejak pelepasan", min: 0, max: FLUID_DURATION, step: 0.1, initial: 0, unit: "s" },
    { id: "comparison", label: "Garis medan beku", choices: [{ value: 0, label: "Sembunyikan" }, { value: 1, label: "Tampilkan" }], initial: 1 },
  ],
  frame: renderFrame,
  readouts(values) {
    const { moving, frozen, seconds, showFrozen } = pathsFor(values);
    const crossed = moving.crossing && moving.crossing.elapsed <= seconds ? moving.crossing : null;
    const position = crossed ?? fluidSample(moving.trace, seconds);
    return [
      { label: "Posisi partikel (x, y)", value: coordinates(position) },
      { label: "Ketinggian z", value: `${decimal.format(position.position[2])} m` },
      { label: "Tembus pertama setelah pelepasan",
        value: crossed ? `${decimal.format(crossed.elapsed)} s pada ${coordinates(crossed)}` : "Belum mencapai bidang" },
      ...(showFrozen && frozen.crossing ? [{ label: "Titik tembus garis medan beku", value: coordinates(frozen.crossing) }] : []),
    ];
  },
  challenge: {
    question: "Fase mana yang kamu pilih agar partikel dari P mencapai kolektor dalam 5 s? Kapan partikel pertama kali menembus bidang?",
    choices: [
      { id: "phase-a-pathline", label: "Fase 0 s, sekitar 2,74 s setelah pelepasan." },
      { id: "phase-b-frozen", label: "Fase 1,5 s, sekitar 2,89 s setelah pelepasan." },
      { id: "phase-b-pathline", label: "Fase 1,5 s, sekitar 4,56 s setelah pelepasan." },
    ],
    correct: "phase-b-pathline",
    explanation: "Fase 0 s menembus di (−0,19, +0,60) m setelah 2,74 s. Fase 1,5 s menembus di (−0,47, −0,25) m setelah 4,56 s dan masuk kolektor. Garis jingga untuk fase 1,5 s memotong bidang di y = +0,72 m. Saat kamu menggambar garis jingga, medan ditahan pada fase pelepasan. Pada lintasan partikel, medan ikut berubah seiring waktu.",
  },
};
