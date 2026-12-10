import { beforeEach, describe, expect, it, mock } from "bun:test";
import * as schema from "@/db/schema";

let articleRow: {
  id: string;
  title: string;
  babId: string | null;
  generationHash: string;
  version: number;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  chapterId: string | null;
  chapterTitle: string | null;
  chapterOrder: number | null;
} | null = null;
let dbQueries = 0;

mock.module("server-only", () => ({}));
mock.module("@/lib/admin/course-identity", () => ({
  resolveCourseIdentity: async () => ({
    canonicalId: "course-1",
    status: "active",
  }),
}));
mock.module("@/db", () => ({
  db: {
    select: () => ({
      from: (table: unknown) => ({
        innerJoin: () => ({
          leftJoin: () => ({
            where: () => ({
              limit: async () => {
                dbQueries += 1;
                if (table === schema.artikel && articleRow) return [articleRow];
                return [];
              },
            }),
          }),
        }),
      }),
    }),
  },
}));

const { GET } = await import("@/app/api/courses/[id]/material/[materialId]/cover.svg/route");

beforeEach(() => {
  dbQueries = 0;
  articleRow = {
    id: "mat-1",
    title: "Limit dan Kekontinuan",
    babId: "bab-1",
    generationHash: "hash-v1",
    version: 1,
    courseId: "course-1",
    courseCode: "MA1101",
    courseTitle: "Kalkulus I",
    chapterId: "bab-1",
    chapterTitle: "Bab 1 Limit",
    chapterOrder: 1,
  };
});

describe("material cover SVG route caching", () => {
  it("uses revalidating Cache-Control for unversioned and mismatched version requests", async () => {
    const unversioned = await GET(
      new Request("https://example.com/api/courses/ma1101/material/mat-unversioned/cover.svg"),
      { params: Promise.resolve({ id: "ma1101", materialId: "mat-unversioned" }) },
    );
    expect(unversioned.status).toBe(200);
    expect(unversioned.headers.get("Cache-Control")).toBe("public, max-age=86400, stale-while-revalidate=604800");
    expect(unversioned.headers.get("Cache-Control")).not.toContain("immutable");

    const mismatched = await GET(
      new Request("https://example.com/api/courses/ma1101/material/mat-mismatch/cover.svg?v=bogus-hash"),
      { params: Promise.resolve({ id: "ma1101", materialId: "mat-mismatch" }) },
    );
    expect(mismatched.status).toBe(200);
    expect(mismatched.headers.get("Cache-Control")).toBe("public, max-age=86400, stale-while-revalidate=604800");
    expect(mismatched.headers.get("Cache-Control")).not.toContain("immutable");
  });

  it("emits immutable Cache-Control only when ?v= or ?generationHash= matches current product version", async () => {
    const byHash = await GET(
      new Request("https://example.com/api/courses/ma1101/material/mat-match/cover.svg?v=hash-v1"),
      { params: Promise.resolve({ id: "ma1101", materialId: "mat-match" }) },
    );
    expect(byHash.status).toBe(200);
    expect(byHash.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");

    const byGenHash = await GET(
      new Request("https://example.com/api/courses/ma1101/material/mat-match/cover.svg?generationHash=hash-v1"),
      { params: Promise.resolve({ id: "ma1101", materialId: "mat-match" }) },
    );
    expect(byGenHash.status).toBe(200);
    expect(byGenHash.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    // Served from LRU on matching version token.
    expect(dbQueries).toBe(2);
  });

  it("bypasses stale LRU entries when a newer ?v= arrives after republish", async () => {
    const first = await GET(
      new Request("https://example.com/api/courses/ma1101/material/mat-republish/cover.svg?v=hash-v1"),
      { params: Promise.resolve({ id: "ma1101", materialId: "mat-republish" }) },
    );
    expect(first.status).toBe(200);
    expect(first.headers.get("ETag")).toContain("hash-v1-1");
    expect(first.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(dbQueries).toBe(2);

    // Republish updates hash and title within the 60s LRU window.
    articleRow = {
      ...articleRow!,
      title: "Turunan dan Aplikasinya",
      generationHash: "hash-v2",
      version: 2,
    };

    const second = await GET(
      new Request("https://example.com/api/courses/ma1101/material/mat-republish/cover.svg?v=hash-v2"),
      { params: Promise.resolve({ id: "ma1101", materialId: "mat-republish" }) },
    );
    expect(second.status).toBe(200);
    expect(dbQueries).toBe(4);
    expect(second.headers.get("ETag")).toContain("hash-v2-2");
    expect(second.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    const svg = await second.text();
    expect(svg).toContain("Turunan dan Aplikasinya");
  });
});
