import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { db } from "@/db";
import { blogArticles } from "@/db/schema";
import { eq } from "drizzle-orm";
import { PUBLIC_LOCALE_ROUTES, localizedPublicPath } from "@/lib/public-locale-routes";
import { getSiteBaseUrl } from "@/lib/site";

export const revalidate = 86400;

function routePriority(path: string): number {
  switch (path) {
    case "/":
      return 1;
    case "/plans":
      return 0.9;
    case "/blog":
      return 0.85;
    case "/about":
    case "/testimonial":
      return 0.75;
    case "/download":
      return 0.6;
    case "/privacy":
    case "/terms":
      return 0.3;
    default:
      return 0.7;
  }
}

function routeChangeFrequency(path: string): "daily" | "weekly" | "monthly" {
  if (path === "/" || path === "/blog") return "daily";
  if (path === "/privacy" || path === "/terms") return "monthly";
  return "weekly";
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Cloud Run builds offline from staging. Read published slugs at request time.
  if (process.env.ZYX_CLOUD_RUN === "1") await connection();
  const baseUrl = getSiteBaseUrl();

  const indexableStaticPaths = PUBLIC_LOCALE_ROUTES.filter(
    (path) => !path.startsWith("/demo"),
  );
  const staticEntries: MetadataRoute.Sitemap = indexableStaticPaths.flatMap((path) => {
    const idPath = localizedPublicPath("id", path);
    const enPath = localizedPublicPath("en", path);
    if (!idPath || !enPath) return [];
    const priority = routePriority(path);
    const changeFrequency = routeChangeFrequency(path);
    const idUrl = `${baseUrl}${idPath}`;
    const enUrl = `${baseUrl}${enPath}`;
    const alternates = {
      languages: {
        id: idUrl,
        en: enUrl,
        "x-default": idUrl,
      },
    };
    return [idUrl, enUrl].map((url) => ({
      url,
      changeFrequency,
      priority,
      alternates,
    }));
  });

  // Article bodies are authored and remain available at their existing URLs.
  // They have no English alternate until an actual translation is published.
  const articles = await db
    .select({
      slug: blogArticles.slug,
      publishedAt: blogArticles.publishedAt,
      updatedAt: blogArticles.updatedAt,
    })
    .from(blogArticles)
    .where(eq(blogArticles.status, "published"));

  const articleEntries: MetadataRoute.Sitemap = articles.map((article) => {
    const modified = article.updatedAt ?? article.publishedAt;
    return {
      url: `${baseUrl}/blog/${article.slug}`,
      lastModified: modified ? new Date(modified) : undefined,
      changeFrequency: "monthly",
      priority: 0.8,
    };
  });

  return [
    ...staticEntries,
    ...articleEntries,
  ];
}
