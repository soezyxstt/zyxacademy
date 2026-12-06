import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();

function readSource(relativePath: string): string {
  return readFileSync(join(ROOT, relativePath), "utf8");
}

describe("student course Suspense boundary and tailored skeleton contracts", () => {
  it("keeps a shared loading boundary for work before page Suspense boundaries", () => {
    expect(existsSync(join(ROOT, "app/(student)/courses/[id]/loading.tsx"))).toBe(true);
    const obsoleteLoadingFiles = [
      "app/(student)/courses/[id]/material/loading.tsx",
      "app/(student)/courses/[id]/material/[materialId]/loading.tsx",
      "app/(student)/courses/[id]/progress/loading.tsx",
      "app/(student)/courses/[id]/mastery/loading.tsx",
    ];

    for (const file of obsoleteLoadingFiles) {
      expect(existsSync(join(ROOT, file))).toBe(false);
    }
  });

  it("keeps CoursePageShell outside Suspense and uses tailored skeletons on every course sub-page", () => {
    const pageContracts: Array<{
      path: string;
      skeleton: string;
    }> = [
      {
        path: "app/(student)/courses/[id]/page.tsx",
        skeleton: "CourseOverviewPrimaryActionsSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/material/page.tsx",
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
        path: "app/(student)/courses/[id]/quiz/page.tsx",
        skeleton: "CourseQuizListSkeleton",
      },
      {
        path: "app/(student)/courses/[id]/tryout/page.tsx",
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
        path: "app/(student)/courses/[id]/my-results/page.tsx",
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
        "app/(student)/courses/[id]/page.tsx": ["StudentCourseOverviewView", "student-course-overview-view"],
        "app/(student)/courses/[id]/material/page.tsx": ["StudentDocumentsView", "student-documents-view"],
        "app/(student)/courses/[id]/quiz/page.tsx": ["StudentQuizListView", "student-quiz-list-view"],
        "app/(student)/courses/[id]/tryout/page.tsx": ["StudentTryoutsView", "student-tryouts-view"],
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
    const skeletons = readSource("components/course/course-skeletons.tsx");
    const styles = readSource("components/ui/tab-styles.ts");
    expect(skeletons).toContain('from "@/components/ui/tab-styles"');
    expect(styles).not.toContain('"use client"');
    expect(styles).toContain("tabListClassName");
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

    const coursesLoading = readSource("app/(student)/courses/loading.tsx");
    expect(coursesLoading).toContain("<PageHeader");
    expect(coursesLoading).toContain('messageKey="catalog.pageTitle"');
    expect(coursesLoading).toContain("tabListStickyBarClassName");

    const profileLoading = readSource("app/(student)/profile/loading.tsx");
    expect(profileLoading).toContain("<PageHeader");
    expect(profileLoading).toContain('messageKey="profile.pageTitle"');
    expect(profileLoading).toContain("size-28");
    expect(profileLoading).toContain("md:space-y-(--compact-gap)");

    const dashboardLoading = readSource("app/(student)/dashboard/loading.tsx");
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
});
