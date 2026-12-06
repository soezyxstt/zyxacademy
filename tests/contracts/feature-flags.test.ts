import { describe, expect, test } from "bun:test";
import {
  isFeatureFlagActive,
  getAllFeatureFlagsStatus,
  KNOWN_FEATURE_FLAGS,
} from "@/lib/feature-flags";

describe("Feature Flags Registry Contract", () => {
  test("isFeatureFlagActive enables only exact 1", () => {
    expect(isFeatureFlagActive("1")).toBe(true);

    expect(isFeatureFlagActive("true")).toBe(false);
    expect(isFeatureFlagActive("TRUE")).toBe(false);
    expect(isFeatureFlagActive(" 1 ")).toBe(false);
    expect(isFeatureFlagActive("0")).toBe(false);
    expect(isFeatureFlagActive("")).toBe(false);
    expect(isFeatureFlagActive(undefined)).toBe(false);
  });

  test("getAllFeatureFlagsStatus catalog completeness", () => {
    const statuses = getAllFeatureFlagsStatus();
    expect(statuses).toHaveLength(KNOWN_FEATURE_FLAGS.length);

    const keys = statuses.map((s) => s.key);
    for (const known of KNOWN_FEATURE_FLAGS) {
      expect(keys).toContain(known.key);
    }
  });

  test("Feature flags contain required human-readable metadata", () => {
    for (const flag of KNOWN_FEATURE_FLAGS) {
      expect(flag.key).toMatch(/^FEATURE_/);
      expect(flag.name.length).toBeGreaterThan(0);
      expect(flag.description.length).toBeGreaterThan(0);
      expect(flag.categoryLabel.length).toBeGreaterThan(0);
    }
  });

  test("the registry retains only the active runtime gate", () => {
    expect(KNOWN_FEATURE_FLAGS.map(({ key }) => key)).toEqual([
      "FEATURE_LIVE",
    ]);
  });

  test("status uses the runtime activation rules for opt-in flags", () => {
    const previous = process.env.FEATURE_LIVE;
    const status = () => getAllFeatureFlagsStatus().find(flag => flag.key === "FEATURE_LIVE")?.enabled;
    try {
      delete process.env.FEATURE_LIVE;
      expect(status()).toBe(false);
      expect(status()).toBe(isFeatureFlagActive(process.env.FEATURE_LIVE));
      process.env.FEATURE_LIVE = "1";
      expect(status()).toBe(true);
      expect(status()).toBe(isFeatureFlagActive(process.env.FEATURE_LIVE));
      process.env.FEATURE_LIVE = "true";
      expect(status()).toBe(false);
      expect(status()).toBe(isFeatureFlagActive(process.env.FEATURE_LIVE));
      process.env.FEATURE_LIVE = "0";
      expect(status()).toBe(false);
      expect(status()).toBe(isFeatureFlagActive(process.env.FEATURE_LIVE));
    } finally {
      if (previous === undefined) delete process.env.FEATURE_LIVE;
      else process.env.FEATURE_LIVE = previous;
    }
  });
});
