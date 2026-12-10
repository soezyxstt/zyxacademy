import "server-only";
import { db } from "@/db";
import { pricingSettings } from "@/db/schema";
import { eq } from "drizzle-orm";
import { DEFAULT_PRICING_DISCOUNTS, pricingDiscountsSchema, type PricingDiscounts } from "@/lib/pricing-discounts";

// Discounts are global read-mostly data polled by every marketing page.
// A short process cache plus in-flight dedupe keeps one database round-trip
// per TTL window; the admin save action invalidates it explicitly.
const TTL_MS = 30_000;

let cached: { value: PricingDiscounts; expiresAt: number } | null = null;
let inFlight: Promise<PricingDiscounts> | null = null;
let cacheGeneration = 0;

export function invalidatePricingDiscountsCache() {
  cacheGeneration += 1;
  cached = null;
  inFlight = null;
}

export async function getPricingDiscounts(): Promise<PricingDiscounts> {
  if (cached && cached.expiresAt > Date.now()) return structuredClone(cached.value);
  if (!inFlight) {
    const generation = cacheGeneration;
    const request = (async () => {
      const [row] = await db
        .select({ discounts: pricingSettings.discounts })
        .from(pricingSettings)
        .where(eq(pricingSettings.id, "default"))
        .limit(1);
      const value = pricingDiscountsSchema.parse(row?.discounts ?? DEFAULT_PRICING_DISCOUNTS);
      if (generation === cacheGeneration) {
        cached = { value, expiresAt: Date.now() + TTL_MS };
      }
      return value;
    })().finally(() => {
      if (inFlight === request) {
        inFlight = null;
      }
    });
    inFlight = request;
  }
  return structuredClone(await inFlight);
}
