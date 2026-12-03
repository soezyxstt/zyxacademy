import { afterAll, expect, mock, test } from "bun:test";
import { diktatMateri, diktats } from "@/db/schema";
import type { Locale } from "@/lib/i18n/locale";
import type { CourseAccessResult } from "@/lib/student/course-access";
const courseId = "course",
  routeId = "old-pdf";
let user = true,
  enrolled = true,
  download = true,
  chapter = "chapter";
let attempts = 0;
let publishedPdf = false;
let legacyPdf = false;
let accountLocale: Locale | null = null;
let englishEditionAvailable = true;
const scope = () =>
  ({
    hasCourseAccess: enrolled,
    hasFullContentAccess: enrolled,
    tier: enrolled ? "enrolled" : "none",
    scopedChapterIds: enrolled ? ["chapter"] : [],
    capabilities: { canDownloadDiktat: download, canReadDiktat: enrolled },
    freeChapterIds: [],
  }) as unknown as CourseAccessResult;
const queries = {
  from: (table: unknown) => {
    const query = {
      leftJoin: () => query,
      where: () => query,
      limit: async () => {
        if (table === diktatMateri && publishedPdf) return [{
          fileKey: "materials/diktat.pdf", title: "Diktat", version: 2, generationHash: "fixture", chapterId: "chapter",
        }];
        if (table === diktats && legacyPdf) return [{
          fileUrl: "materials/legacy.pdf", title: "Legacy Diktat", courseId, chapterIds: ["chapter"],
        }];
        return [];
      },
    };
    return query;
  },
};
const modules = [
  ["@/db", { db: { select: () => queries } }],
  ["@/lib/auth", { auth: { api: { getSession: async () => (user ? { user: { id: "student" } } : null) } } }],
  ["@/lib/course-utils", { getCourse: async () => ({ id: courseId, canonicalId: courseId }) }],
  ["@/lib/i18n/preferences", { getUserLocalePreference: async () => accountLocale }],
  ["@/lib/storage", { storage: { download: async () => new TextEncoder().encode("Indonesian PDF") } }],
  ["@/lib/student/diktat-english-pdf", {
    readPublishedEnglishDiktatPdf: async () => englishEditionAvailable
      ? { title: "Diktat", bytes: new TextEncoder().encode("English PDF") }
      : null,
  }],
  [
    "@/lib/authoring/chapter-migration-aliases",
    {
      resolveChapterReadingAlias: async (
        _c: string,
        _r: string,
        allowed: (v: { kind: "diktat"; chapterId: string; legacyChapterId: null }) => boolean,
      ) => {
        attempts++;
        return allowed({ kind: "diktat", chapterId: chapter, legacyChapterId: null }) ? "new:v2" : null;
      },
    },
  ],
] as const;
const originals = new Map<string, unknown>();
for (const [name, m] of modules) {
  originals.set(name, { ...(await import(name)) });
  mock.module(name, () => m);
}
const access = { ...(await import("@/lib/student/course-access")) };
mock.module("@/lib/student/course-access", () => ({ ...access, resolveCourseAccess: async () => scope() }));
afterAll(() => {
  for (const [name, previous] of originals) mock.module(name, () => previous);
  mock.module("@/lib/student/course-access", () => access);
});
const { GET } = await import("@/app/api/courses/[id]/diktats/[diktatId]/pdf/route");
const get = (q = "", headers?: HeadersInit) =>
  GET(new Request("https://example.test/api/pdf" + q, { headers }), {
    params: Promise.resolve({ id: courseId, diktatId: routeId }),
  });
test("Diktat historical redirect preserves download only when allowed, ignores asset/grant queries, never sends bytes", async () => {
  user = false;
  expect((await get()).status).toBe(401);
  expect(attempts).toBe(0);
  user = true;
  const unknown = await get("?signature=opaque");
  expect(unknown.status).toBe(404);
  expect(attempts).toBe(0);
  download = false;
  expect((await get("?download=1")).status).toBe(404);
  download = true;
  enrolled = false;
  expect((await get()).status).toBe(404);
  enrolled = true;
  chapter = "chapter";
  const approved = await get("?download=1");
  expect(approved.status).toBe(307);
  expect(approved.headers.get("location")).toBe("/api/courses/course/diktats/new%3Av2/pdf?download=1");
  expect(approved.headers.get("cache-control")).toBe("private, no-store");
  expect(await approved.text()).toBe("");
});

test("Diktat historical redirects preserve the requested PDF language", async () => {
  const target = "/api/courses/course/diktats/new%3Av2/pdf";
  for (const [query, expected] of [
    ["", ""],
    ["?download=0", ""],
    ["?language=id", "?language=id"],
    ["?download=0&language=en", "?language=en"],
    ["?download=1", "?download=1"],
    ["?language=id&download=1", "?download=1&language=id"],
    ["?language=en&download=1", "?download=1&language=en"],
  ]) {
    const response = await get(query);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(target + expected);
  }
});

test("explicit English keeps an exact legacy Diktat bound to its edition", async () => {
  legacyPdf = true;
  const aliasLookups = attempts;
  try {
    const response = await get("?language=en");
    expect(response.status).toBe(404);
    expect(response.headers.get("location")).toBeNull();
    expect(await response.json()).toEqual({ error: "DIKTAT_PDF_NOT_FOUND" });
    expect(await (await get("?language=id")).text()).toBe("Indonesian PDF");
    expect(attempts).toBe(aliasLookups);
  } finally {
    legacyPdf = false;
  }
});

test("published PDF reads resolve locale from a direct request", async () => {
  publishedPdf = true;
  try {
    expect(await (await get()).text()).toBe("Indonesian PDF");
    expect(await (await get("", { cookie: "zyx_locale=en" })).text()).toBe("English PDF");
    accountLocale = "en";
    expect(await (await get("", { cookie: "zyx_locale=id" })).text()).toBe("English PDF");
    expect(await (await get("?language=id&download=1")).text()).toBe("Indonesian PDF");
    englishEditionAvailable = false;
    expect(await (await get()).text()).toBe("Indonesian PDF");
    expect((await get("?language=en")).status).toBe(404);
  } finally {
    publishedPdf = false;
    accountLocale = null;
    englishEditionAvailable = true;
  }
});
