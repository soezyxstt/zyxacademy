import { describe, expect, test, mock } from "bun:test";
import { readFileSync } from "node:fs";

mock.module("server-only", () => ({}));

const { parseAdminCourseSlug, getAdminCourseNavItems, isCourseSidebarItemActive } = await import("@/components/admin-sidebar");
const { buildAdminCourseSidebarGroups, isAdminSubTabActive } = await import("@/components/navigation/admin/admin-nav-model");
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
  describe("Contextual course sidebar groups contract (buildAdminCourseSidebarGroups)", () => {
    const slug = "kalkulus-1";
    const groups = buildAdminCourseSidebarGroups({
      slug,
      overviewLabel: "Overview",
      groupLabels: { prepare: "Prepare", write: "Write", assess: "Assess", monitor: "Monitor" },
      labels: {
        bab: "Chapters",
        documents: "Documents",
        videos: "Videos",
        quizzes: "Quizzes",
        tryouts: "Tryouts",
        questions: "Questions",
        flashcards: "Flashcards",
        results: "Results",
        leaderboard: "Rank",
        analytics: "Quiz insights",
        review: "Review",
        settings: "Settings",
      },
    });

    test("returns an unlabeled overview group followed by four labeled groups", () => {
      expect(groups.map((group) => group.id)).toEqual([null, "prepare", "write", "assess", "monitor"]);
      expect(groups.map((group) => group.label)).toEqual([null, "Prepare", "Write", "Assess", "Monitor"]);
      expect(groups[0].items.map((item) => item.id)).toEqual(["overview"]);
      expect(groups[0].items[0].href).toBe(`/admin/courses/${slug}`);
      expect(groups[0].items[0].exact).toBe(true);
    });

    test("groups contain direct destinations in the prescribed order without settings", () => {
      expect(groups[1].items.map((item) => item.id)).toEqual(["bab", "documents", "videos"]);
      expect(groups[2].items.map((item) => item.id)).toEqual(["review", "flashcards"]);
      expect(groups[3].items.map((item) => item.id)).toEqual(["quizzes", "tryouts", "questions", "analytics"]);
      expect(groups[4].items.map((item) => item.id)).toEqual(["results", "leaderboard"]);
      const allItems = groups.flatMap((group) => group.items);
      expect(allItems.map((item) => item.id)).toEqual([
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
      expect(allItems.some((item) => item.id === "settings")).toBe(false);
      for (const item of allItems) {
        expect(item.icon).toBe(item.id);
      }
    });

    test("direct destinations resolve to their course routes", () => {
      const byId = new Map(groups.flatMap((group) => group.items).map((item) => [item.id, item]));
      expect(byId.get("bab")?.href).toBe(`/admin/courses/${slug}/bab`);
      expect(byId.get("documents")?.href).toBe(`/admin/courses/${slug}/documents`);
      expect(byId.get("videos")?.href).toBe(`/admin/courses/${slug}/videos`);
      expect(byId.get("review")?.href).toBe(`/admin/courses/${slug}/review`);
      expect(byId.get("flashcards")?.href).toBe(`/admin/courses/${slug}/flashcards`);
      expect(byId.get("analytics")?.href).toBe(`/admin/courses/${slug}/analytics`);
      expect(byId.get("leaderboard")?.href).toBe(`/admin/courses/${slug}/leaderboard`);
    });

    test("resolves active state by direct path matching", () => {
      const byId = new Map(groups.flatMap((group) => group.items).map((item) => [item.id, item]));
      const rootPath = `/admin/courses/${slug}`;
      expect(isAdminSubTabActive(byId.get("overview")!, rootPath)).toBe(true);
      expect([...byId.values()].filter((item) => item.id !== "overview").every((item) => !isAdminSubTabActive(item, rootPath))).toBe(true);

      expect(isAdminSubTabActive(byId.get("bab")!, `/admin/courses/${slug}/bab`)).toBe(true);
      expect(isAdminSubTabActive(byId.get("bab")!, `/admin/courses/${slug}/documents`)).toBe(false);
      expect(isAdminSubTabActive(byId.get("documents")!, `/admin/courses/${slug}/documents`)).toBe(true);
      expect(isAdminSubTabActive(byId.get("documents")!, `/admin/courses/${slug}/documents/mat-1`)).toBe(true);
      expect(isAdminSubTabActive(byId.get("videos")!, `/admin/courses/${slug}/videos`)).toBe(true);

      expect(isAdminSubTabActive(byId.get("review")!, `/admin/courses/${slug}/review`)).toBe(true);
      expect(isAdminSubTabActive(byId.get("review")!, `/admin/courses/${slug}/flashcards`)).toBe(false);
      expect(isAdminSubTabActive(byId.get("flashcards")!, `/admin/courses/${slug}/flashcards`)).toBe(true);

      expect(isAdminSubTabActive(byId.get("quizzes")!, `/admin/courses/${slug}/quizzes/new`)).toBe(true);
      expect(isAdminSubTabActive(byId.get("analytics")!, `/admin/courses/${slug}/analytics`)).toBe(true);
      expect(isAdminSubTabActive(byId.get("leaderboard")!, `/admin/courses/${slug}/results`)).toBe(false);
      expect(isAdminSubTabActive(byId.get("results")!, `/admin/courses/${slug}/results`)).toBe(true);

      const settingsPath = `/admin/courses/${slug}/settings`;
      expect([...byId.values()].every((item) => !isAdminSubTabActive(item, settingsPath))).toBe(true);
    });

    test("flattened getAdminCourseNavItems mirrors the grouped destinations", () => {
      const items = getAdminCourseNavItems(slug);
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
      expect(items[0].href).toBe(`/admin/courses/${slug}`);
      expect(items[0].exact).toBe(true);
      for (const item of items) {
        expect(item.icon).toBeDefined();
        expect(isCourseSidebarItemActive(item, item.href)).toBe(true);
      }
      expect(isCourseSidebarItemActive(items[0], `/admin/courses/${slug}/videos`)).toBe(false);

      const encodedItems = getAdminCourseNavItems("kalkulus 1");
      const encodedContent = encodedItems.find((item) => item.id === "documents")!;
      expect(encodedContent.href).toBe("/admin/courses/kalkulus%201/documents");
      expect(isCourseSidebarItemActive(encodedContent, "/admin/courses/kalkulus%201/documents/")).toBe(true);
      expect(isCourseSidebarItemActive(encodedItems[0], "/admin/courses/kalkulus%201/")).toBe(true);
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
