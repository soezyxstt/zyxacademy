import { describe, expect, test, mock } from "bun:test";
import { readFileSync } from "node:fs";

mock.module("server-only", () => ({}));

const { parseAdminCourseSlug, getAdminCourseNavItems, isCourseSidebarItemActive } = await import("@/components/admin-sidebar");
const { getRouteTitle } = await import("@/components/mobile-navbar");
const routeTitle = (path: string) => getRouteTitle(path, undefined, (key) => key);
const adminMessages = JSON.parse(readFileSync("messages/id/admin.json", "utf8"));
const studentMessages = JSON.parse(readFileSync("messages/id/student.json", "utf8"));
const { getCourseNavContext } = await import("@/app/(admin)/admin/(academic)/courses/actions");

describe("Admin Course Workspace Navigation & Mobile Route Titles Contract", () => {
  describe("Pathname parsing contract (parseAdminCourseSlug)", () => {
    test("excludes /admin/courses root and returns null", () => {
      expect(parseAdminCourseSlug("/admin/courses")).toBeNull();
      expect(parseAdminCourseSlug("/admin/courses/")).toBeNull();
    });

    test("excludes non-course admin routes and returns null", () => {
      expect(parseAdminCourseSlug("/admin")).toBeNull();
      expect(parseAdminCourseSlug("/admin/blog")).toBeNull();
      expect(parseAdminCourseSlug("/admin/quizzes")).toBeNull();
      expect(parseAdminCourseSlug("/courses/kalkulus-1")).toBeNull();
      expect(parseAdminCourseSlug("/dashboard")).toBeNull();
    });

    test("captures nested course slug accurately", () => {
      expect(parseAdminCourseSlug("/admin/courses/kalkulus-1")).toBe("kalkulus-1");
      expect(parseAdminCourseSlug("/admin/courses/kalkulus-1/")).toBe("kalkulus-1");
      expect(parseAdminCourseSlug("/admin/courses/kalkulus-1/documents")).toBe("kalkulus-1");
      expect(parseAdminCourseSlug("/admin/courses/kalkulus-1/quizzes/new")).toBe("kalkulus-1");
      expect(parseAdminCourseSlug("/admin/courses/kalkulus-1/settings")).toBe("kalkulus-1");
    });

    test("handles URL-encoded slugs", () => {
      expect(parseAdminCourseSlug("/admin/courses/kalkulus%20dasar")).toBe("kalkulus dasar");
    });

    test("handles malformed percent encoding safely without throwing and returns null", () => {
      expect(parseAdminCourseSlug("/admin/courses/%E0%A4%A")).toBeNull();
      expect(parseAdminCourseSlug("/admin/courses/%")).toBeNull();
      expect(parseAdminCourseSlug("/admin/courses/%FF")).toBeNull();
      expect(parseAdminCourseSlug("/admin/courses/bad%segment/documents")).toBeNull();
    });
  });

  describe("Contextual course sidebar items contract (getAdminCourseNavItems)", () => {
    const slug = "kalkulus-1";
    const items = getAdminCourseNavItems(slug);

    test("returns exactly five course sections in the prescribed order", () => {
      expect(items).toHaveLength(5);
      expect(items.map((i) => i.id)).toEqual(["ringkasan", "siapkan", "tulis", "nilai", "pantau"]);
      expect(items.map((i) => i.label)).toEqual([
        "Ringkasan",
        "Siapkan",
        "Tulis",
        "Nilai",
        "Pantau",
      ]);
    });

    test("section landings point at the first child page of each section", () => {
      expect(items.map((i) => i.href)).toEqual([
        `/admin/courses/${slug}`,
        `/admin/courses/${slug}/bab`,
        `/admin/courses/${slug}/review`,
        `/admin/courses/${slug}/quizzes`,
        `/admin/courses/${slug}/results`,
      ]);
    });

    test("sections carry their child pages as activation paths", () => {
      const byId = new Map(items.map((item) => [item.id, item]));
      expect(byId.get("siapkan")?.paths).toEqual([
        `/admin/courses/${slug}/bab`,
        `/admin/courses/${slug}/documents`,
        `/admin/courses/${slug}/videos`,
      ]);
      expect(byId.get("tulis")?.paths).toEqual([
        `/admin/courses/${slug}/review`,
        `/admin/courses/${slug}/flashcards`,
      ]);
      expect(byId.get("nilai")?.paths).toEqual([
        `/admin/courses/${slug}/quizzes`,
        `/admin/courses/${slug}/tryouts`,
        `/admin/courses/${slug}/questions`,
        `/admin/courses/${slug}/analytics`,
      ]);
      expect(byId.get("pantau")?.paths).toEqual([
        `/admin/courses/${slug}/results`,
        `/admin/courses/${slug}/leaderboard`,
      ]);
    });

    test("marks only Ringkasan as exact: true to avoid greedy matching", () => {
      const ringkasanItem = items.find((i) => i.id === "ringkasan");
      expect(ringkasanItem?.exact).toBe(true);

      const otherItems = items.filter((i) => i.id !== "ringkasan");
      for (const item of otherItems) {
        expect(item.exact).toBeFalsy();
      }
    });

    test("resolves active state correctly across routes", () => {
      const isItemActive = isCourseSidebarItemActive;

      // Root course route: only Ringkasan is active
      const rootPath = `/admin/courses/${slug}`;
      expect(isItemActive(items[0], rootPath)).toBe(true);
      expect(items.slice(1).every((i) => !isItemActive(i, rootPath))).toBe(true);

      // Documents and videos routes activate the Siapkan section
      expect(isItemActive(items[1], `/admin/courses/${slug}/documents`)).toBe(true);
      expect(isItemActive(items[1], `/admin/courses/${slug}/videos`)).toBe(true);
      expect(isItemActive(items[1], `/admin/courses/${slug}/bab`)).toBe(true);
      expect(isItemActive(items[0], `/admin/courses/${slug}/videos`)).toBe(false);

      // Review route activates the Tulis section
      expect(isItemActive(items[2], `/admin/courses/${slug}/review`)).toBe(true);
      expect(isItemActive(items[2], `/admin/courses/${slug}/flashcards`)).toBe(true);

      // Analytics route activates the Nilai section, leaderboard activates Pantau
      expect(isItemActive(items[3], `/admin/courses/${slug}/analytics`)).toBe(true);
      expect(isItemActive(items[4], `/admin/courses/${slug}/leaderboard`)).toBe(true);

      // Quizzes nested route (/quizzes/new): Nilai is active, others not
      const newQuizPath = `/admin/courses/${slug}/quizzes/new`;
      expect(isItemActive(items[0], newQuizPath)).toBe(false);
      expect(isItemActive(items[3], newQuizPath)).toBe(true);

      // Settings lives in the sidebar footer, so no main section is active there
      const settingsPath = `/admin/courses/${slug}/settings`;
      expect(items.every((i) => !isItemActive(i, settingsPath))).toBe(true);

      // Encoded slugs and trailing slashes still resolve the active section
      const encodedItems = getAdminCourseNavItems("kalkulus 1");
      const encodedContent = encodedItems.find((i) => i.id === "siapkan")!;
      expect(encodedContent.href).toBe("/admin/courses/kalkulus%201/bab");
      expect(isItemActive(encodedContent, "/admin/courses/kalkulus%201/documents/")).toBe(true);
      expect(isItemActive(encodedItems[0], "/admin/courses/kalkulus%201/")).toBe(true);
    });
  });

  describe("Global navigation isolation contract", () => {
    test("contextual course navigation does not include pin or archive actions", () => {
      const items = getAdminCourseNavItems("kalkulus-1");
      // All items in course context are navigation links only; none carry pin/archive keys or actions
      for (const item of items) {
        expect((item as any).onPin).toBeUndefined();
        expect((item as any).onArchive).toBeUndefined();
      }
    });

    test("/admin/courses root maintains global navigation mode (parseAdminCourseSlug is null)", () => {
      const globalSlug = parseAdminCourseSlug("/admin/courses");
      expect(globalSlug).toBeNull();
    });
  });

  describe("Mobile route titles contract (getRouteTitle)", () => {
    test("Indonesian catalogs contain the route labels", () => {
      expect(adminMessages.routeTitles).toMatchObject({
        courses: "Mata kuliah", chapters: "Bab", documents: "Dokumen", videos: "Video",
        quizzes: "Kuis", tryouts: "Tryout", questions: "Soal", flashcards: "Flashcard",
        results: "Hasil", leaderboard: "Papan peringkat", analytics: "Insight kuis",
        review: "Review materi", settings: "Pengaturan", dashboard: "Panel admin",
        blog: "Kelola blog", schedules: "Jadwal umum", ops: "Monitor Ops",
      });
      expect(studentMessages.routeTitles.dashboard).toBe("Dashboard Siswa");
    });

    test("preserves global course title for /admin/courses root", () => {
      expect(routeTitle("/admin/courses")).toBe("admin.routeTitles.courses");
      expect(routeTitle("/admin/courses/")).toBe("admin.routeTitles.courses");
    });

    test("resolves mobile route titles for all twelve contextual course routes", () => {
      const slug = "aljabar-linear";
      expect(routeTitle(`/admin/courses/${slug}`)).toBe("admin.routeTitles.overview");
      expect(routeTitle(`/admin/courses/${slug}/`)).toBe("admin.routeTitles.overview");
      expect(routeTitle(`/admin/courses/${slug}/bab`)).toBe("admin.routeTitles.chapters");
      expect(routeTitle(`/admin/courses/${slug}/documents`)).toBe("admin.routeTitles.documents");
      expect(routeTitle(`/admin/courses/${slug}/videos`)).toBe("admin.routeTitles.videos");
      expect(routeTitle(`/admin/courses/${slug}/quizzes`)).toBe("admin.routeTitles.quizzes");
      expect(routeTitle(`/admin/courses/${slug}/quizzes/new`)).toBe("admin.routeTitles.quizzes");
      expect(routeTitle(`/admin/courses/${slug}/tryouts`)).toBe("admin.routeTitles.tryouts");
      expect(routeTitle(`/admin/courses/${slug}/questions`)).toBe("admin.routeTitles.questions");
      expect(routeTitle(`/admin/courses/${slug}/flashcards`)).toBe("admin.routeTitles.flashcards");
      expect(routeTitle(`/admin/courses/${slug}/results`)).toBe("admin.routeTitles.results");
      expect(routeTitle(`/admin/courses/${slug}/leaderboard`)).toBe("admin.routeTitles.leaderboard");
      expect(routeTitle(`/admin/courses/${slug}/analytics`)).toBe("admin.routeTitles.analytics");
      expect(routeTitle(`/admin/courses/${slug}/review`)).toBe("admin.routeTitles.review");
      expect(routeTitle(`/admin/courses/${slug}/settings`)).toBe("admin.routeTitles.settings");
    });

    test("preserves existing non-course admin and student route titles", () => {
      expect(routeTitle("/admin")).toBe("admin.routeTitles.dashboard");
      expect(routeTitle("/admin/blog")).toBe("admin.routeTitles.blog");
      expect(routeTitle("/admin/schedules")).toBe("admin.routeTitles.schedules");
      expect(routeTitle("/admin/questions")).toBe("admin.routeTitles.questions");
      expect(routeTitle("/admin/quizzes")).toBe("admin.routeTitles.quizzes");
      expect(routeTitle("/admin/ops")).toBe("admin.routeTitles.ops");
      expect(routeTitle("/dashboard")).toBe("routeTitles.dashboard");
    });
  });

  describe("Course lookup authorization and safety contract (getCourseNavContext)", () => {
    test("enforces admin authorization via assertAdmin()", async () => {
      // getCourseNavContext invokes assertAdmin() which accesses session headers.
      // Outside authenticated admin request context, it throws.
      expect(getCourseNavContext("kalkulus-1")).rejects.toThrow();
    });

    test("handles empty slug without bypass", async () => {
      // Calling with empty string also triggers assertAdmin guard first
      expect(getCourseNavContext("")).rejects.toThrow();
    });
  });
});
