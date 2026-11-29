import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { PACKAGE_PRESETS, type PackageType } from "@/lib/group-constants";
import { groupQuotaInputShape, resolveGroupQuota } from "@/lib/groups/quota-policy";

describe("group session quota policy", () => {
  test.each([0, 5, 10, 37, 100000])("uses total %i without a preset or weekly override", total => {
    for (const packageType of [undefined, "custom"] as const) {
      expect(resolveGroupQuota({ packageType, totalQuotaSessions: total })).toMatchObject({
        packageType: "custom", totalQuotaSessions: total, weeklyQuotaSessions: total,
      });
    }
  });

  test.each(["reguler_15", "intensif_30", "super_intensif_45"] as const)("keeps named preset %s", packageType => {
    const preset = PACKAGE_PRESETS[packageType];
    expect(resolveGroupQuota({ packageType })).toEqual({ packageType, packageName: preset.name, totalQuotaSessions: preset.quota, weeklyQuotaSessions: preset.weeklySessions });
  });

  test("keeps the previous default when no quota is requested", () => {
    expect(resolveGroupQuota({})).toEqual(resolveGroupQuota({ packageType: "reguler_15" }));
  });

  test("numeric override beats a named preset and explicit weekly zero survives", () => {
    expect(resolveGroupQuota({ packageType: "intensif_30", totalQuotaSessions: 5 })).toMatchObject({ packageType: "custom", totalQuotaSessions: 5, weeklyQuotaSessions: 5 });
    expect(resolveGroupQuota({ totalQuotaSessions: 10, weeklyQuotaSessions: 0 })).toMatchObject({ packageType: "custom", totalQuotaSessions: 10, weeklyQuotaSessions: 0 });
    expect(resolveGroupQuota({ packageType: "custom", totalQuotaSessions: 15 })).toMatchObject({ packageType: "custom" });
  });

  test("does not invent the custom total", () => {
    expect(() => resolveGroupQuota({ packageType: "custom" })).toThrow("CUSTOM_QUOTA_REQUIRED");
    expect(() => resolveGroupQuota({ packageType: "custom", weeklyQuotaSessions: 5 })).toThrow("CUSTOM_QUOTA_REQUIRED");
  });

  test.each([-1, 0.5, 100001, Infinity, NaN])("rejects invalid quota %s", value => {
    expect(() => resolveGroupQuota({ totalQuotaSessions: value })).toThrow("INVALID_QUOTA");
    expect(() => resolveGroupQuota({ totalQuotaSessions: 10, weeklyQuotaSessions: value })).toThrow("INVALID_QUOTA");
  });

  test("rejects weekly quota above the total instead of discarding it", () => {
    expect(() => resolveGroupQuota({ totalQuotaSessions: 0, weeklyQuotaSessions: 1 })).toThrow("INVALID_WEEKLY_QUOTA");
    expect(() => resolveGroupQuota({ totalQuotaSessions: 5, weeklyQuotaSessions: 10 })).toThrow("INVALID_WEEKLY_QUOTA");
    expect(() => resolveGroupQuota({ packageType: "unknown" as PackageType })).toThrow("INVALID_PACKAGE_TYPE");
  });

  test("tool fields accept custom counts and expose the required defaults", () => {
    const schema = z.object(groupQuotaInputShape).strict();
    expect(schema.parse({ totalQuotaSessions: 0 })).toEqual({ totalQuotaSessions: 0 });
    expect(schema.parse({ packageType: "custom", totalQuotaSessions: 5 })).toEqual({ packageType: "custom", totalQuotaSessions: 5 });
    expect(schema.safeParse({ totalQuotaSessions: -1 }).success).toBe(false);
    expect(schema.safeParse({ packageType: "regular_15" }).success).toBe(false);
    expect(groupQuotaInputShape.totalQuotaSessions.description).toContain("Wajib");
    expect(groupQuotaInputShape.weeklyQuotaSessions.description).toContain("sama dengan total");
  });
});
