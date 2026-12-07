import "server-only";

import { and, count, desc, eq, inArray, ne } from "drizzle-orm";
import { cache } from "react";
import { db } from "@/db";
import { relational } from "@/db/relational";
import { blogArticles } from "@/db/schema";
import { storage } from "@/lib/storage";
import type { Locale } from "@/lib/i18n/locale";
import { presentBlogArticle } from "./translations";
import {
  blogCategories,
  blogCategoryPreviewCount,
  blogFeaturedCount,
  blogPageSize,
  type BlogCategory,
  type PublicBlogCard,
} from "@/packages/native-parity/operations/public-contract";

const cardColumns = {
  id: true, slug: true, title: true, summary: true, status: true, category: true,
  thumbnailUrl: true, publishedAt: true, readMinutes: true, translations: true,
} as const;

export type MarketingBlogCard = Pick<typeof blogArticles.$inferSelect, Exclude<keyof typeof cardColumns, "translations">>;

export async function readMarketingBlogList(category: BlogCategory | null, page: number, staff: boolean, locale: Locale = "id") {
  const status = staff ? inArray(blogArticles.status, ["published", "draft"]) : eq(blogArticles.status, "published");
  const filter = (value: BlogCategory | null) => and(status, value ? eq(blogArticles.category, value) : undefined);
  const cards = (value: BlogCategory | null, limit: number, offset = 0) => relational(db).query.blogArticles.findMany({
    columns: cardColumns,
    where: filter(value),
    orderBy: [desc(blogArticles.publishedAt), desc(blogArticles.createdAt), desc(blogArticles.id)],
    limit,
    offset,
  });
  const [countRows, articles, sections] = await Promise.all([
    db.select({ total: count() }).from(blogArticles).where(filter(category)),
    category ? cards(category, blogPageSize, (page - 1) * blogPageSize) : cards(null, blogFeaturedCount),
    category ? [] : Promise.all(blogCategories.map(async ({ id }) => ({
      category: id,
      entries: await cards(id, blogFeaturedCount + blogCategoryPreviewCount),
    }))),
  ]);
  const featured = new Set(articles.map((article) => article.id));
  return {
    total: countRows[0]?.total ?? 0,
    articles: articles.map(row => presentBlogArticle(row, locale)),
    sections: sections.flatMap(({ category: value, entries }) => {
      const preview = entries.filter((article) => !featured.has(article.id)).slice(0, blogCategoryPreviewCount);
      return preview.length ? [{ category: value, entries: preview.map(row => presentBlogArticle(row, locale)) }] : [];
    }),
  };
}

export const readPublishedBlogArticle = cache(async (slug: string, locale: Locale = "id") => {
  const row = await relational(db).query.blogArticles.findFirst({
  columns: { ...cardColumns, content: true, updatedAt: true, tags: true },
  where: and(eq(blogArticles.slug, slug), eq(blogArticles.status, "published")),
  with: { author: { columns: { name: true } } },
  });
  return row ? presentBlogArticle(row, locale) : undefined;
});

export const readStaffBlogArticle = cache(async (slug: string, locale: Locale = "id") => {
  const row = await relational(db).query.blogArticles.findFirst({
  columns: { ...cardColumns, content: true, updatedAt: true, tags: true },
  where: eq(blogArticles.slug, slug),
  with: { author: { columns: { name: true } } },
  });
  return row ? presentBlogArticle(row, locale) : undefined;
});

export async function readRelatedPublishedBlogArticles(articleId: string, locale: Locale = "id") {
  const rows = await relational(db).query.blogArticles.findMany({
    columns: cardColumns,
    where: and(eq(blogArticles.status, "published"), ne(blogArticles.id, articleId)),
    orderBy: [desc(blogArticles.publishedAt)],
    limit: 5,
  });
  return rows.map(row => presentBlogArticle(row, locale));
}

export function projectPublicBlogCard(row: MarketingBlogCard): PublicBlogCard {
  return {
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    category: row.category,
    thumbnailUrl: row.thumbnailUrl?.startsWith("http") ? storage.getUrl(row.thumbnailUrl) : row.thumbnailUrl,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    readMinutes: row.readMinutes,
  };
}

export function resolvePublicBlogThumbnailUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  return value.startsWith("http") ? storage.getUrl(value) : value;
}

export type PublicBlogApiArticle = {
  slug: string;
  title: string;
  summary: string;
  category: MarketingBlogCard["category"];
  thumbnailUrl: string | null;
  publishedAt: string | null;
  updatedAt: string;
  readMinutes: number;
  tags: string[];
};

type PublicBlogApiRow = {
  slug: string;
  title: string;
  summary: string;
  category: MarketingBlogCard["category"];
  thumbnailUrl: string | null;
  publishedAt: Date | null;
  updatedAt: Date;
  readMinutes: number;
  tags?: string[] | null;
};

export function projectPublicBlogApiArticle(row: PublicBlogApiRow): PublicBlogApiArticle {
  return {
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    category: row.category,
    thumbnailUrl: resolvePublicBlogThumbnailUrl(row.thumbnailUrl),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
    readMinutes: row.readMinutes,
    tags: row.tags ?? [],
  };
}

export async function readAllPublishedBlogArticles(locale: Locale = "id") {
  const rows = await relational(db).query.blogArticles.findMany({
    columns: { ...cardColumns, updatedAt: true, tags: true },
    where: eq(blogArticles.status, "published"),
    orderBy: [desc(blogArticles.publishedAt), desc(blogArticles.createdAt), desc(blogArticles.id)],
  });
  return rows.map(row => presentBlogArticle(row, locale));
}

export async function readPublishedBlogSlugIndex() {
  const rows = await relational(db).query.blogArticles.findMany({
    columns: { slug: true, publishedAt: true, updatedAt: true },
    where: eq(blogArticles.status, "published"),
    orderBy: [desc(blogArticles.publishedAt), desc(blogArticles.createdAt), desc(blogArticles.id)],
  });
  return rows.map(row => ({
    slug: row.slug,
    updatedAt: row.updatedAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
  }));
}
