import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { scene3dSpecSchema, parseSafeLearningUiSpec, type Scene3dSpec } from "@/lib/assessment-ui-sdk/validated-spec";
import { buildSceneFrame, effectiveScenePlane, revolutionPoint } from "@/lib/assessment-ui-sdk/scene-3d-geometry";
import { buildCollisionTimeline, sampleCollision } from "@/lib/assessment-ui-sdk/scene-3d-collision";
import { defaultSceneParameters, kineticEnergy, resolveScene, revolutionSlices, sceneNumber } from "@/lib/assessment-ui-sdk/scene-3d-model";
import { DEFAULT_SCENE_CAMERA, projectScene, SCENE_HEIGHT, SCENE_WIDTH } from "@/lib/assessment-ui-sdk/scene-3d-projection";
import { renderLearningUiScene3d, renderLearningUiStatic } from "@/lib/materials/learning-ui-static";
import { buildDiktatVisualSnapshot } from "@/lib/materials/diktat-visual-snapshot";
import { parseLegacyScene3d } from "@/components/course/assessment-ui-sdk/legacy-scene-3d";
import { compileProductDiktatHtml } from "@/lib/bundle/product-diktat-pdf";
import { visualSpecSchema } from "@/lib/materials/visual-contract";

const slider = (id: string, defaultValue: number, min = 1, max = 5) => ({ id, label: id, defaultValue, min, max, step: 1 });
const shell = {
  summary: "Benda putar dengan kulit tabung.",
  parameters: [slider("height", 2), slider("limit", 3), slider("count", 4, 3, 12)],
  revolution: { axis: "y", method: "shell", fn: "height + x", innerFn: "1", from: 1, to: "limit", slices: "count", sampleRule: "left" },
  view2d: { title: "Daerah pembentuk", caption: "Lebar dan tinggi kulit tabung.", plane: "profile", showSliceControl: true },
  readouts: [{ label: "Volume dibulatkan", expression: "volume", format: "integer", unit: "m³" }],
};

const chemistry = {
  summary: "Molekul dan lintasan atom.",
  parameters: [slider("spacing", 2)],
  animation: { min: 0, max: 2, durationSec: 4, loop: true },
  spheres: [
    { id: "A", position: ["-spacing", "sin(t)", 0], radius: 0.45, label: "Atom A", trail: true, color: "secondary", opacity: 0.8, velocity: [0, "cos(t)", 0] },
    { id: "B", position: ["spacing", 0, 1], radius: "spacing/4", label: "Atom B" },
  ],
  bonds: [{ from: "A", to: "B", style: "double", label: "Ikatan rangkap" }],
  surface: { fn: "spacing*x + y + t", xRange: [-1, 1], yRange: [-1, 1], steps: 4 },
  view2d: { plane: "xz", annotations: [{ position: [0, 0, 0], label: "Anotasi 2D" }] },
};
const heat = {
  summary: "Kalor dalam batang.",
  parameters: [slider("k", 4)],
  thermalFields: [{ shape: "rod", axis: "x", hot: 373, cold: 273, thickness: 2, conductivity: "k", area: 0.5 }],
  animation: { min: 0, max: 4, durationSec: 4, loop: true },
  readouts: [{ label: "Laju setengah luas", expression: "heatRate / 2", unit: "W" }],
};

const collision = {
  summary: "Momentum dalam tumbukan.",
  animation: { min: 0, max: 4, durationSec: 6 },
  parameters: [slider("elasticity", 1, 0, 1), slider("massA", 2), slider("impact", 0, -1, 1)],
  collision: { restitution: "elasticity", bodies: [
    { position: [-2, "impact", 0], velocity: [1, 0, 0], mass: "massA", radius: 0.5, label: "Bola A" },
    { position: [2, 0, 0], velocity: [-1, 0, 0], mass: 2, radius: 0.5, label: "Bola B" },
  ] },
  readouts: [{ label: "Momentum arah x", expression: "px", unit: "kg m/s" }],
};

const sceneUi = (spec: unknown) => ({ version: 1, blocks: [{ id: "scene", type: "scene_3d", spec }] });
const initial = (input: unknown) => {
  const spec = scene3dSpecSchema.parse(input);
  const parameters = defaultSceneParameters(spec), time = spec.animation?.min ?? 0;
  const model = resolveScene(spec, parameters, time);
  return { spec, parameters, time, model };
};

describe("shared 3D scene contract", () => {
  test("retains legacy scenes and adds automatic flat views without mutating stored data", () => {
    const legacyScenes: Scene3dSpec[] = [
      { summary: "Vektor", points: [{ position: [0, 0, 0] }], vectors: [{ from: [0, 0, 0], to: [1, 1, 1] }] },
      { summary: "Benda", objects: [{ type: "box", center: [0, 0, 0], size: [2, 2, 2] }, { type: "cylinder", center: [1, 1, 1], radius: 1, height: 2 }] },
      { summary: "Kurva lama memakai t", revolution: { axis: "x", method: "washer", range: [1, 2], fn: "t + 1", innerFn: "t" } },
    ];
    for (const legacy of legacyScenes) {
      const { spec, parameters, model, time } = initial(legacy);
      expect(spec).toEqual(legacy);
      expect(parseSafeLearningUiSpec(sceneUi(legacy))?.blocks[0]).toMatchObject({ spec: legacy });
      const plane = effectiveScenePlane(model);
      expect(plane).toBe(model.revolutions.length ? "profile" : "xy");
      expect(buildSceneFrame(spec, model, parameters, time, { view: "2d", plane }).marks.length).toBeGreaterThan(0);
    }
    expect(parseLegacyScene3d({ type: "solid_of_revolution", formula: "y = sqrt(x)", domain: [0, 4] })?.objects?.[0]).toMatchObject({ fn: "sqrt(x)" });
    expect(parseLegacyScene3d({ vectors: [{ origin: [0, 0, 0], direction: { x: 0, y: 0, z: 2 } }] })?.vectors?.[0].to).toEqual([0, 0, 2]);
  });

  test("repairs legacy aliases while preserving the independent vector and segment limits", () => {
    const parsed = parseLegacyScene3d({
      description: "Vektor dan garis",
      vectors: Array.from({ length: 24 }, (_, i) => ({ origin: [i, 0, 0], direction: [i, 1, 0] })),
      segments: Array.from({ length: 25 }, (_, i) => ({ start: [i, 0, 0], end: [i, 0, 1], arrow: i === 0 })),
    });
    expect(parsed?.vectors).toHaveLength(24);
    expect(parsed?.segments).toHaveLength(25);
    const { model } = initial(parsed);
    expect(model.lines.slice(0, 24).every(line => line.arrow)).toBe(true);
    expect(model.lines.slice(24).filter(line => line.arrow)).toHaveLength(1);
  });

  test("passes all new models through shared tools and advertises them in JSON Schema", () => {
    for (const spec of [shell, chemistry, heat, collision]) {
      expect(parseSafeLearningUiSpec(sceneUi(spec))?.blocks[0]).toMatchObject({ spec });
    }
    const schema = JSON.stringify(z.toJSONSchema(scene3dSpecSchema, { io: "input" }));
    for (const key of ["defaultView", "view2d", "parameters", "animation", "readouts", "thermalFields", "collision", "spheres", "bonds"]) {
      expect(schema).toContain(`"${key}"`);
    }
  });

  test("rejects unsafe expressions, invalid defaults, missing references and invalid physics", () => {
    const inputs = [
      { ...shell, parameters: [slider("t", 2)] },
      { ...shell, parameters: [...shell.parameters, slider("height", 2)] },
      { ...shell, parameters: [slider("height", 9), ...shell.parameters.slice(1)] },
      { ...shell, revolution: { ...shell.revolution, fn: "missing + x" } },
      { ...shell, revolution: { ...shell.revolution, fn: "height = 2" } },
      { ...shell, revolution: { ...shell.revolution, fn: "window.alert(x)" } },
      { ...shell, revolution: { ...shell.revolution, range: [1, 4] } },
      { ...shell, revolution: { ...shell.revolution, slices: "100" } },
      { ...chemistry, bonds: [{ from: "A", to: "missing" }] },
      { ...chemistry, animation: { min: 1, max: 1, durationSec: 2 } },
      { ...chemistry, spheres: [{ position: [0, 0, 0], radius: "-spacing" }] },
      { ...heat, thermalFields: [{ ...heat.thermalFields[0], hot: -1 }] },
      { ...heat, thermalFields: [{ ...heat.thermalFields[0], conductivity: undefined }] },
      { ...collision, collision: { ...collision.collision, restitution: "1.01" } },
      { ...collision, collision: { ...collision.collision, restitution: "t" } },
      { ...collision, collision: { ...collision.collision, bodies: [collision.collision.bodies[0], collision.collision.bodies[0]] } },
    ];
    for (const input of inputs) expect(scene3dSpecSchema.safeParse(input).success).toBe(false);
    expect(() => sceneNumber("x.constructor", { x: 1 })).toThrow();
    expect(() => sceneNumber("sqrt(-1)", {})).toThrow();
    expect(() => sceneNumber("1/a", { a: 0 })).toThrow();
  });

  test("validates every thermal expression, including coefficients unused by the current mode", () => {
    const field = { ...heat.thermalFields[0], coefficient: "k + 1", emissivity: "k / 8" };
    const withField = (overrides: Partial<NonNullable<Scene3dSpec["thermalFields"]>[number]>) => ({
      ...heat, thermalFields: [{ ...field, ...overrides }],
    });
    expect(initial(withField({})).model.thermalFields[0].rate).toBe(100);
    for (const key of ["conductivity", "coefficient", "emissivity", "area", "hot", "cold", "thickness"] as const) {
      expect(scene3dSpecSchema.safeParse(withField({ [key]: "missing" })).success).toBe(false);
    }
    expect(scene3dSpecSchema.safeParse(withField({ emissivity: "k" })).success).toBe(false);
    expect(scene3dSpecSchema.safeParse(withField({ coefficient: "-k" })).success).toBe(false);
    expect(scene3dSpecSchema.safeParse(withField({ mode: "radiation", conductivity: "-k" })).success).toBe(false);
    expect(parseSafeLearningUiSpec(sceneUi(withField({ emissivity: "missing" })))).toBeNull();
  });

  test("keeps invalid live combinations out of SVG and retains independent primitives", () => {
    const { spec, parameters, time } = initial({
      summary: "Parameter yang dapat membatalkan satu bola.",
      parameters: [slider("a", 2, 1, 4)],
      points: [{ position: [2, 0, 0] }],
      spheres: [{ position: [1, 0, 0], radius: "1/(a-1)" }],
    });
    const changed = { ...parameters, a: 1 };
    const model = resolveScene(spec, changed, time);
    expect(model.errors[0].path).toEqual(["spheres", 0]);
    expect(model.spheres).toHaveLength(0);
    expect(buildSceneFrame(spec, model, changed, time, { view: "2d" }).marks).toHaveLength(1);
  });

  test("keeps the profile usable when a slider change hits a singular slice boundary", () => {
    const { spec, parameters, time } = initial({
      summary: "Profil dengan batas potongan yang dapat menjadi singular.",
      parameters: [slider("a", 4, 1, 4)],
      revolution: { axis: "x", method: "disk", fn: "1/(3*x-a)", range: [0, 1], slices: 3 },
      points: [{ position: [0, 2, 0] }],
    });
    const profileAt = (a: number) => {
      const values = { ...parameters, a };
      const model = resolveScene(spec, values, time);
      expect(model.errors).toEqual([]);
      return buildSceneFrame(spec, model, values, time, { view: "2d", plane: "profile" });
    };
    const valid = profileAt(4);
    expect(valid.invalidProfile).toBe(false);
    expect(valid.marks.some(mark => mark.kind === "face")).toBe(true);
    const singular = profileAt(1);
    expect(singular.invalidPartition).toBe(false);
    expect(singular.invalidProfile).toBe(true);
    expect(singular.marks.map(mark => mark.kind)).toEqual(["ball"]);
    expect(profileAt(4)).toEqual(valid);
  });
});

describe("shared geometry and simulations", () => {
  test("shell geometry uses the same radial domain and axial heights in smooth, sliced and profile modes", () => {
    const { spec, parameters, model, time } = initial(shell);
    const rev = model.revolutions[0];
    expect(revolutionPoint(rev, 2, 4)).toEqual([2, 4, 0]);
    expect(revolutionPoint(rev, 2, 4, Math.PI / 2)[2]).toBeCloseTo(2, 12);
    const partition = revolutionSlices(rev);
    expect(partition[0]).toMatchObject({ from: 1, to: 1.5, sample: 1, inner: 1, outer: 3 });
    expect(partition[0].volume).toBeCloseTo(2 * Math.PI, 12);
    const smooth = buildSceneFrame(spec, model, parameters, time, { view: "3d", display: "smooth" });
    const sliced = buildSceneFrame(spec, model, parameters, time, { view: "3d", display: "sliced" });
    const profile = buildSceneFrame(spec, model, parameters, time, { view: "2d", selectedSlice: 2 });
    expect(smooth.marks.some(mark => mark.kind === "face" && mark.points.some(([x, y]) => x === 3 && y === 5))).toBe(true);
    expect(sliced.marks.some(mark => mark.kind === "face" && mark.points.some(([x, y]) => x > 1 && x < 1.5 && y === 3))).toBe(true);
    expect(profile.marks.some(mark => mark.kind === "line" && mark.dashed && mark.points[0][0] === 1.5 && mark.points[1][1] === 3.5)).toBe(true);
    expect([smooth.readouts, sliced.readouts, profile.readouts]).toEqual([profile.readouts, profile.readouts, profile.readouts]);
    const changed = { ...parameters, height: 3, limit: 4, count: 6 };
    const next = resolveScene(spec, changed, time).revolutions[0];
    expect(next.range).toEqual([1, 4]);
    expect(next.evaluate(2)).toEqual([1, 5]);
    expect(next.slices).toBe(6);
  });

  test("signed shell profiles keep both sides, with no double-counting in total volume", () => {
    const { spec, parameters, model, time } = initial({ summary: "Dua sisi", revolution: { axis: "x", method: "shell", fn: "2", range: [-1, 1], slices: 4 } });
    const profile = buildSceneFrame(spec, model, parameters, time, { view: "2d" });
    expect(profile.readouts[0].value).toBeCloseTo(2 * Math.PI, 12);
    expect(profile.marks.some(mark => mark.kind === "line" && mark.points.some(point => point[1] === -1))).toBe(true);
  });

  test("signed shell endpoints span the axis in every view, and axial volume includes negative heights", () => {
    for (const [fn, innerFn, lower, upper] of [["2", "-1", -1, 2], ["-4", "-1", -4, -1], ["-2", undefined, -2, 0]] as const) {
      const { spec, parameters, model, time } = initial({
        summary: "Kulit tabung dengan dua batas aksial.",
        revolution: { axis: "y", method: "shell", innerFn, fn, range: [-1, 1], slices: 4 },
      });
      expect(revolutionSlices(model.revolutions[0])[0]).toMatchObject({ inner: lower, outer: upper });
      for (const options of [{ view: "2d" }, { view: "3d", display: "smooth" }, { view: "3d", display: "sliced" }] as const) {
        const frame = buildSceneFrame(spec, model, parameters, time, options);
        const vertices = frame.marks.flatMap(mark => mark.kind === "face" ? mark.points : []);
        expect(Math.min(...vertices.map(point => point[1]))).toBe(lower);
        expect(Math.max(...vertices.map(point => point[1]))).toBe(upper);
        expect(frame.readouts[0].value).toBeCloseTo((upper - lower) * Math.PI, 12);
      }
    }
  });

  test("an isolated shell slice crossing the axis has two solid caps", () => {
    const { spec, parameters, model, time } = initial({
      summary: "Kulit tabung yang melintasi sumbu putar.",
      revolution: { axis: "y", method: "shell", innerFn: "-1", fn: "2", range: [-3, 3], slices: 3 },
    });
    const frame = buildSceneFrame(spec, model, parameters, time, {
      view: "3d", display: "sliced", selectedSlice: 2, isolated: true,
    });
    const faces = frame.marks.filter(mark => mark.kind === "face");
    for (const height of [-1, 2]) {
      const caps = faces.filter(face => face.points.every(([, y]) => y === height));
      const radii = caps.flatMap(face => face.points.map(([x, , z]) => Math.hypot(x, z)));
      expect(Math.min(...radii)).toBeCloseTo(0, 12);
      expect(Math.max(...radii)).toBeGreaterThan(0.5);
      const area = caps.reduce((sum, { points }) => {
        const twiceArea = points.reduce((area, [x, , z], i) => {
          const [nextX, , nextZ] = points[(i + 1) % points.length];
          return area + x * nextZ - z * nextX;
        }, 0);
        return sum + Math.abs(twiceArea) / 2;
      }, 0);
      expect(area).toBeGreaterThan(0);
    }
  });

  test("time animates thermal arrows and position without changing steady-state heat rate", () => {
    const { spec, parameters, model } = initial(heat);
    expect(model.thermalFields[0]).toMatchObject({ flux: 200, rate: 100 });
    const first = buildSceneFrame(spec, model, parameters, 0, { view: "3d" });
    const second = buildSceneFrame(spec, model, parameters, 2, { view: "3d" });
    expect(first.marks).not.toEqual(second.marks);
    expect(first.readouts).toEqual(second.readouts);
    const profile = buildSceneFrame(spec, model, parameters, 2, { view: "2d" });
    expect(profile.axes).toEqual(["Posisi", "Suhu (K)", "z"]);
    expect(profile.readouts.find(item => item.label === "Laju setengah luas")?.value).toBe(50);
    const labels = projectScene(profile, "2d", "profile", true).labels;
    const cold = labels.find(label => label.label === "273 K")!;
    const thickness = labels.find(label => label.label === "2 m")!;
    const position = labels.find(label => label.label === "Posisi")!;
    expect(cold.y + 24).toBeLessThan(position.y);
    expect(position.y + 16).toBeLessThan(thickness.y);
    const convection = initial({ summary: "Konveksi", thermalFields: [{ mode: "convection", hot: 40, cold: 20, temperatureUnit: "°C", coefficient: 5, area: 2, thickness: 1 }] });
    expect(convection.model.thermalFields[0].rate).toBe(200);
    const radiation = initial({ summary: "Radiasi", thermalFields: [{ mode: "radiation", hot: 100, cold: 25, temperatureUnit: "°C", emissivity: 0.5, thickness: 1 }] });
    expect(radiation.model.thermalFields[0].rate).toBeCloseTo(0.5 * 5.670374419e-8 * (373.15 ** 4 - 298.15 ** 4), 10);
  });

  test("computes elastic, inelastic and angled contact with conserved vector momentum", () => {
    const { model } = initial(collision);
    const bodies = model.collision!.bodies;
    const elastic = buildCollisionTimeline(bodies, 1, 4);
    expect(elastic.events[1].time).toBeCloseTo(1.5, 12);
    expect(sampleCollision(elastic, 2).bodies.map(body => body.velocity[0])).toEqual([-1, 1]);
    expect(sampleCollision(elastic, 3).trails[0]).toHaveLength(3);
    const inelastic = sampleCollision(buildCollisionTimeline(bodies, 0, 4), 3).bodies;
    expect(kineticEnergy(inelastic)).toBe(0);
    const angled = buildCollisionTimeline([{ ...bodies[0], position: [-2, 0.5, 0] }, bodies[1]], 0.7, 4);
    const after = sampleCollision(angled, 3).bodies;
    expect(after[0].velocity[1]).not.toBe(0);
    expect(after[0].velocity[1] * after[0].mass + after[1].velocity[1] * after[1].mass).toBeCloseTo(0, 12);
    expect(kineticEnergy(after)).toBeLessThan(kineticEnergy(bodies));
    expect(sampleCollision(elastic, 0).bodies).toEqual(bodies);
  });

  test("handles a sequence of three body contacts without time-stepping or tunneling", () => {
    const { model } = initial(collision);
    const [a, b] = model.collision!.bodies;
    const start: typeof a[] = [
      { ...a, velocity: [100, 0, 0] },
      { ...b, position: [0, 0, 0], velocity: [0, 0, 0] },
      { ...b, velocity: [0, 0, 0] },
    ];
    const timeline = buildCollisionTimeline(start, 1, 1);
    expect(timeline.events).toHaveLength(3);
    expect(sampleCollision(timeline, 1).bodies.map(body => body.velocity[0])).toEqual([0, 0, 100]);
  });

  test("resolves tiny sphere impacts across a long distance without treating near misses as contacts", () => {
    const { model } = initial({
      summary: "Tumbukan dua bola kecil.",
      collision: { restitution: 1, bodies: [
        { position: [0, 0, 0], velocity: [1e6, 0, 0], mass: 1, radius: 0.001 },
        { position: [1e6, 0, 0], velocity: [0, 0, 0], mass: 1, radius: 0.001 },
      ] },
    });
    const [a, b] = model.collision!.bodies;
    const timeline = buildCollisionTimeline([a, b], 1, 2);
    expect(timeline.events).toHaveLength(2);
    expect(timeline.events[1].time).toBeCloseTo((1e6 - 0.002) / 1e6, 15);
    expect(sampleCollision(timeline, 2).bodies.map(body => body.velocity)).toEqual([[0, 0, 0], [1e6, 0, 0]]);
    expect(buildCollisionTimeline([a, { ...b, position: [1e6, 0.003, 0] }], 1, 2).events).toHaveLength(1);
  });

  test("an animated sphere moves within a stable viewport and keeps its parametric trail", () => {
    const { spec, parameters } = initial({
      summary: "Lintasan peluru",
      animation: { min: 0, max: 2, durationSec: 5 },
      spheres: [{ position: ["t", "2*t-t^2", 0], radius: 0.12, trail: true }],
    });
    const at = (t: number) => {
      const model = resolveScene(spec, parameters, t);
      const frame = buildSceneFrame(spec, model, parameters, t, { view: "2d" });
      return projectScene(frame, "2d", "xy", true);
    };
    const start = at(0), middle = at(1);
    expect(start.grid).toEqual(middle.grid);
    const sphere = (frame: ReturnType<typeof at>) => frame.drawing.find(mark => mark.kind === "ball");
    expect(sphere(middle)).not.toEqual(sphere(start));
    expect(middle.drawing.some(mark => mark.kind === "line" && mark.dashed)).toBe(true);
  });

  test("fits a wide vector into the default 3D viewport with room for annotations", () => {
    const { spec, parameters, model, time } = initial({
      vectors: [{ from: [-3, 0, 0], to: [3, 0, 0], label: "Vektor" }], summary: "Vektor mendatar",
    });
    const frame = buildSceneFrame(spec, model, parameters, time, { view: "3d" });
    const vector = projectScene(frame, "3d", "xy", false).drawing.find(mark => mark.kind === "line");
    if (vector?.kind !== "line") throw new Error("Expected vector");
    const [from, to] = vector.points.split(" ").map(point => Number(point.split(",")[0]));
    expect((to - from) / SCENE_WIDTH).toBeGreaterThan(0.65);
    expect((to - from) / SCENE_WIDTH).toBeLessThanOrEqual(0.75);
  });

  test("fits a unit sphere at the diagonal orbit", () => {
    const { spec, parameters, model, time } = initial({
      spheres: [{ position: [0, 0, 0], radius: 1 }], summary: "Bola satuan",
    });
    const frame = buildSceneFrame(spec, model, parameters, time, { view: "3d" });
    const sphere = projectScene(frame, "3d", "xy", false, {
      yaw: Math.PI / 4, pitch: Math.atan(1 / Math.sqrt(2)), zoom: 1,
    }).drawing.find(mark => mark.kind === "ball");
    if (sphere?.kind !== "ball") throw new Error("Expected a projected sphere");
    expect(sphere.x).toBe(SCENE_WIDTH / 2);
    expect(sphere.y).toBe(SCENE_HEIGHT / 2);
    expect(sphere.radius).toBeGreaterThan(SCENE_HEIGHT / 4);
    expect(sphere.radius).toBeLessThan(SCENE_HEIGHT / 2);
  });

  test("nudges short labels clear of the bottom of taller labels", () => {
    const { labels } = projectScene({
      axes: ["x", "y", "z"],
      fit: [[-1, -109, 0], [1, 109, 0]],
      marks: [
        { kind: "text", position: [0, 0, 0], label: "Keterangan panjang", paint: "foreground" },
        { kind: "text", position: [0, -30, 0], label: "Acuan", paint: "foreground" },
      ],
    }, "2d", "xy", false);
    expect(labels).toHaveLength(2);
    const [tall, short] = labels;
    expect([tall.height, short.height]).toEqual([34, 20]);
    expect(short.x).toBe(tall.x);
    expect(short.y - 14).toBeGreaterThanOrEqual(tall.y - 14 + tall.height + 2);
  });

  test("deduplicates labels on the XZ plane and nudges distinct overlapping labels", () => {
    const { spec, parameters, model, time } = initial({
      points: [
        { position: [1, 0, 1], label: "Vektor A" },
        { position: [1, 1, 1], label: "Vektor A" },
        { position: [1, 2, 1], label: "Vektor B" },
        { position: [0, 0, 0] },
      ],
      summary: "Proyeksi pada bidang XZ",
    });
    const frame = buildSceneFrame(spec, model, parameters, time, { view: "2d", plane: "xz" });
    const { labels } = projectScene(frame, "2d", "xz", false);
    expect(labels.map(label => label.label)).toEqual(["Vektor A", "Vektor B"]);
    expect(labels).toEqual(projectScene(frame, "2d", "xz", false).labels);
    const [first, second] = labels;
    expect(Math.abs(first.y - second.y)).toBeGreaterThanOrEqual(20);
    for (const { x, y, width, height } of labels) {
      expect(x - width / 2).toBeGreaterThanOrEqual(0);
      expect(x + width / 2).toBeLessThanOrEqual(SCENE_WIDTH);
      expect(y - 14).toBeGreaterThanOrEqual(0);
      expect(y - 14 + height).toBeLessThanOrEqual(SCENE_HEIGHT);
    }
  });

  test("orthographic planes are independent of orbit and reveal plane-dependent coordinates", () => {
    const { spec, parameters, model } = initial(chemistry);
    const frame = buildSceneFrame(spec, model, parameters, 0.5, { view: "2d", plane: "xz" });
    const xz = projectScene(frame, "2d", "xz", true, DEFAULT_SCENE_CAMERA);
    expect(projectScene(frame, "2d", "xz", true, { yaw: 1.5, pitch: 1, zoom: 1.8 })).toEqual(xz);
    expect(projectScene(frame, "2d", "yz", true).drawing).not.toEqual(xz.drawing);
    expect(xz.labels.some(label => label.label === "Anotasi 2D")).toBe(true);
  });
});

describe("Diktat static scene", () => {
  test("renders motions at deterministic defaults and includes labels and calculated values", () => {
    for (const [spec, expected] of [
      [shell, ["<polygon", "Taksiran volume", "Volume dibulatkan"]],
      [chemistry, ["<circle", "Atom A", "Ikatan rangkap"]],
      [heat, ["<polygon", "Suhu (K)", "Laju setengah luas", ">50<"]],
      [collision, ["<circle", "Momentum total", "Bola A", "Energi kinetik"]],
    ] as const) {
      const html = renderLearningUiScene3d(spec);
      expect(renderLearningUiScene3d(spec)).toBe(html);
      for (const fragment of ["<svg", 'role="img"', "Nilai awal", ...expected]) expect(html).toContain(fragment);
      expect(html).not.toMatch(/NaN|Infinity|<input|<button|<script|https?:\/\/[^"]+(?:\.js|\.png)/);
      expect(renderLearningUiStatic(sceneUi(spec), { renderCanvas: () => "" })).toContain(html);
    }
  });

  test("collision labels fit the print viewBox with a margin on every edge", () => {
    const longLabel = "Bola dengan label panjang ".repeat(8).trim();
    const html = renderLearningUiScene3d({
      ...collision,
      collision: { ...collision.collision, bodies: [{ ...collision.collision.bodies[0], label: longLabel }, collision.collision.bodies[1]] },
    });
    expect(html).toContain(longLabel);
    expect(html).toContain("Bola B");
    const [, , , width, height] = html.match(/viewBox="(\d+) (\d+) (\d+) (\d+)"/)!;
    const coordinate = (attributes: string, name: string) => Number(attributes.match(new RegExp(`(?:^| )${name}="([^"]+)"`))?.[1]);
    const labels = [...html.matchAll(/<text ([^>]+)>([^<]+)<\/text>/g)];
    expect(labels.length).toBeGreaterThan(2);
    for (const [, attributes, label] of labels) {
      const x = coordinate(attributes, "x"), baseline = coordinate(attributes, "y"), font = coordinate(attributes, "font-size");
      const textWidth = coordinate(attributes, "textLength") || [...label].length * font;
      expect(attributes).toContain('text-anchor="middle"');
      expect(x - textWidth / 2).toBeGreaterThan(10);
      expect(x + textWidth / 2).toBeLessThan(+width - 10);
      expect(baseline - font * 1.3).toBeGreaterThan(10);
      expect(baseline + font * 0.5).toBeLessThan(+height - 10);
    }
    const mathLabels = [...html.matchAll(/<foreignObject ([^>]+)>/g)];
    expect(mathLabels.length).toBeGreaterThan(0);
    for (const [, attributes] of mathLabels) {
      const x = coordinate(attributes, "x"), y = coordinate(attributes, "y");
      expect(x).toBeGreaterThan(10);
      expect(y).toBeGreaterThan(10);
      expect(x + coordinate(attributes, "width")).toBeLessThan(+width - 10);
      expect(y + coordinate(attributes, "height")).toBeLessThan(+height - 10);
    }
  });

  test("prints readable markers and their full math annotations immediately below the SVG", () => {
    const text = "Titik ini menunjukkan posisi benda saat gaya bekerja. ".repeat(4).trim();
    const html = renderLearningUiScene3d({
      summary: "Posisi benda.",
      defaultView: "2d",
      showAxes: false,
      points: [{ position: [-1, -1, 0], label: "$x$" }, { position: [1, 1, 0] }],
      view2d: { annotations: [
        { position: [-1, 1, 0], label: `${text} $F=ma$` },
        { position: [1, -1, 0], label: "Titik kedua menunjukkan tempat gaya reaksi diukur." },
      ] },
    });

    const figure = html.match(/<svg\b[\s\S]*?<\/svg>/)![0];
    const sizes = [...figure.matchAll(/(?:font-size="|font-size:)([\d.]+)/g)].map(match => Number(match[1]));
    expect(sizes.length).toBeGreaterThanOrEqual(3);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
    expect(figure).toContain(">[1]</text>");
    expect(figure).toContain(">[2]</text>");
    expect(figure).not.toContain(text);
    expect(figure).toContain('<annotation encoding="application/x-tex">x</annotation>');
    const legend = html.match(/<\/svg>(<ul class="diktat-scene-legend"[^>]*>[\s\S]*?<\/ul>)/)![1];
    expect(legend).toContain(`<li><strong>[1]</strong> ${text} `);
    expect(legend).toContain('<annotation encoding="application/x-tex">F=ma</annotation>');
    expect(legend).toContain("<li><strong>[2]</strong> Titik kedua menunjukkan tempat gaya reaksi diukur.</li>");
  });

  test("the A4 shell places thermal diagrams side by side above a compact parameter table", () => {
    const spec = {
      ...heat,
      parameters: [...heat.parameters, slider("length", 2), slider("hot", 4), slider("cold", 2)],
    };
    const visual = visualSpecSchema.parse({
      kind: "learning_ui", id: "heat", label: "Perpindahan kalor", description: "Kalor dalam batang.",
      learningObjective: "Bandingkan suhu kedua ujung batang.",
      staticFallback: { type: "text", summary: "Profil konduksi", content: "Suhu berubah terhadap posisi." },
      ui: sceneUi(spec),
    });
    const print = compileProductDiktatHtml({ diktat: {
      title: "Perpindahan kalor", contentMarkdown: "Kalor dalam batang.", ideaLinks: [{ id: "heat" }],
      visuals: [visual], units: [{ id: "unit", ideaIds: ["heat"], parts: [
        { id: "thermal", kind: "visual_ref", visualId: visual.id, staticMarkdown: "Selisih suhu mendorong aliran kalor." },
      ] }],
    } });
    expect(print).toContain("grid-template-columns: repeat(2, minmax(0, 1fr))");
    const scene = print.slice(print.indexOf('<div class="diktat-thermal-scene">'));
    expect(scene).toContain('<div class="diktat-thermal-figures">');
    expect(scene).toContain("Profil suhu");
    expect(scene).toContain("Laju setengah luas");
    const charts = [...scene.matchAll(/<svg[^>]+viewBox="0 0 (\d+) (\d+)"[^>]+max-width:(\d+)mm/g)];
    expect(charts).toHaveLength(2);
    const diagramHeightMm = Math.max(...charts.map(([, width, height, widthMm]) => +widthMm * +height / +width));
    const rowCount = [...scene.matchAll(/<tr>/g)].length;
    expect(rowCount).toBe(8);
    const a4PrintableHeightMm = 297 - 9 - 15;
    // Budget 8 mm per table row plus 30 mm for captions, prose and gaps.
    expect(diagramHeightMm + rowCount * 8 + 30).toBeLessThan(a4PrintableHeightMm * 0.6);
  });

  test("supplements a starting heat profile with authored points, vectors and segments in print", () => {
    const spec = { ...heat, defaultView: "2d", showAxes: false };
    for (const geometry of [
      { points: [{ position: [0, 1.5, 0], label: "Sensor batang" }] },
      { vectors: [{ from: [0, 0, 0], to: [1.5, 1.5, 0], label: "Arah acuan" }] },
      { segments: [{ from: [0, 0, 0], to: [-1.5, 1.5, 0], label: "Batas bahan" }] },
    ]) {
      const figures = renderLearningUiScene3d({ ...spec, ...geometry }).match(/<svg\b.*?<\/svg>/gs) ?? [];
      expect(figures).toHaveLength(2);
      expect(figures[0]).toContain("273 K");
      expect(figures[1]).toContain(Object.values(geometry)[0][0].label);
    }
  });

  test("prints an authored 2D view and pins the changed renderer through nested disclosures", () => {
    const spec = { ...shell, defaultView: "2d" };
    const html = renderLearningUiScene3d(spec);
    expect(html).toContain("Daerah pembentuk");
    expect(html).toContain("Lebar dan tinggi kulit tabung.");
    const snapshot = buildDiktatVisualSnapshot({
      kind: "learning_ui", id: "shell", label: "Kulit tabung", description: "Benda putar.",
      learningObjective: "Menghitung volume.", staticFallback: { type: "text", summary: "Kulit tabung.", content: "Gunakan tinggi tiap kulit tabung." },
      ui: { version: 1, blocks: [{ id: "chapter", type: "collapsible", title: "Geometri", blocks: [{ id: "shell", type: "scene_3d", spec }] }] },
    });
    expect(snapshot.rendererVersion).toBe("zyx-learning-ui-static-v4");
  });
});
