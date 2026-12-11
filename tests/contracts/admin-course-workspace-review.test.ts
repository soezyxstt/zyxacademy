import { describe, expect, test, mock } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

mock.module("server-only", () => ({}));

const { parseAdminCourseSlug, getAdminCourseNavItems } = await import("@/components/admin-sidebar");
const { getRouteTitle } = await import("@/components/mobile-navbar");
const { matchesCourseIdentity } = await import("@/lib/admin/course-identity");
import type { ResolvedCourseIdentity } from "@/lib/admin/course-identity";

function source(path: string): string {
  return readFileSync(path, "utf8");
}

const courseReviewRoot = "app/(admin)/admin/(academic)/courses/[slug]/review";
const globalReviewRoot = "app/(admin)/admin/(academic)/materials/review";

describe("CP3B Admin Course Workspace Review Materi Contract", () => {
  describe("Route presence and server-side structure", () => {
    test("provides course-scoped entity review route with server-side identity resolution", () => {
      const pagePath = `${courseReviewRoot}/(index)/page.tsx`;
      expect(existsSync(pagePath)).toBe(true);

      const content = source(pagePath);
      expect(content).toContain("assertAdmin");
      expect(content).toContain("resolveCourseIdentity");
      expect(content).toContain("getCourseDetailData");
      expect(content).toContain("notFound()");
      expect(content).toContain("loadCourseReview(identity, locale)");
      expect(content).toContain("loadCourseReviewDetail");
      expect(content).toContain("CourseDetailHeader");
      expect(content).toContain("<CourseReviewWorkspace");
      expect(content).not.toContain("<MaterialWorkspace");
      expect(content).not.toContain("loadMaterialWorkspaceData");
    });

    test("legacy Idea Bundle detail route redirects into the entity review workspace", () => {
      const pagePath = `${courseReviewRoot}/idea/[bundleId]/page.tsx`;
      expect(existsSync(pagePath)).toBe(true);

      const content = source(pagePath);
      expect(content).toContain("assertAdmin");
      expect(content).toContain("resolveCourseIdentity");
      expect(content).toContain("resolveLegacyBundleReviewHref");
      expect(content).toContain("redirect(");
      expect(content).not.toContain("<MaterialWorkspace");
    });

    test("legacy Product Bundle detail route redirects into the entity review workspace", () => {
      const pagePath = `${courseReviewRoot}/product/[bundleId]/page.tsx`;
      expect(existsSync(pagePath)).toBe(true);

      const content = source(pagePath);
      expect(content).toContain("assertAdmin");
      expect(content).toContain("resolveCourseIdentity");
      expect(content).toContain("resolveLegacyBundleReviewHref");
      expect(content).toContain("redirect(");
      expect(content).not.toContain("<MaterialWorkspace");
    });
  });

  describe("Server-side course filtering contracts", () => {
    test("course review loader reads direct entities for the canonical course only", () => {
      const loader = source("lib/admin/course-review.ts");
      expect(loader).toContain("eq(ide.mataKuliahId, canonicalId)");
      expect(loader).toContain("eq(artikel.mataKuliahId, canonicalId)");
      expect(loader).toContain("eq(diktatMateri.mataKuliahId, canonicalId)");
      expect(loader).toContain("eq(setFlashcard.mataKuliahId, canonicalId)");
      expect(loader).toContain("eq(solutionCollections.courseId, canonicalId)");
      expect(loader).not.toContain("listIdeaBundleImports");
      expect(loader).not.toContain("listProductBundleImports");
    });

    test("course review loader surfaces pending legacy bundles for migration", () => {
      const loader = source("lib/admin/course-review.ts");
      expect(loader).toContain("PENDING_BUNDLE_STATUSES");
      expect(loader).toContain("inArray(imporBundle.courseId, identity.allIds)");
    });

    test("status actions re-verify ownership and reuse direct entity services", () => {
      const actions = source(`${courseReviewRoot}/actions.ts`);
      expect(actions).toContain("assertAdmin");
      expect(actions).toContain("loadCourseReviewDetail");
      expect(actions).toContain("setDirectIdeaStatus");
      expect(actions).toContain("setDirectArticleStatus");
      expect(actions).toContain("setDirectFlashcardStatus");
      expect(actions).toContain("migrateBundleDraftToDirect");
    });
  });

  describe("Wrong-course denial contract (matchesCourseIdentity)", () => {
    const mockIdentity: ResolvedCourseIdentity = {
      slug: "fisika-dasar-1",
      primaryId: "mk-fisika-1",
      canonicalId: "mk-fisika-1",
      legacyId: "legacy-fisika-1",
      title: "Fisika Dasar I",
      category: "Sains",
      description: "Pengantar ilmu fisika",
      status: "active",
      allIds: ["fisika-dasar-1", "mk-fisika-1", "legacy-fisika-1"],
    };

    test("accepts matching canonical, legacy, or slug courseId", () => {
      expect(matchesCourseIdentity("fisika-dasar-1", mockIdentity)).toBe(true);
      expect(matchesCourseIdentity("mk-fisika-1", mockIdentity)).toBe(true);
      expect(matchesCourseIdentity("legacy-fisika-1", mockIdentity)).toBe(true);
      expect(matchesCourseIdentity("MK-FISIKA-1", mockIdentity)).toBe(true);
    });

    test("rejects mismatched foreign courseId", () => {
      expect(matchesCourseIdentity("kalkulus-1", mockIdentity)).toBe(false);
      expect(matchesCourseIdentity("mk-kimia-1", mockIdentity)).toBe(false);
      expect(matchesCourseIdentity(null, mockIdentity)).toBe(false);
      expect(matchesCourseIdentity(undefined, mockIdentity)).toBe(false);
      expect(matchesCourseIdentity("", mockIdentity)).toBe(false);
    });
  });

  describe("Component course scoping", () => {
    test("CourseReviewWorkspace builds course-scoped item links from the slug prop", () => {
      const workspace = source("components/admin/course-review-workspace.tsx");
      expect(workspace).toContain("slug: string");
      expect(workspace).toContain("`/admin/courses/${encodeURIComponent(slug)}/review?${params.toString()}`");
      expect(workspace).toContain("kind: item.kind, item: item.id");
      expect(workspace).not.toContain("lockedCourse");
    });
  });

  describe("Global review route cleanup", () => {
    test("removes legacy global review redirect routes", () => {
      expect(existsSync(`${globalReviewRoot}/page.tsx`)).toBe(false);
      expect(existsSync(`${globalReviewRoot}/idea/[slug]/page.tsx`)).toBe(false);
      expect(existsSync(`${globalReviewRoot}/product/[slug]/page.tsx`)).toBe(false);
    });
  });

  describe("Sidebar and navbar integration", () => {
    test("sidebar navigation reaches Review Materi as a direct item", () => {
      const items = getAdminCourseNavItems("kalkulus-1");
      const reviewItem = items.find((item) => item.id === "review");
      expect(reviewItem).toBeDefined();
      expect(reviewItem?.href).toBe("/admin/courses/kalkulus-1/review");
      expect(items.map((item) => item.id)).toEqual([
        "overview",
        "bab",
        "documents",
        "videos",
        "review",
        "flashcards",
        "quizzes",
        "tryouts",
        "questions",
        "analytics",
        "results",
        "leaderboard",
      ]);
    });

    test("mobile navbar maps course review path to Review Materi title", () => {
      const title = getRouteTitle("/admin/courses/kalkulus-1/review", "admin", (key) => key);
      expect(title).toBe("admin.routeTitles.review");
      expect(JSON.parse(source("messages/id/admin.json")).routeTitles.review).toBe("Review materi");
    });

    test("pathname parsing captures course slug from review path", () => {
      expect(parseAdminCourseSlug("/admin/courses/kalkulus-1/review")).toBe("kalkulus-1");
      expect(parseAdminCourseSlug("/admin/courses/kalkulus-1/review/idea/bundle-123")).toBe("kalkulus-1");
      expect(parseAdminCourseSlug("/admin/courses/kalkulus-1/review/product/bundle-456")).toBe("kalkulus-1");
    });
  });
});
