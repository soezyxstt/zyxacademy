import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

function readSource(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), "utf8");
}

describe("student course Suspense boundary and tailored skeleton contracts", () => {
  it("provides tailored loading boundaries for every student course subroute", () => {
    const courseLoadingFiles = [
      "app/(student)/courses/(index)/loading.tsx",
      "app/(student)/courses/[id]/(index)/loading.tsx",
      "app/(student)/courses/[id]/material/(index)/loading.tsx",
      "app/(student)/courses/[id]/material/[materialId]/loading.tsx",
      "app/(student)/courses/[id]/video/loading.tsx",
      "app/(student)/courses/[id]/concept/[slug]/loading.tsx",
      "app/(student)/courses/[id]/path/loading.tsx",
      "app/(student)/courses/[id]/live/loading.tsx",
      "app/(student)/courses/[id]/quiz/(index)/loading.tsx",
      "app/(student)/courses/[id]/quiz/[quizId]/(index)/loading.tsx",
      "app/(student)/courses/[id]/quiz/[quizId]/summary/[attemptId]/loading.tsx",
      "app/(student)/courses/[id]/tryout/(index)/loading.tsx",
      "app/(student)/courses/[id]/tryout/[tryoutId]/loading.tsx",
      "app/(student)/courses/[id]/flashcard/loading.tsx",
      "app/(student)/courses/[id]/playground/loading.tsx",
      "app/(student)/courses/[id]/my-results/(index)/loading.tsx",
      "app/(student)/courses/[id]/my-results/[submissionId]/(index)/loading.tsx",
      "app/(student)/courses/[id]/my-results/[submissionId]/summary/loading.tsx",
      "app/(student)/courses/[id]/solutions/[collectionId]/loading.tsx",
      "app/(student)/courses/[id]/mastery/loading.tsx",
      "app/(student)/courses/[id]/progress/loading.tsx",
      "app/(student)/courses/[id]/leaderboard/loading.tsx",
      "app/(student)/courses/[id]/discussions/loading.tsx",
      "app/(student)/courses/tutorial-pka/(index)/loading.tsx",
      "app/(student)/courses/tutorial-pka/daftar/loading.tsx",
      "app/(student)/courses/tutorial-pka/jadwal/loading.tsx",
      "app/(student)/courses/tutorial-pka/laporan/loading.tsx",
      "app/(student)/courses/tutorial-pka/material/(index)/loading.tsx",
      "app/(student)/courses/tutorial-pka/material/[materialId]/loading.tsx",
      "app/(student)/courses/tutorial-pka/simulasi/(index)/loading.tsx",
      "app/(student)/courses/tutorial-pka/simulasi/[subject]/[stage]/loading.tsx",
    ];

    for (const file of courseLoadingFiles) {
      expect(existsSync(join(ROOT, file))).toBe(true);
    }
  });

  it("keeps CoursePageShell outside Suspense and uses tailored skeletons on every course sub-page", () => {
    const pageContracts: Array<{
      path: string;
      skeleton: string;
    }> = [
      {
        path: "app/(student)/courses/[id]/(index)/page.tsx",
        skeleton: "CourseOverviewPrimaryActionsSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/material/(index)/page.tsx",
        skeleton: "CourseMaterialListSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/progress/page.tsx",
        skeleton: "CourseProgressContentSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/mastery/page.tsx",
        skeleton: "CourseMasteryContentSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/quiz/(index)/page.tsx",
        skeleton: "CourseQuizListSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/tryout/(index)/page.tsx",
        skeleton: "CourseTryoutListSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/flashcard/page.tsx",
        skeleton: "CourseFlashcardSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/video/page.tsx",
        skeleton: "CourseVideoListSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/leaderboard/page.tsx",
        skeleton: "CourseLeaderboardContentSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/my-results/(index)/page.tsx",
        skeleton: "CourseMyResultsListSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/path/page.tsx",
        skeleton: "CourseStudyPathSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/concept/[slug]/page.tsx",
        skeleton: "CourseConceptExplorerSkeleton",
      },
    ];

    for (const { path, skeleton } of pageContracts) {
      const src = readSource(path);
      const sharedViews: Record<string, [string, string]> = {
        "app/(student)/courses/[id]/(index)/page.tsx": ["StudentCourseOverviewView", "student-course-overview-view"],
        "app/(student)/courses/[id]/material/(index)/page.tsx": ["StudentDocumentsView", "student-documents-view"],
        "app/(student)/courses/[id]/quiz/(index)/page.tsx": ["StudentQuizListView", "student-quiz-list-view"],
        "app/(student)/courses/[id]/tryout/(index)/page.tsx": ["StudentTryoutsView", "student-tryouts-view"],
        "app/(student)/courses/[id]/flashcard/page.tsx": ["StudentFlashcardsView", "student-flashcards-view"],
      };
      const shared = sharedViews[path];
      if (shared) expect(readSource(`components/course/${shared[1]}.tsx`)).toContain("<CoursePageShell");
      const shellTag = shared ? `<${shared[0]}` : "<CoursePageShell";
      expect(src).toContain(shellTag);
      expect(src).toContain("<Suspense");
      expect(src).toContain(skeleton);

      // Ensure CoursePageShell opens before the Suspense boundary in the page JSX
      const shellIndex = src.indexOf(shellTag);
      const suspenseIndex = src.lastIndexOf("<Suspense");
      expect(shellIndex).toBeGreaterThan(-1);
      expect(suspenseIndex).toBeGreaterThan(shellIndex);
    }
  });

  it("uses server-safe tab styles for the document loading strip", () => {
    const primitives = readSource("components/course/skeletons/primitives.tsx");
    const styles = readSource("components/ui/tab-styles.ts");
    expect(primitives).toContain('from "@/components/ui/tab-styles"');
    expect(primitives).toContain("tabListStickyBarClassName");
    expect(styles).not.toContain('"use client"');
    expect(styles).toContain("export const tabListClassName");
    expect(styles).toContain("export const tabListStickyBarClassName");
  });

  it("keeps tailored course skeletons pure and announces loading once via primitives", () => {
    const skeletonFiles = [
      "components/course/skeletons/primitives.tsx",
      "components/course/skeletons/core-content.tsx",
      "components/course/skeletons/assessments.tsx",
      "components/course/skeletons/tutorial-pka.tsx",
    ];

    for (const file of skeletonFiles) {
      const src = readSource(file);
      expect(src).not.toContain("lucide-react");
      expect(src).not.toContain("style={{");
      expect(src).not.toContain("\u2014");
      expect(src).not.toContain("\u2013");
    }

    const primitives = readSource("components/course/skeletons/primitives.tsx");
    expect(primitives).toContain('role="status"');
    expect(primitives).toContain('aria-hidden="true"');
    expect(primitives).toContain("status.loading");
  });

  it("streams MaterialDetailPage content inside Suspense with MaterialReaderContentSkeleton", () => {
    const readerPage = readSource("app/(student)/courses/[id]/material/[materialId]/page.tsx");
    expect(readerPage).toContain("MaterialReaderContentSkeleton");
    expect(readerPage).toContain("<Suspense");
    expect(readerPage).toContain("<MaterialDetailContent");
  });

  it("keeps static headers real in student top-level loading boundaries", () => {
    const scheduleLoading = readSource("app/(student)/dashboard/schedule/loading.tsx");
    expect(scheduleLoading).toContain("<PageHeader");
    expect(scheduleLoading).toContain('messageKey="schedule.title"');
    expect(scheduleLoading).toContain("<ScheduleCalendarSkeleton />");

    const groupsPage = readSource("app/(student)/dashboard/groups/page.tsx");
    expect(groupsPage).toContain("<PageHeader");
    expect(groupsPage).toContain("<StudentGroupsSkeleton />");
    expect(groupsPage).toContain('messageKey="status.loading"');
    expect(groupsPage.indexOf("<PageHeader")).toBeLessThan(groupsPage.indexOf("<Suspense"));
    const groupsSkeleton = readSource("app/(student)/dashboard/groups/groups-skeleton.tsx");
    expect(groupsSkeleton).toContain("StudentGroupsSkeleton");
    expect(groupsSkeleton).toContain("tabListStickyBarClassName");
    expect((groupsSkeleton.match(/<section/g) ?? []).length).toBe(1);

    const groupsLoading = readSource("app/(student)/dashboard/groups/loading.tsx");
    expect(groupsLoading).toContain("<PageHeader");
    expect(groupsLoading).toContain("<StudentGroupsSkeleton />");

    const coursesLoading = readSource("app/(student)/courses/(index)/loading.tsx");
    expect(coursesLoading).toContain("<PageHeader");
    expect(coursesLoading).toContain('messageKey="catalog.pageTitle"');
    expect(coursesLoading).toContain("<CourseCatalogSkeleton");
    const coreContent = readSource("components/course/skeletons/core-content.tsx");
    expect(coreContent).toContain("CourseSkeletonTabStrip");

    const profileLoading = readSource("app/(student)/profile/(index)/loading.tsx");
    expect(profileLoading).toContain("<PageHeader");
    expect(profileLoading).toContain('messageKey="profile.pageTitle"');
    expect(profileLoading).toContain("size-28");
    expect(profileLoading).toContain("md:space-y-(--compact-gap)");

    const dashboardLoading = readSource("app/(student)/dashboard/(index)/loading.tsx");
    expect(dashboardLoading).toContain("contents");
    expect(dashboardLoading).toContain("md:block");
    expect(dashboardLoading).toContain("md:order-none");
    expect(dashboardLoading).toContain("md:space-y-10");
    expect(dashboardLoading).toContain("md:gap-10");
    expect(dashboardLoading).not.toContain("lg:gap-10");
    expect(dashboardLoading).not.toContain("lg:order-none");
    expect(dashboardLoading).toContain("lg:border-l");
    expect(dashboardLoading).toContain("lg:grid-cols-12");

    const onboardingSkeleton = readSource("app/(student)/dashboard/dashboard-skeletons.tsx");
    const onboardingBody = onboardingSkeleton.slice(onboardingSkeleton.indexOf("DashboardOnboardingSkeleton"));
    expect(onboardingBody).toContain("<PageHeader");
    expect(onboardingBody.indexOf("<PageHeader")).toBeLessThan(onboardingBody.indexOf("grid gap-6 lg:grid-cols-12"));
    expect(onboardingBody.indexOf("lg:col-span-8")).toBeLessThan(onboardingBody.indexOf("@container/onboarding-features"));
    expect(onboardingBody.indexOf("@container/onboarding-features")).toBeLessThan(onboardingBody.indexOf("@container/onboarding-plans"));
    expect(onboardingBody.indexOf("@container/onboarding-plans")).toBeLessThan(onboardingBody.indexOf("lg:col-span-4"));
    expect(onboardingBody).toContain("@min-[32rem]/onboarding-features:grid-cols-2");
    expect(onboardingBody).toContain("@min-[49rem]/onboarding-features:grid-cols-3");
    expect(onboardingBody).toContain("@min-[32rem]/onboarding-plans:grid-cols-2");
    expect(onboardingBody).toContain("@min-[49rem]/onboarding-plans:grid-cols-3");
  });

  it("mirrors the assessment grid anatomy in quiz and tryout pending skeletons", () => {
    const quizPlayer = readSource("components/course/quiz-player.tsx");
    expect(quizPlayer).toContain('data-quiz-pending=""');
    expect(quizPlayer).toContain("lg:grid-cols-12");
    expect(quizPlayer).toContain("min-h-11");

    const tryoutForm = readSource("components/course/tryout-form.tsx");
    expect(tryoutForm).toContain('data-tryout-pending=""');
    expect(tryoutForm).toContain("lg:grid-cols-12");
    expect(tryoutForm).toContain("min-h-11");
  });

  it("uses tailored skeletons in StudyPathTimeline and ScheduleClient instead of generic blocks or spinners", () => {
    const studyPath = readSource("components/course/study-path-timeline.tsx");
    expect(studyPath).toContain("CourseStudyPathSkeleton");
    expect(studyPath).not.toContain("h-16 rounded-xl bg-muted/40");

    const scheduleClient = readSource("app/(student)/dashboard/schedule/schedule-client.tsx");
    expect(scheduleClient).toContain("data-testid=\"schedule-calendar-skeleton\"");
    expect(scheduleClient).not.toContain("Loader2 className=\"size-6 animate-spin");
  });

  it("passes announce={false} to the inner skeleton of every shell-wrapped course loading boundary", () => {
    const coursesRoot = join(ROOT, "app/(student)/courses");
    const loadingFiles: string[] = [];
    function collect(dir: string) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const entryPath = join(dir, entry.name);
        if (entry.isDirectory()) collect(entryPath);
        else if (entry.name === "loading.tsx") loadingFiles.push(entryPath);
      }
    }
    collect(coursesRoot);
    expect(loadingFiles.length).toBeGreaterThan(0);

    let shellWrapped = 0;
    for (const file of loadingFiles) {
      const src = readFileSync(file, "utf8");
      if (!src.includes("CourseRouteLoadingShell")) continue;
      shellWrapped++;
      expect(src).toContain("announce={false}");
    }
    expect(shellWrapped).toBeGreaterThan(0);
  });

  it("keeps the full-bleed course loadings free of the route shell and ApplicationPage", () => {
    const fullBleedFiles = [
      "app/(student)/courses/[id]/material/[materialId]/loading.tsx",
      "app/(student)/courses/tutorial-pka/material/[materialId]/loading.tsx",
      "app/(student)/courses/[id]/solutions/[collectionId]/loading.tsx",
    ];

    for (const file of fullBleedFiles) {
      const src = readSource(file);
      expect(src).not.toContain("CourseRouteLoadingShell");
      expect(src).not.toContain("ApplicationPage");
    }
  });
});
