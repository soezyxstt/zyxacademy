import { beforeEach, describe, expect, it, mock } from "bun:test";
import { DEFAULT_PRICING_DISCOUNTS } from "@/lib/pricing-discounts";

type DeferredRow = {
  resolve: (rows: Array<{ discounts: unknown }>) => void;
};

const pendingQueries: DeferredRow[] = [];

mock.module("server-only", () => ({}));
mock.module("@/db", () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: () =>
            new Promise<Array<{ discounts: unknown }>>((resolve) => {
              pendingQueries.push({ resolve });
            }),
        }),
      }),
    }),
  },
}));

const { getPricingDiscounts, invalidatePricingDiscountsCache } = await import("@/lib/pricing-settings");

beforeEach(() => {
  pendingQueries.length = 0;
  invalidatePricingDiscountsCache();
});

describe("pricing settings cache invalidation", () => {
  it("prevents a stale in-flight read from repopulating the cache or clearing a newer read", async () => {
    const staleDiscounts = {
      ...DEFAULT_PRICING_DISCOUNTS,
      platform: { ...DEFAULT_PRICING_DISCOUNTS.platform, percent: 10 },
    };
    const freshDiscounts = {
      ...DEFAULT_PRICING_DISCOUNTS,
      platform: { ...DEFAULT_PRICING_DISCOUNTS.platform, percent: 45 },
    };

    const firstRead = getPricingDiscounts();
    expect(pendingQueries).toHaveLength(1);

    // Admin saves new discounts and invalidates cache while firstRead is still in flight.
    invalidatePricingDiscountsCache();

    // A second read starts right after invalidation.
    const secondRead = getPricingDiscounts();
    expect(pendingQueries).toHaveLength(2);

    // The older read resolves first; it must not poison cached or clear secondRead's inFlight slot.
    pendingQueries[0].resolve([{ discounts: staleDiscounts }]);
    const firstResult = await firstRead;
    expect(firstResult.platform.percent).toBe(10);

    // A third read while secondRead is still pending should share secondRead instead of starting a 3rd query.
    const thirdRead = getPricingDiscounts();
    expect(pendingQueries).toHaveLength(2);

    pendingQueries[1].resolve([{ discounts: freshDiscounts }]);
    const [secondResult, thirdResult] = await Promise.all([secondRead, thirdRead]);
    expect(secondResult.platform.percent).toBe(45);
    expect(thirdResult.platform.percent).toBe(45);

    // Subsequent reads hit the fresh cache with no extra DB query.
    const cachedResult = await getPricingDiscounts();
    expect(cachedResult.platform.percent).toBe(45);
    expect(pendingQueries).toHaveLength(2);
  });
});
