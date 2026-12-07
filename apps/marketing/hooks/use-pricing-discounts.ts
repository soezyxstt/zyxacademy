"use client";

import { useEffect, useState } from "react";
import { DEFAULT_PRICING_DISCOUNTS, pricingDiscountsSchema, type PricingDiscounts } from "@zyx/lib/pricing-discounts";

function getPricingUrl(): string {
  const lms = process.env.NEXT_PUBLIC_LMS_URL?.replace(/\/+$/, "");
  return lms ? `${lms}/api/pricing` : "/api/pricing";
}

/**
 * Marketing pricing discounts come from the LMS origin. When the LMS is
 * unreachable at runtime, the static defaults keep prices visible instead of
 * an unavailable state.
 */
export function usePricingDiscounts() {
  const [settings, setSettings] = useState<PricingDiscounts | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    const update = () => setNow(new Date());
    update();
    const timer = setInterval(update, 1000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(getPricingUrl(), { headers: { Accept: "application/json" } });
        if (!response.ok) throw new Error("pricing unavailable");
        const parsed = pricingDiscountsSchema.safeParse(await response.json());
        if (!parsed.success) throw new Error("pricing invalid");
        if (!cancelled) {
          setSettings(parsed.data);
          setError(false);
        }
      } catch {
        if (!cancelled) {
          setSettings(DEFAULT_PRICING_DISCOUNTS);
          setError(false);
        }
      }
    };
    void load();
    const timer = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  return { settings: settings ?? undefined, now, error };
}
