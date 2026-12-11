import {
  projectPublicBlogApiArticle,
  readAllPublishedBlogArticles,
  readPublishedBlogSlugIndex,
} from "@/lib/blog/marketing-repository";
import { resolveLocale } from "@/lib/i18n/locale";

export const dynamic = "force-dynamic";

const publicHeaders = {
  "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Accept-Language",
  Vary: "Accept-Language",
} as const;

const unavailableHeaders = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
} as const;

export function OPTIONS() {
  return new Response(null, { status: 204, headers: publicHeaders });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  try {
    if (searchParams.get("slugsOnly") === "1") {
      return Response.json({ articles: await readPublishedBlogSlugIndex() }, { headers: publicHeaders });
    }
    const locale = resolveLocale({
      explicitUrlLocale: searchParams.get("locale"),
      acceptLanguage: request.headers.get("accept-language"),
    });
    const articles = await readAllPublishedBlogArticles(locale);
    return Response.json(
      { articles: articles.map(projectPublicBlogApiArticle) },
      { headers: publicHeaders },
    );
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers: unavailableHeaders });
  }
}
