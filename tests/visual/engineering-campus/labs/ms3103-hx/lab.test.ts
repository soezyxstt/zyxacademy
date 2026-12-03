import { describe, expect, test } from "bun:test";
import { scene3dSpecSchema } from "../../../../../lib/assessment-ui-sdk/scene-3d-schema";
import { ms3103HxLab } from "./index";
import { heatExchangerInputs, solveHeatExchanger } from "./model";

const { defaults, sample, buildBaselineSpec } = ms3103HxLab;
const { oilMassFlow, oilSpecificHeat, waterSpecificHeat, oilInlet, waterInlet, overallCoefficient, area } = heatExchangerInputs;
const balancedMassFlow = oilMassFlow * oilSpecificHeat / waterSpecificHeat;

describe("MS3103 heat exchanger physics", () => {
  test("reproduces the ITB counterflow exam point", () => {
    expect(defaults.mc).toBe(1.52051);
    const hx = solveHeatExchanger(defaults.mc, "counterflow");
    expect(hx.heatRate / 1000).toBeCloseTo(231, 3);
    expect(hx.oilOutlet).toBeCloseTo(38, 3);
    expect(hx.waterOutlet).toBeCloseTo(63.3886, 4);
    expect(hx.lmtd).toBeCloseTo(14.4737, 4);
    expect(hx.effectiveness).toBeCloseTo(0.8, 4);
    expect(hx.ntu).toBeCloseTo(3.04, 3);
    expect(hx.waterOutlet).toBeGreaterThan(hx.oilOutlet);

    for (const [x, expected] of [[0, 10.609], [0.5, 8.156], [1, 6.270]]) {
      expect(Math.abs(hx.at(x).heatFlux / 1000 - expected)).toBeLessThan(0.0006);
    }
  });

  for (const flowMode of ["counterflow", "parallel"] as const) {
    test(`balances the streams, matches the terminal temperatures and keeps the local gap positive in ${flowMode}`, () => {
      for (const mc of [0.8, balancedMassFlow, defaults.mc, 3]) {
        const hx = solveHeatExchanger(mc, flowMode);
        const counterflow = flowMode === "counterflow";
        const left = hx.at(0);
        const right = hx.at(1);
        expect(left.oilTemperature).toBeCloseTo(oilInlet, 10);
        expect(right.oilTemperature).toBeCloseTo(hx.oilOutlet, 10);
        expect(left.waterTemperature).toBeCloseTo(counterflow ? hx.waterOutlet : waterInlet, 10);
        expect(right.waterTemperature).toBeCloseTo(counterflow ? waterInlet : hx.waterOutlet, 10);

        const hotLoss = hx.oilCapacity * (oilInlet - hx.oilOutlet);
        const coldGain = hx.waterCapacity * (hx.waterOutlet - waterInlet);
        expect(Math.abs(hotLoss - coldGain)).toBeLessThan(1e-3);
        const firstGap = left.temperatureDifference;
        const lastGap = right.temperatureDifference;
        const terminalLmtd = firstGap === lastGap ? firstGap : (firstGap - lastGap) / Math.log(firstGap / lastGap);
        expect(hx.lmtd).toBeCloseTo(terminalLmtd, 9);
        expect(hx.heatRate).toBeCloseTo(overallCoefficient * area * hx.lmtd, 6);

        for (let station = 0; station <= 100; station++) {
          const local = hx.at(station / 100);
          expect(local.oilTemperature).toBeGreaterThan(local.waterTemperature);
          expect(local.heatFlux).toBeCloseTo(overallCoefficient * (local.oilTemperature - local.waterTemperature), 8);
        }
      }
    });
  }

  test("counterflow converges smoothly to a linear profile at equal capacity rates", () => {
    const balanced = solveHeatExchanger(balancedMassFlow, "counterflow");
    expect(balanced.effectiveness).toBeCloseTo(balanced.ntu / (1 + balanced.ntu), 12);
    const middle = balanced.at(0.5);
    expect(middle.oilTemperature).toBeCloseTo((oilInlet + balanced.oilOutlet) / 2, 12);
    expect(middle.waterTemperature).toBeCloseTo((balanced.waterOutlet + waterInlet) / 2, 12);
    expect(balanced.at(0).heatFlux).toBeCloseTo(balanced.at(1).heatFlux, 10);
    for (const offset of [-1e-10, 1e-10]) {
      const nearby = solveHeatExchanger(balancedMassFlow + offset, "counterflow").at(0.5);
      expect(nearby.oilTemperature).toBeCloseTo(middle.oilTemperature, 7);
      expect(nearby.waterTemperature).toBeCloseTo(middle.waterTemperature, 7);
    }
  });

  test("parallel flow has cooler water at the outlet and lower effectiveness", () => {
    for (const mc of [0.8, balancedMassFlow, defaults.mc, 3]) {
      const counterflow = solveHeatExchanger(mc, "counterflow");
      const parallel = solveHeatExchanger(mc, "parallel");
      expect(parallel.waterOutlet).toBeLessThan(parallel.oilOutlet);
      expect(parallel.effectiveness).toBeLessThan(counterflow.effectiveness);
    }
  });
});

function isFiniteGeometry(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value);
  if (value instanceof Float32Array) return value.every(Number.isFinite);
  if (value && typeof value === "object") return Object.values(value).every(isFiniteGeometry);
  return true;
}

describe("MS3103 campus lab", () => {
  test("shares the exam temperatures between the 3D field, readouts and linked SVG", async () => {
    const data = sample(defaults, 0);
    const hx = solveHeatExchanger(defaults.mc, "counterflow");
    const [oil, water] = data.surfaces;
    expect(isFiniteGeometry([data.bounds, data.solids, data.surfaces, data.vectorFields, data.labels])).toBe(true);
    for (const surface of [oil, water]) {
      expect(surface.positions.length).toBe(surface.uCount * surface.vCount * 3);
      expect(surface.scalars?.length).toBe(surface.uCount * surface.vCount);
      expect(surface.scalarRange).toEqual([25, 85]);
      expect(surface.colormap).toBe("coolwarm");
      expect(surface.unlitScalar).toBe(true);
    }
    expect(oil.scalars?.[0]).toBeCloseTo(oilInlet, 4);
    expect(oil.scalars?.[oil.uCount - 1]).toBeCloseTo(hx.oilOutlet, 4);
    expect(water.scalars?.[0]).toBeCloseTo(hx.waterOutlet, 4);
    expect(water.scalars?.[water.uCount - 1]).toBeCloseTo(waterInlet, 4);
    expect(data.readouts.find(({ tex }) => tex === "q")?.value).toBe("231,000");
    expect(data.readouts.find(({ tex }) => tex === "q''(x)")?.value).toBe("8,156");
    expect(data.colorbar?.ticks).toEqual([25, 40, 55, 70, 85]);

    let curveCount = 0;
    const svg = data.linked2d.svg;
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg.endsWith("</svg>")).toBe(true);
    await new HTMLRewriter().on("svg polyline", {
      element(element) {
        expect(element.getAttribute("points")?.split(" ")).toHaveLength(65);
        curveCount++;
      },
    }).transform(new Response(svg)).text();
    expect(curveCount).toBe(2);
    expect(svg).toContain("63,39 °C &gt; minyak keluar 38,00 °C");
    expect(svg).toContain("ΔT");
    expect(svg).not.toMatch(/NaN|Infinity/);
  });

  test("links flow direction, cutaway, animation and the inspection slice", () => {
    const closed = sample({ ...defaults, sliceX: 0, cutawayDeg: 60 }, 0);
    const open = sample({ ...defaults, flowMode: 1, sliceX: 1, cutawayDeg: 210, mc: 3 }, 1);
    const animated = sample({ ...defaults, sliceX: 0, cutawayDeg: 60 }, 1);
    expect(isFiniteGeometry([open.solids, open.surfaces, open.vectorFields])).toBe(true);
    expect(closed.vectorFields[0].vectors[0].dir).toEqual([1, 0, 0]);
    expect(closed.vectorFields[1].vectors[0].dir).toEqual([-1, 0, 0]);
    expect(open.vectorFields[1].vectors[0].dir).toEqual([1, 0, 0]);
    expect(animated.vectorFields[0].vectors[0].origin[0]).toBeGreaterThan(closed.vectorFields[0].vectors[0].origin[0]);
    expect(animated.vectorFields[1].vectors[0].origin[0]).toBeLessThan(closed.vectorFields[1].vectors[0].origin[0]);
    const closedShell = closed.solids.find(({ id }) => id === "steel-shell");
    const openShell = open.solids.find(({ id }) => id === "steel-shell");
    expect(closedShell?.kind === "cylinder" && closedShell.thetaLength).toBeCloseTo(300 * Math.PI / 180, 10);
    expect(openShell?.kind === "cylinder" && openShell.thetaLength).toBeCloseTo(150 * Math.PI / 180, 10);
    const ring = (data: typeof closed) => data.solids.find((solid) => solid.id === "inspection-ring" && solid.kind === "torus");
    const firstRing = ring(closed);
    const lastRing = ring(open);
    expect(firstRing?.kind === "torus" && firstRing.center[0]).toBeCloseTo(-2.2, 10);
    expect(lastRing?.kind === "torus" && lastRing.center[0]).toBeCloseTo(2.2, 10);
    expect(open.linked2d.svg).toContain("&lt; minyak keluar");

    const flux = closed.vectorFields[2].vectors;
    expect(flux[0].length).toBeGreaterThan(flux.at(-1)!.length);
    for (const { origin, dir, length } of flux) {
      expect(dir[0]).toBe(0);
      expect(Math.hypot(origin[1], origin[2])).toBeGreaterThan(0.37);
      expect(Math.hypot(origin[1] + dir[1] * length, origin[2] + dir[2] * length)).toBeLessThan(0.303);
    }
  });

  test("uses schema-valid baseline primitives at the same local temperatures", () => {
    for (const state of [defaults, { ...defaults, flowMode: 1, mc: 0.8, sliceX: 1 }]) {
      const baseline = scene3dSpecSchema.parse(buildBaselineSpec(state, 0.7));
      const local = solveHeatExchanger(state.mc, state.flowMode === 1 ? "parallel" : "counterflow").at(state.sliceX);
      expect(baseline.objects?.filter(({ type }) => type === "cylinder")).toHaveLength(2);
      expect(baseline.vectors).toHaveLength(16);
      expect(baseline.thermalFields?.[0]).toMatchObject({ hot: local.oilTemperature, cold: local.waterTemperature, coefficient: overallCoefficient });
      expect(baseline.readouts?.some(({ label }) => label === "Laju perpindahan kalor")).toBe(true);
    }
  });
});
