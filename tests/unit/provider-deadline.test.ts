import { describe, expect, it } from "bun:test";
import {
  isValidProviderDeadlineMs,
  providerDeadlineUpperBoundMs,
  resolveProviderDeadlineMs,
} from "@/lib/ai/provider/deadline";

// Characterization references: the inline formulas used before unification.
// The helper must reproduce each path's value exactly, including outside
// today's registry value of 15000.
const oldCompatibleText = (liveProgress: boolean, cohort: string | undefined) =>
  liveProgress || cohort !== "system" ? 30_000 : 15_000;
const oldLiveFloor = (registryDeadlineMs: number, liveProgress: boolean) =>
  liveProgress ? Math.max(registryDeadlineMs, 30_000) : registryDeadlineMs;
const oldRegistryOnly = (registryDeadlineMs: number) => registryDeadlineMs;

describe("provider deadline characterization", () => {
  it("reproduces every path formula across registry, live progress, and cohort", () => {
    const registries = [10_000, 15_000, 30_000, 40_000];
    const cohorts = ["system", "user-hash", undefined] as const;
    for (const registryDeadlineMs of registries) {
      for (const liveProgress of [false, true]) {
        for (const cohort of cohorts) {
          expect(resolveProviderDeadlineMs(registryDeadlineMs, "compatible-text", { liveProgress, cohort }))
            .toBe(oldCompatibleText(liveProgress, cohort));
          expect(resolveProviderDeadlineMs(registryDeadlineMs, "live-floor", { liveProgress, cohort }))
            .toBe(oldLiveFloor(registryDeadlineMs, liveProgress));
          expect(resolveProviderDeadlineMs(registryDeadlineMs, "registry-only", { liveProgress, cohort }))
            .toBe(oldRegistryOnly(registryDeadlineMs));
        }
      }
    }
  });

  it("keeps today's registry values identical per path", () => {
    expect(resolveProviderDeadlineMs(15_000, "compatible-text", { cohort: "system" })).toBe(15_000);
    expect(resolveProviderDeadlineMs(15_000, "compatible-text", { cohort: "system", liveProgress: true })).toBe(30_000);
    expect(resolveProviderDeadlineMs(15_000, "compatible-text", { cohort: "user-hash" })).toBe(30_000);
    expect(resolveProviderDeadlineMs(15_000, "live-floor", {})).toBe(15_000);
    expect(resolveProviderDeadlineMs(15_000, "live-floor", { liveProgress: true })).toBe(30_000);
    expect(resolveProviderDeadlineMs(15_000, "registry-only", { liveProgress: true, cohort: "user-hash" })).toBe(15_000);
  });

  it("bounds every path result by the worker default upper bound", () => {
    for (const registryDeadlineMs of [10_000, 15_000, 40_000]) {
      const upperBound = providerDeadlineUpperBoundMs(registryDeadlineMs);
      expect(upperBound).toBe(Math.max(registryDeadlineMs, 30_000));
      for (const liveProgress of [false, true]) {
        for (const cohort of ["system", "user-hash"] as const) {
          expect(resolveProviderDeadlineMs(registryDeadlineMs, "compatible-text", { liveProgress, cohort })).toBeLessThanOrEqual(upperBound);
          expect(resolveProviderDeadlineMs(registryDeadlineMs, "live-floor", { liveProgress, cohort })).toBeLessThanOrEqual(upperBound);
          expect(resolveProviderDeadlineMs(registryDeadlineMs, "registry-only", { liveProgress, cohort })).toBeLessThanOrEqual(upperBound);
        }
      }
    }
  });

  it("validates declared deadlines", () => {
    expect(isValidProviderDeadlineMs(15_000)).toBe(true);
    expect(isValidProviderDeadlineMs(30_000)).toBe(true);
    expect(isValidProviderDeadlineMs(0)).toBe(false);
    expect(isValidProviderDeadlineMs(-1)).toBe(false);
    expect(isValidProviderDeadlineMs(1.5)).toBe(false);
    expect(isValidProviderDeadlineMs(600_001)).toBe(false);
    expect(isValidProviderDeadlineMs("30000")).toBe(false);
    expect(isValidProviderDeadlineMs(undefined)).toBe(false);
    expect(isValidProviderDeadlineMs(null)).toBe(false);
  });
});
