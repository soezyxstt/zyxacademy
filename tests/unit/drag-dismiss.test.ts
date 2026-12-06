import { describe, expect, test } from "bun:test";
import { computeDragVelocity, shouldDismissDrag } from "@/hooks/use-drag-dismiss";

describe("computeDragVelocity", () => {
  test("returns signed positive velocity for a dismiss-direction flick", () => {
    const samples = [
      { t: 1000, offset: 0 },
      { t: 1050, offset: 50 },
    ];
    expect(computeDragVelocity(samples, 1050)).toBe(1000);
  });

  test("returns signed negative velocity for a reverse flick", () => {
    const samples = [
      { t: 1000, offset: 50 },
      { t: 1050, offset: 0 },
    ];
    expect(computeDragVelocity(samples, 1050)).toBe(-1000);
  });

  test("returns 0 after a fast drag held still, with no stale velocity", () => {
    const samples = [
      { t: 1000, offset: 0 },
      { t: 1016, offset: 100 },
      { t: 1600, offset: 100 },
    ];
    expect(computeDragVelocity(samples, 1600)).toBe(0);
  });

  test("returns 0 when fewer than 2 samples fall in the trailing window", () => {
    expect(computeDragVelocity([{ t: 1000, offset: 80 }], 1050)).toBe(0);
    expect(computeDragVelocity([], 1050)).toBe(0);
  });
});

describe("shouldDismissDrag", () => {
  test("hold-still release does not dismiss on average velocity", () => {
    expect(
      shouldDismissDrag({ offset: 100, elapsedMs: 800, velocityPxPerSecond: 0, panelSize: 400 }),
    ).toBe(false);
  });

  test("fast positive flick dismisses past 24px", () => {
    expect(shouldDismissDrag({ offset: 30, velocityPxPerSecond: 600, panelSize: 400 })).toBe(true);
  });

  test("reverse flick never dismisses", () => {
    expect(shouldDismissDrag({ offset: 40, velocityPxPerSecond: -600, panelSize: 400 })).toBe(false);
  });

  test("positive average velocity still dismisses past 24px", () => {
    expect(
      shouldDismissDrag({ offset: 100, elapsedMs: 800, velocityPxPerSecond: 200, panelSize: 400 }),
    ).toBe(true);
  });

  test("reduced motion ignores velocity and uses distance only", () => {
    expect(
      shouldDismissDrag({ offset: 30, velocityPxPerSecond: 600, panelSize: 400, reducedMotion: true }),
    ).toBe(false);
    expect(
      shouldDismissDrag({ offset: 200, velocityPxPerSecond: 0, panelSize: 400, reducedMotion: true }),
    ).toBe(true);
  });

  test("distance past 40 percent of the panel dismisses without velocity", () => {
    expect(shouldDismissDrag({ offset: 161, velocityPxPerSecond: 0, panelSize: 400 })).toBe(true);
  });
});
