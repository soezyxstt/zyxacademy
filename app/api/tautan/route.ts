import { listPublicLinks } from "@/lib/public-links";
import { getAppLocale } from "@/lib/i18n/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ links: await listPublicLinks(await getAppLocale()) }, { headers: { "Cache-Control": "no-store" } });
}
