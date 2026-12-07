import { expect, mock, test } from "bun:test";
let failing = false;
const fixture = {
  platform: { percent: 25, startsOn: "2026-09-12", endsOn: "2026-10-31" },
  tutorial: { percent: 10, startsOn: "2026-09-12", endsOn: "2026-10-31" },
};
mock.module("@/lib/pricing-settings", () => ({
  getPricingDiscounts: async () => {
    if (failing) throw new Error("fixture pricing failure");
    return fixture;
  },
}));
const { GET } = await import("@/app/api/pricing/route");

test("pricing route returns discounts as publicly cacheable CORS JSON", async () => {
  failing = false;
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=3600");
  expect(response.headers.get("access-control-allow-origin")).toBe("*");
  expect(await response.json()).toEqual(fixture);
});

test("pricing route returns 503 when pricing settings fail", async () => {
  failing = true;
  try {
    const response = await GET();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Harga belum tersedia. Coba lagi." });
  } finally {
    failing = false;
  }
});
