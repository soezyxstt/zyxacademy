import { afterAll, expect, mock, test } from "bun:test";
import type { CourseAccessResult } from "@/lib/student/course-access";
const courseId = "course",
  routeId = "old-pdf";
let user = true,
  enrolled = true,
  download = true,
  chapter = "chapter";
let attempts = 0;
const scope = () =>
  ({
    hasCourseAccess: enrolled,
    hasFullContentAccess: enrolled,
    tier: enrolled ? "enrolled" : "none",
    scopedChapterIds: enrolled ? ["chapter"] : [],
    capabilities: { canDownloadDiktat: download, canReadDiktat: enrolled },
    freeChapterIds: [],
  }) as unknown as CourseAccessResult;
const queries = { from: () => queries, leftJoin: () => queries, where: () => queries, limit: async () => [] };
const modules = [
  ["@/db", { db: { select: () => queries } }],
  ["next/headers", { headers: async () => new Headers() }],
  ["@/lib/auth", { auth: { api: { getSession: async () => (user ? { user: { id: "student" } } : null) } } }],
  ["@/lib/course-utils", { getCourse: async () => ({ id: courseId, canonicalId: courseId }) }],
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
const get = (q = "") =>
  GET(new Request("https://example.test/api/pdf" + q), {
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
