import {
  projectPublicBlogApiArticle,
  readPublishedBlogArticle,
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

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!slug || slug.length > 256 || /[/\\]/.test(slug)) {
    return Response.json({ error: "Not found" }, { status: 404, headers: publicHeaders });
  }
  try {
    const url = new URL(request.url);
    const locale = resolveLocale({
      explicitUrlLocale: url.searchParams.get("locale"),
      acceptLanguage: request.headers.get("accept-language"),
    });
    const article = await readPublishedBlogArticle(slug, locale);
    if (!article) {
      return Response.json({ error: "Not found" }, { status: 404, headers: publicHeaders });
    }
    return Response.json(
      {
        article: {
          ...projectPublicBlogApiArticle(article),
          content: article.content,
          author: article.author?.name ?? null,
        },
      },
      { headers: publicHeaders },
    );
  } catch {
    return Response.json({ error: "unavailable" }, { status: 503, headers: unavailableHeaders });
  }
}
