import { describe, expect, mock, test } from "bun:test";

mock.module("server-only", () => ({}));
mock.module("@/db", () => ({ db: {} }));
mock.module("@/db/relational", () => ({
  relational: () => ({
    query: {
      blogArticles: {
        findMany: async () => [],
        findFirst: async () => undefined,
      },
    },
  }),
}));
mock.module("@/lib/storage", () => ({
  storage: { getUrl: (value: string) => `https://cdn.test/${value}` },
}));

const realRepository = await import("@/lib/blog/marketing-repository");

test("public blog projection resolves stored thumbnails and serializes dates", () => {
  const row = {
    slug: "one",
    title: "One",
    summary: "Summary",
    category: "tips_kuliah" as const,
    thumbnailUrl: "https://storage.test/one.png",
    publishedAt: new Date("2026-01-03T00:00:00.000Z"),
    updatedAt: new Date("2026-01-04T00:00:00.000Z"),
    readMinutes: 3,
    tags: null,
  };
  expect(realRepository.projectPublicBlogApiArticle(row)).toEqual({
    slug: "one",
    title: "One",
    summary: "Summary",
    category: "tips_kuliah",
    thumbnailUrl: "https://cdn.test/https://storage.test/one.png",
    publishedAt: "2026-01-03T00:00:00.000Z",
    updatedAt: "2026-01-04T00:00:00.000Z",
    readMinutes: 3,
    tags: [],
  });
  expect(realRepository.resolvePublicBlogThumbnailUrl(null)).toBeNull();
  expect(realRepository.resolvePublicBlogThumbnailUrl("/local.png")).toBe("/local.png");
});

const publishedAt = new Date("2026-01-03T00:00:00.000Z");
const updatedAt = new Date("2026-01-04T00:00:00.000Z");
const rows = [
  {
    slug: "published-one",
    title: "Published One",
    summary: "Summary one",
    category: "tips_kuliah" as const,
    thumbnailUrl: "/blog/one.png",
    publishedAt,
    updatedAt,
    readMinutes: 4,
    tags: ["kalkulus"],
    content: "Body one",
    author: { name: "Tutor One" },
  },
];
const seenLocales: string[] = [];
let failReads = false;

mock.module("@/lib/blog/marketing-repository", () => ({
  ...realRepository,
  readAllPublishedBlogArticles: async (locale: string) => {
    seenLocales.push(locale);
    if (failReads) throw new Error("fixture read failure");
    return rows;
  },
  readPublishedBlogSlugIndex: async () => {
    if (failReads) throw new Error("fixture read failure");
    return rows.map((row) => ({
      slug: row.slug,
      updatedAt: row.updatedAt.toISOString(),
      publishedAt: row.publishedAt.toISOString(),
    }));
  },
  readPublishedBlogArticle: async (slug: string, locale: string) => {
    seenLocales.push(locale);
    if (failReads) throw new Error("fixture read failure");
    return rows.find((row) => row.slug === slug);
  },
}));

const { GET: list } = await import("@/app/api/public/blog/route");
const { GET: detail } = await import("@/app/api/public/blog/[slug]/route");

describe("public blog API", () => {
  test("lists published articles with public cache and CORS headers", async () => {
    const response = await list(new Request("https://app-staging.zyxacademy.com/api/public/blog"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=3600");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(await response.json()).toEqual({
      articles: [{
        slug: "published-one",
        title: "Published One",
        summary: "Summary one",
        category: "tips_kuliah",
        thumbnailUrl: "/blog/one.png",
        publishedAt: "2026-01-03T00:00:00.000Z",
        updatedAt: "2026-01-04T00:00:00.000Z",
        readMinutes: 4,
        tags: ["kalkulus"],
      }],
    });
    expect(seenLocales.at(-1)).toBe("id");
  });

  test("honors the locale query for article text and the slugsOnly index", async () => {
    const localized = await list(new Request("https://app-staging.zyxacademy.com/api/public/blog?locale=en"));
    expect(localized.status).toBe(200);
    expect(seenLocales.at(-1)).toBe("en");

    const index = await list(new Request("https://app-staging.zyxacademy.com/api/public/blog?slugsOnly=1"));
    expect(index.status).toBe(200);
    expect(await index.json()).toEqual({
      articles: [{
        slug: "published-one",
        updatedAt: "2026-01-04T00:00:00.000Z",
        publishedAt: "2026-01-03T00:00:00.000Z",
      }],
    });
  });

  test("returns one published article with content and author, and 404 for missing slugs", async () => {
    const found = await detail(
      new Request("https://app-staging.zyxacademy.com/api/public/blog/published-one"),
      { params: Promise.resolve({ slug: "published-one" }) },
    );
    expect(found.status).toBe(200);
    expect(found.headers.get("cache-control")).toBe("public, s-maxage=300, stale-while-revalidate=3600");
    const body = await found.json();
    expect(body.article.content).toBe("Body one");
    expect(body.article.author).toBe("Tutor One");
    expect(body.article.slug).toBe("published-one");

    const missing = await detail(
      new Request("https://app-staging.zyxacademy.com/api/public/blog/missing"),
      { params: Promise.resolve({ slug: "missing" }) },
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Not found" });
  });

  test("returns 503 without leaking internal errors when reads fail", async () => {
    failReads = true;
    try {
      const response = await list(new Request("https://app-staging.zyxacademy.com/api/public/blog"));
      expect(response.status).toBe(503);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(await response.json()).toEqual({ error: "unavailable" });
    } finally {
      failReads = false;
    }
  });
});
