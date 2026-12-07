import { getPricingDiscounts } from "@/lib/pricing-settings";

export const dynamic = "force-dynamic";

const publicHeaders = {
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept",
} as const;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: publicHeaders });
}

export async function GET() {
  try {
    return Response.json(await getPricingDiscounts(), { headers: publicHeaders });
  } catch {
    return Response.json(
      { error: "Harga belum tersedia. Coba lagi." },
      { status: 503, headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } },
    );
  }
}
