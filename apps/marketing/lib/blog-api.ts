import "server-only";

export type MarketingBlogArticle = {
  id?: string;
  slug: string;
  title: string;
  summary: string | null;
  category: string | null;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  readMinutes: number;
  content?: string;
  tags?: string[] | null;
  author: string | null;
  authorName?: string | null;
  updatedAt?: string | null;
  status?: string | null;
};

type BlogListResponse = {
  articles?: unknown[];
  total?: number;
  sections?: Array<{ category: string; entries?: unknown[] }>;
};

function getLmsUrl(): string {
  return (process.env.NEXT_PUBLIC_LMS_URL || process.env.NEXT_PUBLIC_APP_URL || "https://app.zyxacademy.com").replace(/\/+$/, "");
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function resolveThumbnail(value: unknown): string | null {
  const url = asString(value);
  if (!url) return null;
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  if (url.startsWith("/")) return `${getLmsUrl()}${url}`;
  return url;
}

function normalizeAuthor(raw: Record<string, unknown>): string | null {
  if (typeof raw.author === "string") return raw.author;
  if (raw.author && typeof raw.author === "object") {
    const name = (raw.author as Record<string, unknown>).name;
    if (typeof name === "string") return name;
  }
  if (typeof raw.authorName === "string") return raw.authorName;
  return null;
}

function normalizeArticle(value: unknown): MarketingBlogArticle | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const slug = asString(row.slug);
  const title = asString(row.title);
  if (!slug || !title) return null;
  const publishedAt = row.publishedAt instanceof Date ? row.publishedAt.toISOString() : asString(row.publishedAt);
  const updatedAt = row.updatedAt instanceof Date ? row.updatedAt.toISOString() : asString(row.updatedAt);
  return {
    id: asString(row.id) ?? slug,
    slug,
    title,
    summary: asString(row.summary),
    category: asString(row.category),
    thumbnailUrl: resolveThumbnail(row.thumbnailUrl),
    publishedAt,
    readMinutes: typeof row.readMinutes === "number" && row.readMinutes > 0 ? row.readMinutes : 1,
    content: asString(row.content) ?? undefined,
    tags: Array.isArray(row.tags) ? row.tags.filter((tag): tag is string => typeof tag === "string") : null,
    author: normalizeAuthor(row),
    updatedAt,
    status: asString(row.status),
  };
}

async function fetchJson(url: string, locale?: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: { Accept: "application/json", ...(locale ? { "Accept-Language": locale } : {}) },
    next: { revalidate: 300 },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`blog request failed: ${response.status}`);
  return response.json();
}

export async function fetchBlogArticles(locale?: string): Promise<{ articles: MarketingBlogArticle[]; total: number }> {
  try {
    const query = locale ? `?locale=${encodeURIComponent(locale)}` : "";
    const data = (await fetchJson(`${getLmsUrl()}/api/public/blog${query}`, locale)) as BlogListResponse | null;
    if (!data || !Array.isArray(data.articles)) return { articles: [], total: 0 };
    const articles = data.articles.map(normalizeArticle).filter((article): article is MarketingBlogArticle => article !== null);
    return { articles, total: typeof data.total === "number" ? data.total : articles.length };
  } catch {
    return { articles: [], total: 0 };
  }
}

export async function fetchBlogArticle(slug: string, locale?: string): Promise<{ article: MarketingBlogArticle; related: MarketingBlogArticle[] } | null> {
  try {
    const query = locale ? `?locale=${encodeURIComponent(locale)}` : "";
    const data = (await fetchJson(`${getLmsUrl()}/api/public/blog/${encodeURIComponent(slug)}${query}`, locale)) as
      | { article?: unknown; related?: unknown[] }
      | null;
    if (!data) return null;
    const article = normalizeArticle(data.article);
    if (!article) return null;
    const related = Array.isArray(data.related)
      ? data.related.map(normalizeArticle).filter((item): item is MarketingBlogArticle => item !== null)
      : [];
    if (related.length > 0) return { article, related };
    const { articles } = await fetchBlogArticles(locale);
    return { article, related: articles.filter((item) => item.slug !== article.slug).slice(0, 5) };
  } catch {
    return null;
  }
}

export async function fetchBlogSlugs(): Promise<Array<{ slug: string; publishedAt: string | null; updatedAt: string | null }>> {
  try {
    const data = await fetchJson(`${getLmsUrl()}/api/public/blog?slugsOnly=1`);
    if (!data) return [];
    const rows: unknown[] = Array.isArray(data)
      ? data
      : Array.isArray((data as BlogListResponse).articles)
        ? ((data as BlogListResponse).articles as unknown[])
        : Array.isArray((data as { slugs?: unknown }).slugs)
          ? ((data as { slugs: unknown[] }).slugs as unknown[])
          : [];
    return rows.flatMap((row) => {
      if (typeof row === "string") return [{ slug: row, publishedAt: null, updatedAt: null }];
      if (!row || typeof row !== "object") return [];
      // The slugsOnly index rows carry slug and dates but no title, so they
      // cannot reuse normalizeArticle, which requires a title.
      const fields = row as Record<string, unknown>;
      const slug = asString(fields.slug);
      if (!slug) return [];
      const publishedAt = asString(fields.publishedAt);
      return [{ slug, publishedAt, updatedAt: asString(fields.updatedAt) ?? publishedAt }];
    });
  } catch {
    return [];
  }
}
