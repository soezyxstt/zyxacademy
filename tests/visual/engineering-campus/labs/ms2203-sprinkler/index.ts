import { add, mul, sub } from "../../../../../lib/assessment-ui-sdk/scene-3d-model";
import type { Scene3dSpec } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import type {
  CampusLab, CampusLinked2d, CampusReadout, CampusSceneData, CurvePrimitive, CylinderShape,
  LabControl, MaterialPreset, SolidPrimitive, SurfacePrimitive, Vec2, Vec3,
} from "../../contract";
import {
  ARM_RADIUS, GRAVITY, NOZZLE_AREA, NOZZLE_DIAMETER, PHYSICAL_X, PHYSICAL_Y, PHYSICAL_Z,
  ROTOR_HEIGHT, ROTOR_RADIUS, SCENE_UNITS_PER_METER, WATER_DENSITY, jetPosition, nozzlePose, solveSprinkler,
} from "./model";

const TAU = 2 * Math.PI;
const SPEED_SCALE = 0.014;
const OUTLET_BORE = NOZZLE_DIAMETER * SCENE_UNITS_PER_METER / 2;
const BEND_RADIUS = 0.145;
const NOZZLE_TAIL = 0.14;
const CONTROL_RADIUS = 1.66;
const CONTROL_BOTTOM = 0.57;
const CONTROL_TOP = 1.85;
const OMEGA_MAX = 260;
const BOUNDS: CampusSceneData["bounds"] = { min: [-3.15, 0, -3.15], max: [3.15, 2.45, 3.15] };
const COLORS = { arm: "#ba711b", relative: "#278c68", absolute: "#208dc3", torque: "#ca5546", rim: "#649caf" };
const DEFAULTS = { omega: 15, flowLps: 10, frameView: 0, showControlVolume: 1 };
const CONTROLS: LabControl[] = [
  { id: "omega", kind: "slider", label: "Kecepatan sudut ω", min: 0, max: OMEGA_MAX, step: 1, unit: "rad/s" },
  { id: "flowLps", kind: "slider", label: "Debit total Q", min: 4, max: 16, step: 0.5, unit: "L/s" },
  { id: "frameView", kind: "select", label: "Kerangka acuan", options: [
    { value: 0, label: "Laboratorium (absolut V)" },
    { value: 1, label: "Nosel (relatif W)" },
  ] },
  { id: "showControlVolume", kind: "toggle", label: "Volume atur" },
];

const INLET_ARROWS: Vec3[] = [[0, 0.48, 0], [0, 0.76, 0], [0, 1.04, 0]];
const FRAME_ORIGIN: Vec3 = [-1.67, 0.13, 1.12];
const FRAME_SIZE = 0.42;
const FRAME_AXES = [PHYSICAL_X, PHYSICAL_Y, PHYSICAL_Z];
const VELOCITIES = {
  arm: { symbol: "U", color: COLORS.arm, tone: "warning", lane: 0.26 },
  relative: { symbol: "W", color: COLORS.relative, tone: "success", lane: 0.48 },
  absolute: { symbol: "V", color: COLORS.absolute, tone: "primary", lane: -0.22 },
} as const;

type Flow = ReturnType<typeof solveSprinkler>;
type Nozzle = ReturnType<typeof rotorNozzle>;
type Velocity = keyof typeof VELOCITIES;

function cylinder(
  id: string,
  from: Vec3,
  to: Vec3,
  radiusTop: number,
  material: MaterialPreset,
  options: Partial<Omit<CylinderShape, "kind" | "from" | "to" | "radiusTop">>
    & { castShadow?: boolean; receiveShadow?: boolean } = {},
): SolidPrimitive {
  return { id, kind: "cylinder", from, to, radiusTop, material, ...options };
}

function onShaft(id: string, bottom: number, top: number, radius: number, material: MaterialPreset,
  options?: Parameters<typeof cylinder>[5]) {
  return cylinder(id, [0, bottom, 0], [0, top, 0], radius, material, options);
}

const STANDPIPE = [
  onShaft("base-flange", 0.02, 0.17, 0.62, "darkSteel", { radiusBottom: 0.67, receiveShadow: true }),
  onShaft("flange-shoulder", 0.17, 0.23, 0.49, "steel", { radiusBottom: 0.58, receiveShadow: true }),
  onShaft("supply-shoe", 0.21, 0.37, 0.27, "darkSteel", { radiusBottom: 0.33 }),
  onShaft("standpipe", 0.34, 1.32, 0.216, {
    color: "#d5edfc", transmission: 0.7, opacity: 0.37, roughness: 0.12,
  }, { innerRadius: 0.181, openEnded: true }),
  onShaft("water-column", 0.28, 1.44, 0.17, {
    color: "#168cdb", opacity: 0.62, roughness: 0.21, emissive: "#0b60a3", emissiveIntensity: 0.24,
  }),
  onShaft("compression-seat", 1.27, 1.37, 0.255, "steel", { radiusBottom: 0.22 }),
  onShaft("swivel-bearing", 1.37, 1.47, 0.314, "brass", { radiusBottom: 0.26, castShadow: true }),
  onShaft("rotating-collar", 1.47, 1.6, 0.357, "steel", { castShadow: true }),
  onShaft("rotor-cap", 1.6, 1.68, 0.27, "brass", { radiusBottom: 0.34, castShadow: true }),
  onShaft("shaft-end", 1.68, 1.83, 0.13, "darkSteel", { radiusBottom: 0.17 }),
  ...Array.from({ length: 6 }, (_, i) => {
    const [x, , z] = mul(nozzlePose(i * TAU / 6).radial, 0.526);
    return cylinder(`flange-bolt-${i}`, [x, 0.179, z], [x, 0.252, z], 0.052, "steel", { radialSegments: 6 });
  }),
];

const CONTROL_VOLUME = cylinder("control-volume", [0, CONTROL_BOTTOM, 0], [0, CONTROL_TOP, 0],
  CONTROL_RADIUS, { color: "#7ac8e8", opacity: 0.095, roughness: 0.22, transmission: 0.2 },
  { openEnded: true });
const CONTROL_RIMS: CurvePrimitive[] = [CONTROL_BOTTOM, CONTROL_TOP].map((height, i) => ({
  id: `volume-rim-${i}`, dashed: true, radius: 0.007,
  material: { color: COLORS.rim, unlit: true, opacity: 0.78 },
  points: Array.from({ length: 65 }, (_, sample) => {
    const angle = sample * TAU / 64;
    return [CONTROL_RADIUS * Math.cos(angle), height, CONTROL_RADIUS * Math.sin(angle)];
  }),
}));

function rotorAngle(omega: number, phaseRad: number) {
  return omega === 0 ? 0 : phaseRad % TAU;
}

function rotorNozzle(angle: number, number: number) {
  const { radial, tangent, outlet } = nozzlePose(angle);
  const backward = mul(tangent, -1);
  const bendCenter = sub(sub(outlet, mul(radial, BEND_RADIUS)), mul(backward, NOZZLE_TAIL));
  const root = add(mul(radial, 0.21), [0, ROTOR_HEIGHT, 0]);
  const armStart = sub(root, mul(backward, BEND_RADIUS + NOZZLE_TAIL));
  const bend = Array.from({ length: 17 }, (_, i) => {
    const theta = i * Math.PI / 32;
    const normal = sub(mul(radial, Math.sin(theta)), mul(backward, Math.cos(theta)));
    return { center: add(bendCenter, mul(normal, BEND_RADIUS)), normal, outer: 0.083, inner: 0.059 };
  });
  const stations = [
    ...bend,
    { center: sub(outlet, mul(backward, 0.085)), normal: radial, outer: 0.084, inner: 0.054 },
    { center: sub(outlet, mul(backward, 0.035)), normal: radial, outer: 0.054, inner: OUTLET_BORE },
    { center: outlet, normal: radial, outer: 0.054, inner: OUTLET_BORE },
  ];
  return { angle, number, radial, tangent, outlet, armStart, stations };
}

function elbowCutaway(nozzle: Nozzle): SurfacePrimitive {
  // Sweep the wall of a thick, open C section through the bend and converging throat.
  const angles = Array.from({ length: 17 }, (_, i) => (55 + 250 * i / 16) * Math.PI / 180);
  const wall = [
    ...angles.map((angle) => ({ angle, side: "outer" as const })),
    ...angles.toReversed().map((angle) => ({ angle, side: "inner" as const })),
    { angle: angles[0], side: "outer" as const },
  ];
  const positions = nozzle.stations.flatMap((station) => wall.flatMap(({ angle, side }) => {
    const radius = station[side];
    const offset = add(mul(station.normal, radius * Math.sin(angle)), mul(PHYSICAL_Z, radius * Math.cos(angle)));
    return add(station.center, offset);
  }));
  return {
    id: `elbow-${nozzle.number}`, material: "brass", doubleSided: true,
    uCount: wall.length, vCount: nozzle.stations.length, positions,
  };
}

function nozzleSolids({ number, radial, armStart, stations }: Nozzle) {
  const inlet = stations[0].center;
  return [
    cylinder(`arm-${number}`, armStart, inlet, 0.077, "aluminum", { castShadow: true }),
    cylinder(`arm-root-${number}`, armStart, add(armStart, mul(radial, 0.18)), 0.114, "brass", { radialSegments: 8 }),
    cylinder(`elbow-union-${number}`, sub(inlet, mul(radial, 0.116)), inlet, 0.102, "brass", { radialSegments: 8 }),
  ];
}

const formatters = [0, 1, 2, 3].map((places) => new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: places, maximumFractionDigits: places, useGrouping: false,
}));
const digits = (value: number, places: 0 | 1 | 2 | 3 = 3) => formatters[places].format(Number(value.toFixed(places)) || 0);

function readouts(flow: Flow): CampusReadout[] {
  return [
    { label: "Laju relatif", tex: "W", value: digits(flow.relativeSpeed), unit: "m/s" },
    { label: "Laju nosel", tex: "U", value: digits(flow.armSpeed), unit: "m/s" },
    { label: "Kecepatan tangensial absolut", tex: "V_\\theta", value: digits(flow.absoluteTangentialSpeed), unit: "m/s" },
    { label: "Torsi penahan", tex: "T_{\\mathrm{hold},z}", value: digits(flow.holdingTorque), unit: "N·m", emphasis: true },
    { label: "Daya poros penahan", tex: "P_{\\mathrm{hold}}", value: digits(flow.holdingPower / 1000), unit: "kW", emphasis: true },
    { label: "Kecepatan pembalikan torsi", tex: "\\omega_{\\mathrm{rev}}", value: digits(flow.reversalOmega, 2), unit: "rad/s" },
    { label: "Resultan gaya horizontal", tex: "F_{xy}", value: digits(flow.netHorizontalForce, 0), unit: "N" },
  ];
}

function velocitySeries(relativeFrame: boolean): Velocity[] {
  return relativeFrame ? ["relative", "arm", "absolute"] : ["absolute", "arm", "relative"];
}

function velocityValues(flow: Flow): Record<Velocity, number> {
  return { arm: flow.armSpeed, relative: -flow.relativeSpeed, absolute: flow.absoluteTangentialSpeed };
}

function diagramLine(from: Vec2, to: Vec2, stroke: string, width: number, extra = "") {
  return `<line x1="${from[0]}" y1="${from[1]}" x2="${to[0]}" y2="${to[1]}" stroke="${stroke}" stroke-width="${width}" ${extra}/>`;
}

function diagramArrow(from: Vec2, to: Vec2, color: string, width: number) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  if (length < 0.5) return `<circle cx="${from[0]}" cy="${from[1]}" r="2" fill="${color}"/>`;
  const x = (to[0] - from[0]) / length;
  const y = (to[1] - from[1]) / length;
  const head = Math.min(6, length / 2);
  const base: Vec2 = [to[0] - x * head, to[1] - y * head];
  return diagramLine(from, to, color, width) + `<path fill="${color}" d="M ${to[0]},${to[1]} L ${base[0] - y * head * 0.58},${base[1] + x * head * 0.58} ${base[0] + y * head * 0.58},${base[1] - x * head * 0.58} Z"/>`;
}

function linkedDiagram(flow: Flow, nozzles: Nozzle[], relativeFrame: boolean): CampusLinked2d {
  const top = ([x, , z]: Vec3): Vec2 => [190 + x * 36, 109 + z * 36];
  const values = velocityValues(flow);
  const topView = nozzles.map((nozzle) => {
    const { armStart, outlet, radial, tangent, stations, number } = nozzle;
    const bend = stations.map(({ center }) => top(center).join(",")).join(" ");
    const label = top(add(outlet, mul(radial, 0.82)));
    const anchor = top(outlet);
    const uTip = add(outlet, mul(tangent, flow.armSpeed * SPEED_SCALE));
    const vectors = velocitySeries(relativeFrame).map((key, index) => {
      // Three parallel lanes separate the collinear vectors. The W tail aligns with the U tip.
      const { symbol, color, lane } = VELOCITIES[key];
      const start = add(key === "relative" ? uTip : outlet, mul(radial, lane));
      const end = add(start, mul(tangent, values[key] * SPEED_SCALE));
      const offset = index === 0 ? 0.11 : 0.09;
      const [x, y] = top(add(mul(add(start, end), 0.5), mul(radial, Math.sign(lane) * offset)));
      const connector = key === "relative" ? diagramLine(top(add(uTip, mul(radial, VELOCITIES.arm.lane))), top(start), color, 0.8, 'opacity="0.55"') : "";
      return connector + diagramArrow(top(start), top(end), color, index === 0 ? 2.3 : 1.55)
        + `<text x="${x}" y="${y}" dy="0.32em" text-anchor="middle" fill="${color}" font-weight="650" paint-order="stroke" stroke="var(--surface, #fff)" stroke-width="2.5">${symbol}</text>`;
    }).join("");
    return diagramLine([190, 109], top(armStart), "#8193a1", 9, 'stroke-linecap="round"')
      + diagramLine(top(armStart), top(stations[0].center), "#8193a1", 7, 'stroke-linecap="round"')
      + `<polyline points="${bend}" fill="none" stroke="#aa7538" stroke-width="7" stroke-linecap="round"/>
         <circle cx="${anchor[0]}" cy="${anchor[1]}" r="3" fill="#258bb7"/>
         <text x="${label[0]}" y="${label[1]}" dy="0.33em" text-anchor="middle" font-weight="650">${number}</text>${vectors}`;
  }).join("");

  const left = 55, right = 353, topY = 242, bottom = 350, maxOmega = 360;
  const chartX = (omega: number) => left + (right - left) * omega / maxOmega;
  const chartY = (torque: number) => topY + (bottom - topY) * (150 - torque) / 650;
  const chartPoint = (omega: number): Vec2 => [chartX(omega), chartY(solveSprinkler(omega, flow.flowM3s).holdingTorque)];
  const [nowX, nowY] = chartPoint(flow.omega);
  const [revX, revY] = chartPoint(flow.reversalOmega);
  const grid = [100, 0, -200, -400].map((torque) => {
    const y = chartY(torque);
    return diagramLine([left, y], [right, y], "currentColor", torque === 0 ? 1.15 : 0.75, `opacity="${torque === 0 ? 0.39 : 0.16}"`)
      + `<text x="${left - 10}" y="${y}" dy="0.32em" text-anchor="end">${torque}</text>`;
  }).join("");
  const ticks = [0, 130, 260, 360].map((omega) => {
    const x = chartX(omega);
    return diagramLine([x, bottom], [x, bottom + 4], "currentColor", 0.9, 'opacity="0.48"')
      + `<text x="${x}" y="${bottom + 17}" text-anchor="middle">${omega}</text>`;
  }).join("");
  const ariaLabel = `Tampak atas bidang xy. Vektor ${relativeFrame ? "relatif W" : "absolut V"} disorot. Torsi ${digits(flow.holdingTorque)} newton meter pada ${digits(flow.omega, 0)} radian per detik. Torsi nol pada ${digits(flow.reversalOmega, 1)} radian per detik.`;
  return {
    title: "Kecepatan jet dan torsi penahan",
    ariaLabel,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 380 417" role="img" aria-label="${ariaLabel}" fill="currentColor" font-family="inherit" font-size="13">
      <text x="20" y="21" font-weight="650">Bidang xy</text>
      <text x="360" y="21" text-anchor="end" font-weight="650"><tspan fill="${COLORS.absolute}">V</tspan> = <tspan fill="${COLORS.arm}">U</tspan> + <tspan fill="${COLORS.relative}">W</tspan></text>
      <circle cx="190" cy="109" r="${ROTOR_RADIUS * 36}" fill="none" stroke="currentColor" stroke-opacity="0.17" stroke-dasharray="3 5"/>
      ${topView}
      <circle cx="190" cy="109" r="10" fill="#768998" stroke="#9aaab6" stroke-width="2"/>
      <circle cx="190" cy="109" r="2" fill="#eef6fb"/>
      ${diagramArrow([32, 172], [61, 172], "currentColor", 1)}
      ${diagramArrow([32, 172], [32, 143], "currentColor", 1)}
      <text x="67" y="176">x</text><text x="28" y="137">y</text>
      ${diagramLine([20, 205], [360, 205], "currentColor", 1, 'opacity="0.18"')}
      <text x="20" y="227" font-weight="650">Torsi penahan T<tspan baseline-shift="sub" font-size="10">z</tspan> (N·m)</text>
      ${grid}
      ${diagramLine([left, topY], [left, bottom], "currentColor", 1, 'opacity="0.42"')}
      ${diagramLine([left, bottom], [right, bottom], "currentColor", 1, 'opacity="0.42"')}
      ${ticks}
      ${diagramLine(chartPoint(0), chartPoint(OMEGA_MAX), COLORS.torque, 2.5)}
      ${diagramLine(chartPoint(OMEGA_MAX), chartPoint(maxOmega), COLORS.torque, 1.6, 'stroke-dasharray="4 3"')}
      ${diagramLine([revX, revY], [revX, bottom], COLORS.relative, 1, 'stroke-dasharray="3 3"')}
      ${diagramLine([nowX, nowY], [nowX, bottom], COLORS.absolute, 1, 'stroke-dasharray="3 3"')}
      <circle cx="${nowX}" cy="${nowY}" r="4.4" fill="${COLORS.absolute}"/>
      <circle cx="${revX}" cy="${revY}" r="5.8" fill="none" stroke="${COLORS.relative}" stroke-width="1.7"/>
      <text x="353" y="385" text-anchor="end">ω (rad/s)</text>
      <circle cx="57" cy="402" r="3.5" fill="${COLORS.absolute}"/>
      <text x="66" y="406">ω = ${digits(flow.omega, 0)}</text>
      <circle cx="211" cy="402" r="4" fill="none" stroke="${COLORS.relative}" stroke-width="1.5"/>
      <text x="220" y="406">ω<tspan baseline-shift="sub" font-size="9">rev</tspan> = ${digits(flow.reversalOmega, 1)} rad/s</text>
    </svg>`,
    caption: "Ketiga vektor segaris. Garis tipis menghubungkan ujung U ke pangkal W. Cincin pada grafik menandai torsi nol.",
  };
}

function sample(state: Record<string, number>, phaseRad: number): CampusSceneData {
  const { omega, flowLps, frameView, showControlVolume } = { ...DEFAULTS, ...state };
  const flow = solveSprinkler(omega, flowLps / 1000);
  const angle = rotorAngle(omega, phaseRad);
  const nozzles = [rotorNozzle(angle, 1), rotorNozzle(angle + Math.PI, 2)];
  const relativeFrame = frameView === 1;
  const solids = [...STANDPIPE, ...nozzles.flatMap(nozzleSolids)];
  const curves: CampusSceneData["curves"] = [];
  const particles: NonNullable<CampusSceneData["particles"]> = [];
  const labels: CampusSceneData["labels"] = [
    { id: "inlet", position: [0.32, 0.54, 0.12], text: "Aliran masuk", tone: "primary" },
  ];
  const vectorFields: CampusSceneData["vectorFields"] = [{
    id: "inlet-flow", defaultColor: "#36bcf0", shaftRadius: 0.016, headRadius: 0.042,
    vectors: INLET_ARROWS.map((origin) => ({ origin, dir: PHYSICAL_Z, length: 0.21 })),
  }];
  const dropTime = Math.sqrt(2 * (ROTOR_HEIGHT - 0.06) / (GRAVITY * SCENE_UNITS_PER_METER));
  const visibleTime = Math.min(dropTime, 2.58 / (Math.abs(flow.absoluteTangentialSpeed) * SCENE_UNITS_PER_METER));
  const coreTime = Math.min(visibleTime, 2.1 / omega);
  // Emit a whole number of parcels per turn so each parcel ages continuously through the loop.
  const cycleTime = TAU / (omega || DEFAULTS.omega);
  const emissionsPerTurn = Math.ceil(48 * cycleTime / visibleTime);
  const emissionInterval = cycleTime / emissionsPerTurn;
  const emissionPhase = ((phaseRad / TAU * emissionsPerTurn) % 1 + 1) % 1;
  const ages = Array.from({ length: Math.ceil(visibleTime / emissionInterval) },
    (_, i) => (i + emissionPhase) * emissionInterval).filter((age) => age < visibleTime);
  const values = velocityValues(flow);
  const series = velocitySeries(relativeFrame);
  for (const nozzle of nozzles) {
    const { number, outlet, tangent, radial, stations } = nozzle;
    curves.push({
      id: `water-in-elbow-${number}`, radius: OUTLET_BORE, material: "water",
      points: stations.map(({ center }) => center),
    }, {
      id: `jet-${number}`, kind: "tube3d", radius: 0.022, material: "water",
      points: Array.from({ length: 42 }, (_, i) => jetPosition(flow, nozzle.angle, coreTime * i / 41)),
    });
    particles.push({
      id: `droplets-${number}`, radius: 0.025, color: "#5cc9ee", opacity: 0.8,
      points: ages.map((age) => jetPosition(flow, nozzle.angle, age)),
    });
    labels.push({
      id: `nozzle-${number}`, text: `Nosel ${number}`, position: add(add(outlet, mul(radial, 0.14)), [0, -0.34, 0]),
    });
    for (const [index, key] of series.entries()) {
      const { symbol, color, tone } = VELOCITIES[key];
      const velocity = values[key];
      const length = Math.abs(velocity) * SPEED_SCALE;
      const origin = add(outlet, [0, 0.16 + 0.18 * index, 0]);
      const dir = mul(tangent, velocity < 0 ? -1 : 1);
      const labelBase = add(origin, mul(dir, length / 2));
      labels.push({
        id: `velocity-${key}-${number}`, text: length < 1e-8 ? `${symbol} = 0` : symbol,
        position: add(add(labelBase, mul(radial, 0.16 + 0.08 * index)), [0, 0.12 + 0.10 * index, 0]),
        tone,
      });
      vectorFields.push({
        id: `velocity-${key}-${number}`, defaultColor: color,
        shaftRadius: index === 0 ? 0.017 : 0.01,
        headRadius: index === 0 ? 0.039 : 0.025,
        vectors: [{ origin, dir, length }],
      });
    }
  }
  if (showControlVolume) {
    solids.push(CONTROL_VOLUME);
    curves.push(...CONTROL_RIMS);
    labels.push({ id: "control-volume", position: [-1.4, CONTROL_BOTTOM, -0.87], text: "Volume atur" });
  }
  const torqueSign = Math.abs(flow.holdingTorque) < 1e-9 ? 0 : Math.sign(flow.holdingTorque);
  if (torqueSign === 0) labels.push({ id: "zero-torque", position: [0, 2.15, 0], text: "Torsi penahan = 0" });

  return {
    bounds: BOUNDS, solids, curves, particles, surfaces: nozzles.map(elbowCutaway), vectorFields, labels,
    coordFrames: [{
      id: "physical-frame", origin: FRAME_ORIGIN, xAxis: PHYSICAL_X, yAxis: PHYSICAL_Y, zAxis: PHYSICAL_Z,
      size: FRAME_SIZE, labels: ["x", "y", "z"],
    }],
    angleArcs: torqueSign === 0 ? [] : [{
      id: "holding-torque", center: [0, 2.06, 0], normal: PHYSICAL_Z, startDir: [0, 0, 1],
      angleRad: torqueSign * Math.PI * 1.44, radius: 0.48, color: COLORS.torque, arrowEnd: true,
      label: torqueSign < 0 ? "Tz < 0" : "Tz > 0",
    }],
    readouts: readouts(flow),
    linked2d: linkedDiagram(flow, nozzles, relativeFrame),
  };
}

function buildBaselineSpec(state: Record<string, number>, phaseRad: number): Scene3dSpec {
  const { omega, flowLps, frameView } = { ...DEFAULTS, ...state };
  const angle = rotorAngle(omega, phaseRad);
  const nozzles = [rotorNozzle(angle, 1), rotorNozzle(angle + Math.PI, 2)];
  const relative = `(flowLps/(1000*2*${NOZZLE_AREA}))`;
  const arm = `(omega*${ARM_RADIUS})`;
  const absolute = `(${arm}-${relative})`;
  const torque = `(${WATER_DENSITY}*flowLps/1000*${ARM_RADIUS}*${absolute})`;
  const speedExpressions = { arm, relative: `-${relative}`, absolute };
  const axes = FRAME_AXES.map((direction, i) => ({
    from: FRAME_ORIGIN, to: add(FRAME_ORIGIN, mul(direction, FRAME_SIZE)), label: ["x", "y", "z"][i], color: "muted" as const,
  }));
  const velocityVectors = nozzles.flatMap(({ outlet, tangent }) => velocitySeries(frameView === 1).map((key, i) => {
    const from = add(outlet, [0, 0.16 + i * 0.18, 0]);
    const terminal = (axis: 0 | 2) => `${from[axis]}+(${tangent[axis] * SPEED_SCALE})*(${speedExpressions[key]})`;
    const to: [string, number, string] = [terminal(0), from[1], terminal(2)];
    return { from, to, label: `$${VELOCITIES[key].symbol}$`, color: VELOCITIES[key].tone };
  }));
  return {
    summary: "Bandingkan U, W dan V di dua nosel. Cari kecepatan sudut saat torsi penahan melintasi nol.",
    defaultView: "3d",
    view2d: { plane: "xz", title: "Bidang fisik xy", caption: "Sumbu fisik z mengarah ke atas sepanjang poros." },
    showAxes: false,
    parameters: CONTROLS.flatMap((control) => control.kind === "slider" ? [{
      id: control.id, label: control.label, min: control.min, max: control.max, step: control.step, unit: control.unit,
      defaultValue: control.id === "omega" ? omega : flowLps,
    }] : []),
    objects: [
      { type: "cylinder", axis: "y", center: [0, 0.1, 0], height: 0.2, radius: 0.66, color: "muted" },
      { type: "cylinder", axis: "y", center: [0, 0.83, 0], height: 1.26, radius: 0.216, color: "primary" },
      { type: "cylinder", axis: "y", center: [0, 1.54, 0], height: 0.31, radius: 0.35, color: "secondary" },
    ],
    segments: nozzles.flatMap(({ armStart, stations, outlet }) => [
      { from: [0, ROTOR_HEIGHT, 0] as Vec3, to: armStart, color: "muted" as const },
      { from: armStart, to: stations[0].center, color: "muted" as const },
      { from: stations[0].center, to: stations[8].center, color: "secondary" as const },
      { from: stations[8].center, to: outlet, color: "secondary" as const },
    ]),
    spheres: nozzles.map(({ number, outlet }) => ({ position: outlet, radius: 0.054, label: `Nosel ${number}`, color: "secondary" })),
    vectors: [
      ...axes, ...velocityVectors,
      { from: INLET_ARROWS[0], to: add(INLET_ARROWS[0], [0, 0.7, 0]), color: "primary" },
    ],
    readouts: [
      { label: "$W$", expression: relative, unit: "m/s", digits: 3 },
      { label: "$U$", expression: arm, unit: "m/s", digits: 3 },
      { label: "$V_\\theta$", expression: absolute, unit: "m/s", digits: 3 },
      { label: "Torsi penahan", expression: torque, unit: "N·m", digits: 3 },
      { label: "Daya poros penahan", expression: `omega*${torque}/1000`, unit: "kW", digits: 3 },
      { label: "Kecepatan pembalikan torsi", expression: `${relative}/${ARM_RADIUS}`, unit: "rad/s", digits: 2 },
      { label: "Resultan gaya horizontal", expression: "0", unit: "N", digits: 0 },
    ],
  };
}

export const ms2203SprinklerLab: CampusLab = {
  id: "ms2203-sprinkler",
  courseCode: "MS2203",
  courseName: "Mekanika Fluida",
  discipline: "Teknik Mesin",
  sourceRef: "ITB MS2203 UTS 2 2025/2026, soal 1, Bab 5 (Momen momentum)",
  title: "Sprinkler putar dua nosel",
  subtitle: "Momen momentum pada rotor",
  prompt: "Air mengalir dengan debit total 10 L/s dan terbagi rata ke dua nosel berdiameter 10 mm. Tiap nosel berjarak 0,30 m dari poros. Pada 15 rad/s, apakah kamu perlu rem atau motor untuk mempertahankan putaran? Coba naikkan kecepatan sudut sampai torsi penahan berganti tanda.",
  modelNotes: "Rujukan ITB UTS 2 MS2203 Sem 2 2025/2026 (21 Mei 2026, Soal 1, folder Drive 2026: 1epaSVBDeA2eW58is9Mj220PUAgPm8TOz) dan Bab 5 Munson. Air bermassa jenis 1000 kg/m³ masuk lewat sumbu dengan momen momentum nol. Untuk laju relatif jet ke belakang, pakai W = Q/(2A) dengan A = πD²/4. Kita pakai Vθ = ωr − W untuk menghitung torsi Tz = ρQrVθ dan daya ωTz. Sumbu fisik +z mengarah ke atas. Lintasan tetes memakai kerangka laboratorium. Putaran diperlambat agar arah jet mudah diamati.",
  camera: { position: [4.2, 4.05, 5.95], target: [0, 1.13, 0], fov: 38 },
  controls: CONTROLS,
  defaults: DEFAULTS,
  animation: { speedRadPerSec: 0.72, defaultPlaying: false, label: "Putar sprinkler" },
  legend: [
    { label: "Laju nosel U", color: COLORS.arm },
    { label: "Kecepatan relatif W", color: COLORS.relative },
    { label: "Kecepatan absolut V", color: COLORS.absolute },
    { label: "Torsi penahan", color: COLORS.torque },
  ],
  challenge: {
    question: "Pada debit 10 L/s dan kecepatan 15 rad/s, berapa torsi penahan dan daya porosnya?",
    choices: [
      { id: "brake", label: "Torsi −177,486 N·m. Rem menyerap 2,662 kW." },
      { id: "motor", label: "Torsi +177,486 N·m. Motor memasok 2,662 kW." },
      { id: "cancel", label: "Torsi dan daya nol karena gaya kedua jet saling meniadakan." },
      { id: "static", label: "Torsi −190,986 N·m. Rem menyerap 2,865 kW." },
    ],
    correctId: "brake",
    explanation: "Pada 15 rad/s, kita dapat laju nosel 4,500 m/s dan laju relatif jet 63,662 m/s. Jet keluar dengan Vθ = −59,162 m/s, sehingga torsi penahan melawan putaran. Rem menyerap daya sebesar 2,662 kW. Gaya horizontal kedua jet saling meniadakan, dan momen keduanya dijumlahkan.",
  },
  sample,
  buildBaselineSpec,
};
