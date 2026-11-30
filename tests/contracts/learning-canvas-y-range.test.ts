import { describe, expect, test } from "bun:test";
import { heatCapacityCanvas } from "@/app/visual-fixtures/scientific-canvas/heat-capacity";
import { plotBounds } from "@/apps/mobile-native/features/student/zyra/canvas-plot-model";
import { renderDiktatStaticVisual } from "@/lib/materials/diktat-static-visual";
import { renderOfflineVisualHtml } from "@/lib/offline/offline-snapshot-renderer";
import { FunctionPlotCanvasSchema, validateCanvasSpec } from "@/lib/zyra/canvas";
import { evaluateFunctionPlot } from "@/lib/zyra/canvas/evaluator";
import { explicitFunctionPlotRanges, fitNumericRange } from "@/lib/zyra/canvas/viewport";

const { yRange: _yRange, ...automaticCanvas } = heatCapacityCanvas;
const frame = { width: 498, height: 220 };
const visual = {
  id: "calorimetry-range",
  kind: "learning_canvas" as const,
  label: "Kapasitas kalor",
  description: heatCapacityCanvas.altText,
  interactive: false,
  canvas: heatCapacityCanvas,
};

describe("opt-in function plot Y-axis range", () => {
  test("retains explicit bounds through the strict authoring and normalized canvas schemas", () => {
    expect(validateCanvasSpec(heatCapacityCanvas).spec).toEqual(heatCapacityCanvas);
    expect(FunctionPlotCanvasSchema.parse(heatCapacityCanvas).yRange).toEqual({ min: 22, max: 24.5 });
    for (const invalid of [
      { min: 24, max: 22 }, { min: 22, max: 22 }, { min: 22, max: Infinity },
      { min: -Number.MAX_VALUE, max: Number.MAX_VALUE }, { min: 1, max: 1 + Number.EPSILON },
      { min: 22, max: 24.5, sampleCount: 20 },
    ]) {
      expect(FunctionPlotCanvasSchema.safeParse({ ...heatCapacityCanvas, yRange: invalid }).success).toBe(false);
    }
    expect(FunctionPlotCanvasSchema.safeParse({ ...heatCapacityCanvas, domain: { min: 1, max: 1 + Number.EPSILON } }).success).toBe(false);
  });

  test("covers the calorimetry regression at every preset without refitting the viewport", () => {
    const defaults = evaluateFunctionPlot(automaticCanvas)[0].points.flatMap(point => point.y ?? []);
    const oldWindow = fitNumericRange(defaults, 0.12)!;
    const fastestRise = evaluateFunctionPlot(automaticCanvas, { C: 2.7 })[0].points.at(-1)!.y!;
    expect(oldWindow.max).toBeCloseTo(23.3322, 4);
    expect(fastestRise).toBeCloseTo(24.3003, 4);
    expect(fastestRise).toBeGreaterThan(oldWindow.max);

    const window = explicitFunctionPlotRanges(heatCapacityCanvas, frame)!;
    expect(window.y).toEqual({ min: 22, max: 24.5 });
    expect(window.x).toEqual({ min: -0.032, max: 0.672 });
    for (const C of [...heatCapacityCanvas.controls[0].presets, 4.2, 7.8]) {
      const series = evaluateFunctionPlot(heatCapacityCanvas, { C });
      expect(plotBounds(heatCapacityCanvas, series, 1)).toEqual(window);
      expect(plotBounds(heatCapacityCanvas, series, 1.25)!.y.max).toBeGreaterThan(window.y.max);
      expect(series[0].points.every(point => point.y !== null && point.y >= window.y.min && point.y <= window.y.max)).toBe(true);
    }
  });

  test("equal-axis mode expands instead of losing either authored range", () => {
    const square = { domain: { min: -2, max: 4 }, equalAxisScale: true };
    for (const yRange of [{ min: -4, max: 8 }, { min: 0, max: 1 }]) {
      const axes = explicitFunctionPlotRanges({ ...square, yRange }, { width: 400, height: 200 })!;
      expect(axes.x.min).toBeLessThanOrEqual(-2.3);
      expect(axes.x.max).toBeGreaterThanOrEqual(4.3);
      expect(axes.y.min).toBeLessThanOrEqual(yRange.min);
      expect(axes.y.max).toBeGreaterThanOrEqual(yRange.max);
      expect((axes.x.max - axes.x.min) / 400).toBeCloseTo((axes.y.max - axes.y.min) / 200);
    }
  });

  test("PDF and offline snapshots use the same opt-in ticks and retain old auto-fit when omitted", () => {
    const boundsTick = '<annotation encoding="application/x-tex">24.5</annotation>';
    const initialSlope = String.raw`22.1 + \frac{297.6x}{32.06C}`;
    for (const render of [renderDiktatStaticVisual, renderOfflineVisualHtml]) {
      const automatic = render({ ...visual, canvas: automaticCanvas });
      const pinned = render(visual);
      expect(automatic).not.toContain(boundsTick);
      expect(pinned).toContain(boundsTick);
      expect(pinned).toContain(initialSlope);
      expect(pinned).not.toMatch(/NaN|Infinity|katex-error/);
    }
    expect(Object.hasOwn(FunctionPlotCanvasSchema.parse(automaticCanvas), "yRange")).toBe(false);
    expect(explicitFunctionPlotRanges(automaticCanvas, frame)).toBeNull();
    const legacyDefault = plotBounds(automaticCanvas, evaluateFunctionPlot(automaticCanvas), 1)!;
    const legacyAlternate = plotBounds(automaticCanvas, evaluateFunctionPlot(automaticCanvas, { C: 2.7 }), 1)!;
    expect(legacyDefault.y.max).toBeLessThan(legacyAlternate.y.max);
  });
});
