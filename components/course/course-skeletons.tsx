import { ChevronDown, ChevronRight, Filter, Maximize2, Menu, PanelRightClose, RotateCw, Search, Trophy } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { TranslatedText } from "@/components/i18n/translated-text";
import { StudyStatisticsSkeleton } from "@/components/course/study-statistics-card";
import { RecentActivitySkeleton } from "@/components/course/recent-activity-card";
import { studentSectionClass } from "@/components/course/course-surfaces";
import { tabListStickyBarClassName, tabTriggerClassName, tabTriggerActiveClassName } from "@/components/ui/tab-styles";
import { cn } from "@/lib/utils";

/**
 * Tailored skeleton for the Course Overview primary action strip (3-column divided card).
 */
export function CourseOverviewPrimaryActionsSkeleton() {
  return (
    <div
      data-testid="course-overview-highlights-skeleton"
      className="@container/course-actions mb-6"
    >
      <div className="grid grid-cols-1 gap-2.5 @min-[36rem]/course-actions:grid-cols-3 @min-[36rem]/course-actions:gap-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className="flex min-w-0 items-center gap-3 rounded-xl border border-border/60 bg-card/70 px-3.5 py-3">
            <Skeleton className="size-9 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-16" />
              <Skeleton className="mt-0.5 h-3 w-24 max-w-full" />
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground/40" aria-hidden />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Tailored skeleton for the Course Overview chapter outline list (`ChapterOutline`).
 */
export function CourseChapterOutlineSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <section data-testid="course-chapter-outline-skeleton" className="mt-8">
      <div className="mb-2 flex items-center justify-between gap-4 border-b border-border/40 pb-2">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-3 w-20 shrink-0" />
      </div>

      <ul className="divide-y divide-border/30">
        {Array.from({ length: rows }).map((_, idx) => (
          <li key={idx} className="flex items-center gap-3 py-(--row-padding)">
            <Skeleton className="size-7 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-3/5 max-w-xs" />
              <Skeleton className="mt-0.5 h-3.5 w-24" />
            </div>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground/40" aria-hidden />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Tailored skeleton for the full Course Overview dynamic body (primary action strip + chapter outline).
 */
export function CourseOverviewContentSkeleton() {
  return (
    <div data-testid="course-overview-content-skeleton">
      <CourseOverviewPrimaryActionsSkeleton />
      <div className="mb-6">
        <CourseChapterOutlineSkeleton rows={4} />
      </div>
    </div>
  );
}

/**
 * Tailored skeleton for the Course Materials (`CourseDocumentsClient`) view:
 * 5-tab category strip + collapsible chapter/exam accordion with 16:10 document thumbnails.
 */
export function CourseMaterialListSkeleton() {
  return (
    <div data-testid="course-material-list-skeleton" className="space-y-3 font-sans">
      {/* Category tab strip matching TabsList in CourseDocumentsClient */}
      <div data-sticky-tabs-bar="flush" className={tabListStickyBarClassName}>
        <div className={cn(tabTriggerClassName, tabTriggerActiveClassName, "pointer-events-none")}>
          <Skeleton className="size-3.5 rounded-sm" />
          <Skeleton className="h-3.5 w-12" />
        </div>
        {[10, 10, 12, 16].map((w, idx) => (
          <div key={idx} className={cn(tabTriggerClassName, "pointer-events-none")}>
            <Skeleton className="size-3.5 rounded-sm opacity-60" />
            <Skeleton className="h-3.5 opacity-60" style={{ width: `${w * 4}px` }} />
          </div>
        ))}
      </div>

      {/* Collapsible Chapter & Exam Accordion matching CollapsibleDocumentSection + HierarchyDocumentCard */}
      <div>
        {/* Expanded first chapter */}
        <div className="border-b border-border/35">
          <div className="flex w-full items-center gap-2.5 px-2.5 py-3 sm:gap-3 sm:px-3.5">
            <Skeleton className="h-5 w-12 shrink-0 rounded-md sm:w-14" />
            <Skeleton className="h-5 min-w-0 flex-1 max-w-md" />
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Skeleton className="h-4 w-14" />
              <ChevronDown className="size-4 rotate-180 text-muted-foreground/40" aria-hidden />
            </div>
          </div>

          <div className="divide-y divide-border/25 pb-1.5">
            {[1, 2, 3].map((row) => (
              <div
                key={row}
                className="flex min-w-0 items-center justify-between gap-3 px-2.5 py-2.5 sm:px-3.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {/* 16:10 thumbnail matching HierarchyDocumentCard */}
                  <Skeleton className="aspect-[16/10] w-20 shrink-0 rounded-lg border border-border/60 sm:w-28" />
                  <div className="min-w-0 flex-1">
                    <Skeleton className="h-5 w-3/4 max-w-md" />
                    <Skeleton className="mt-1 h-3 w-40 max-w-[70%]" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Collapsed subsequent chapters / exam sections */}
        {[1, 2, 3, 4].map((row) => (
          <div
            key={row}
            className="flex w-full items-center gap-2.5 border-b border-border/35 px-2.5 py-3 last:border-b-0 sm:gap-3 sm:px-3.5"
          >
            <Skeleton className="h-5 w-12 shrink-0 rounded-md sm:w-14" />
            <Skeleton className="h-5 min-w-0 flex-1 max-w-sm" />
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <Skeleton className="h-4 w-14" />
              <ChevronDown className="size-4 text-muted-foreground/40" aria-hidden />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Tailored skeleton for the Material / Structured Article Reader (`StructuredArticleReader` / `MaterialViewer`):
 * Sticky reader header, centered reading column and right TOC sidebar.
 */
export function MaterialReaderContentSkeleton({
  courseTitle,
  showHeader = true,
}: {
  courseId?: string;
  courseTitle?: string;
  backHref?: string;
  showHeader?: boolean;
}) {
  return (
    <div
      data-testid="material-reader-skeleton"
      className="min-h-screen w-full min-w-0 flex-1 bg-background text-foreground flex flex-col"
    >
      {showHeader && (
        <header className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-sm">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-3 py-2 sm:px-6">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="min-w-0 space-y-1">
                {courseTitle ? (
                  <p className="truncate text-body-2xs font-medium text-muted-foreground uppercase tracking-wider">{courseTitle}</p>
                ) : (
                  <Skeleton className="h-3 w-28" />
                )}
                <Skeleton className="h-4 w-48 max-w-full sm:w-64" />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden sm:flex items-center gap-2 pr-1">
                <Skeleton className="h-1.5 w-20 rounded-full" />
                <Skeleton className="h-3.5 w-7" />
              </div>
              <div className="hidden sm:block h-4 w-px bg-border/70 mx-1" />
              <div className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground/40 md:hidden">
                <Search className="size-4" />
              </div>
              <div className="hidden md:inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground/40">
                <Maximize2 className="size-4" />
              </div>
              <div className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground/40 md:hidden">
                <Menu className="size-4" />
              </div>
              <div className="hidden md:inline-flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary/60">
                <PanelRightClose className="size-4" />
              </div>
            </div>
          </div>
          <div className="w-full h-[2px] bg-border/40" />
        </header>
      )}

      {/* 2-Column Reader Body matching StructuredArticleReader */}
      <div className="flex-1 flex w-full">
        <main className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-4xl space-y-4 px-4 pt-3.5 pb-8 sm:space-y-6 sm:px-8 sm:pt-6 lg:px-10">
            {/* Section heading + reading time badge */}
            <div className="space-y-3 border-b border-border/60 pb-4">
              <div className="flex items-center gap-2">
                <Skeleton className="h-5 w-20 rounded-md" />
                <Skeleton className="h-5 w-24 rounded-md" />
              </div>
              <Skeleton className="h-7 w-3/4 rounded-md" />
            </div>

            {/* Prior knowledge / problem introduction callout block */}
            <div className="rounded-r-lg border-l-4 border-l-primary/50 border-t border-r border-b border-border/60 bg-primary/[0.02] p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2 border-b border-border/50 pb-2.5">
                <Skeleton className="size-6 rounded-md" />
                <Skeleton className="h-4 w-40" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12" />
                <Skeleton className="h-4 w-3/4" />
              </div>
            </div>

            {/* Verbal & mathematical prose paragraphs */}
            <div className="space-y-3">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-11/12" />
              <Skeleton className="h-4 w-4/5" />
            </div>

            {/* Mathematical formula display block */}
            <div className="rounded-xl border border-border/60 bg-muted/20 p-5 flex items-center justify-center">
              <Skeleton className="h-6 w-56 max-w-full" />
            </div>

            {/* Worked example card */}
            <div className="rounded-r-lg border-l-4 border-l-status-success/60 border-t border-r border-b border-border/70 bg-card p-4 sm:p-5 space-y-3 shadow-xs">
              <div className="flex items-center gap-2 border-b border-border/60 pb-2.5">
                <Skeleton className="size-6 rounded-md" />
                <Skeleton className="h-4 w-44" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            </div>
          </div>
        </main>

        {/* Desktop Right TOC Sidebar matching StructuredArticleReader */}
        <aside className="sticky top-[49px] hidden h-[calc(100vh-49px)] w-64 shrink-0 overflow-hidden border-l border-border/60 bg-card/40 md:block lg:w-68">
          <div className="flex flex-col h-full">
            <div className="p-3 border-b border-border/70">
              <div className="relative flex items-center h-9 rounded-md border border-input bg-background px-2.5 gap-2">
                <Search className="size-4 text-muted-foreground/50 shrink-0" />
                <Skeleton className="h-3.5 w-32" />
              </div>
            </div>
            <div className="flex-1 p-3 space-y-2">
              <div className="flex items-center justify-between px-2 py-1">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-3 w-12" />
              </div>
              {[1, 2, 3, 4, 5].map((item) => (
                <div
                  key={item}
                  className={cn(
                    "flex items-start gap-2.5 px-2.5 py-2 rounded-lg",
                    item === 1 && "bg-primary/10 border-l-2 border-primary",
                  )}
                >
                  <Skeleton className="mt-0.5 size-4 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-1.5 py-0.5">
                    <Skeleton className="h-3.5 w-4/5" />
                    {item === 1 && (
                      <div className="space-y-1 pt-1 pl-2 border-l border-primary/25">
                        <Skeleton className="h-2.5 w-3/4" />
                        <Skeleton className="h-2.5 w-2/3" />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

/**
 * Tailored skeleton for Course Progress statistics, activity, and analysis links.
 */
export function CourseProgressContentSkeleton() {
  return (
    <div data-testid="course-progress-content-skeleton" className="space-y-(--major-gap) md:space-y-10">
      <StudyStatisticsSkeleton />
      <div className="grid min-w-0 gap-y-(--major-gap) lg:grid-cols-12 lg:gap-x-(--reading-section-gap)">
        <div className="min-w-0 lg:col-span-7">
          <RecentActivitySkeleton />
        </div>
        <div className="min-w-0 lg:col-span-5">
          <h2 className="mb-1 font-heading text-body-base font-bold text-foreground">
            <TranslatedText namespace="learning" messageKey="progress.moreAnalysis" />
          </h2>
          <div className="divide-y divide-border/30" aria-hidden="true">
            {[1, 2].map((row) => (
              <div key={row} className="flex min-h-11 items-center gap-3 py-(--row-padding)">
                <Skeleton className="size-4" />
                <Skeleton className="h-4 w-36" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Tailored skeleton for the Course Mastery recommendation and chapter disclosures.
 */
export function CourseMasteryContentSkeleton() {
  return (
    <div data-testid="course-mastery-content-skeleton" className="space-y-(--major-gap) md:space-y-10" aria-hidden="true">
      <div className="flex flex-wrap items-center justify-between gap-x-(--group-gap) gap-y-(--compact-gap)">
        <div className="min-w-0 flex-1 basis-60">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="mt-1 h-6 w-2/3 max-w-sm" />
          <Skeleton className="mt-1 h-3.5 w-40" />
          <Skeleton className="mt-1 h-4 w-64 max-w-full" />
        </div>
        <Skeleton className="h-7 w-28 shrink-0 rounded-md" />
      </div>
      <div>
        <Skeleton className="mb-1 h-6 w-32" />
        <div className="divide-y divide-border/30">
          {[1, 2, 3].map((row) => (
            <div key={row} className="flex min-h-11 items-center gap-(--compact-gap)">
              <Skeleton className="h-4 min-w-0 flex-1 max-w-xs" />
              <Skeleton className="h-3 w-16 shrink-0" />
              <ChevronDown className="size-4 shrink-0 text-muted-foreground/40" aria-hidden />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Tailored skeleton for the Course Quiz list (`QuizListClient`).
 */
export function CourseQuizListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div data-testid="course-quiz-list-skeleton" className="font-sans">
      <ul className="divide-y divide-border/30">
        {Array.from({ length: rows }).map((_, idx) => (
          <li key={idx} className="-mx-2.5 flex min-w-0 items-center justify-between gap-3 px-2.5 py-(--row-padding)">
            <div className="min-w-0 flex-1">
              <Skeleton className="h-5 w-56 max-w-[75%]" />
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-3 w-20" />
              </div>
            </div>
            <Skeleton className="h-7 w-16 shrink-0 rounded-md" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Tailored skeleton for the Course Tryout list (`TryoutListClient`).
 */
export function CourseTryoutListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div data-testid="course-tryout-list-skeleton" className="space-y-3 font-sans">
      <ul className="divide-y divide-border/30">
        {Array.from({ length: rows }).map((_, idx) => (
          <li key={idx} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 py-(--row-padding) md:grid-cols-[minmax(0,1fr)_auto_minmax(10rem,auto)]">
            <div className="col-span-2 min-w-0 md:col-span-1">
              <Skeleton className="h-5 w-64 max-w-[80%]" />
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-3 w-24" />
              </div>
            </div>
            <div className="flex items-center gap-1 md:justify-center" aria-hidden="true">
              <Skeleton className="h-3 w-3" />
              <Skeleton className="h-3 w-10" />
            </div>
            <Skeleton className="h-7 w-24 shrink-0 justify-self-end rounded-md" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Tailored skeleton for the Course Flashcard review deck (`FlashcardClient`).
 */
export function CourseFlashcardSkeleton() {
  return (
    <div data-testid="course-flashcard-skeleton" className="mx-auto max-w-2xl space-y-(--related-gap) pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-0">
      {/* Top progress bar & mode controls */}
      <div className="space-y-2">
        <Skeleton className="h-1 w-full rounded-md" />
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <Skeleton className="h-3.5 w-44" />
          <div className="flex items-center gap-3">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-24" />
          </div>
        </div>
      </div>

      {/* 3D Flip Card container skeleton */}
      <div className="w-full min-h-64 rounded-2xl border border-border bg-card p-(--panel-padding) shadow-sm flex flex-col justify-between gap-(--related-gap) sm:p-(--group-gap)">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-5 w-28 rounded-md" />
          <Skeleton className="h-4 w-16" />
        </div>
        <div className="flex-1 flex flex-col items-center justify-center gap-2.5 py-4">
          <Skeleton className="h-5 w-3/4 max-w-md" />
          <Skeleton className="h-5 w-1/2 max-w-xs" />
        </div>
        <div className="flex items-center justify-center gap-1.5 text-body-xs text-muted-foreground/50">
          <RotateCw className="size-3" />
          <Skeleton className="h-4 w-32" />
        </div>
      </div>

      <div className="flex items-center justify-end">
        <Skeleton className="h-7 w-20 rounded-md" />
      </div>
    </div>
  );
}

/**
 * Tailored skeleton for the Course Video playlists (`CourseVideosClient`).
 */
export function CourseVideoListSkeleton() {
  return (
    <div data-testid="course-video-list-skeleton" className="space-y-6 font-sans">
      <div className="group/video-toolbar flex flex-wrap items-center gap-1 border-b border-border/40 pb-2">
        <div className="grid size-9 shrink-0 place-items-center">
          <Search className="size-4 text-muted-foreground/50" />
        </div>
        <div className="flex h-9 min-w-0 max-w-60 items-center gap-2 px-2">
          <Filter className="size-3.5 shrink-0 text-muted-foreground/50" />
          <Skeleton className="h-3.5 w-24 max-w-full" />
        </div>
      </div>

      {/* Collapsible Playlist Accordion with 16:9 video thumbnails */}
      <div className="space-y-8">
        <div>
          <div className="flex items-center justify-between gap-3 border-b border-border/40 pb-2">
            <div className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1">
              <Skeleton className="h-5 w-52 max-w-[55%]" />
              <Skeleton className="ml-auto h-3 w-14 shrink-0" />
              <ChevronDown className="size-4 shrink-0 rotate-180 text-muted-foreground/40" aria-hidden />
            </div>
          </div>
          <div className="divide-y divide-border/20">
            {[1, 2, 3].map((row) => (
              <div key={row} className="-mx-2.5 flex items-center gap-3 px-2.5 py-(--row-padding)">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Skeleton className="aspect-video w-28 shrink-0 rounded-lg border border-border/60 sm:w-36" />
                  <div className="min-w-0 flex-1">
                    <Skeleton className="h-5 w-2/3 max-w-sm" />
                    <Skeleton className="mt-1 h-3 w-36 max-w-full" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {[2, 3].map((pl) => (
          <div key={pl} className="flex items-center justify-between gap-3 border-b border-border/40 pb-2">
            <div className="flex min-w-0 flex-1 items-center gap-2.5 px-2 py-1">
              <Skeleton className="h-5 w-44 max-w-[55%]" />
              <Skeleton className="ml-auto h-3 w-14 shrink-0" />
              <ChevronDown className="size-4 shrink-0 text-muted-foreground/40" aria-hidden />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Tailored skeleton for the Course Leaderboard rank card + Top 3 table.
 */
export function CourseLeaderboardContentSkeleton() {
  return (
    <div data-testid="course-leaderboard-skeleton" className="space-y-8">
      {/* User's own ranking status */}
      <section className="min-w-0">
        <div className="mb-3 border-b border-border/40 pb-2">
          <Skeleton className="h-3.5 w-24" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Skeleton className="h-4 w-44 max-w-full" />
          <div className="flex shrink-0 items-center gap-2">
            <Trophy className="size-4 text-brand-secondary/50" aria-hidden />
            <Skeleton className="h-6 w-28" />
          </div>
        </div>
      </section>

      {/* Top 3 Leaderboard list */}
      <section className="min-w-0">
        <div className="mb-1.5 border-b border-border/40 pb-2">
          <Skeleton className="h-3.5 w-24" />
        </div>
        <ol className="divide-y divide-border/30">
          {[1, 2, 3].map((rank) => (
            <li key={rank} className="flex items-start gap-3 py-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-body-sm font-semibold tabular-nums text-muted-foreground">
                {rank}
              </span>
              <div className="min-w-0 flex-1">
                <Skeleton className="h-4 w-36" />
                <Skeleton className="mt-1 h-3 w-48 max-w-full" />
                <Skeleton className="mt-0.5 h-3 w-40 max-w-full" />
              </div>
              <Skeleton className="h-6 w-12 shrink-0" />
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

/**
 * Tailored skeleton for the Course My Results submission list (`my-results/page.tsx`).
 */
export function CourseMyResultsListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <ul
      data-testid="course-my-results-skeleton"
      className="divide-y divide-border/30"
    >
      {Array.from({ length: rows }).map((_, idx) => (
        <li key={idx} className="-mx-2 flex items-start gap-3 px-2 py-(--row-padding)">
          <div className="min-w-0 flex-1">
            <Skeleton className="h-6 w-56 max-w-[75%]" />
            <Skeleton className="mt-0.5 h-3 w-40 max-w-full" />
          </div>
          <Skeleton className="mt-0.5 h-4 w-12 shrink-0" />
        </li>
      ))}
    </ul>
  );
}

/**
 * Tailored skeleton for the Study Path timeline (`StudyPathTimeline`).
 */
export function CourseStudyPathSkeleton() {
  return (
    <div data-testid="course-study-path-skeleton" className="space-y-4" aria-busy="true">
      {/* Target duration planner controls */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border/60 pb-3">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-9 w-16 rounded-md" />
        <Skeleton className="h-4 w-10" />
        <Skeleton className="h-7 w-28 rounded-md" />
      </div>

      {/* Continue learning highlight card */}
      <section className="grid gap-3 border-l-2 border-foreground/35 py-2 pl-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="min-w-0">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="mt-1 h-6 w-64 max-w-[85%]" />
          <Skeleton className="mt-1 h-3.5 w-44 max-w-full" />
        </div>
        <Skeleton className="h-7 w-20 shrink-0 justify-self-end rounded-md" />
      </section>

      {/* Collapsible chapter step groups */}
      <div className="divide-y divide-border/60 border-y border-border/60">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <ChevronDown className="size-4 shrink-0 rotate-180 text-muted-foreground/40" />
              <Skeleton className="h-4 w-52 max-w-full" />
            </div>
            <Skeleton className="h-3.5 w-28 shrink-0" />
          </div>
          <div className="divide-y divide-border/40 border-t border-border/60">
            {[1, 2, 3].map((step) => (
              <div key={step} className="flex items-start justify-between gap-3 py-(--row-padding)">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <Skeleton className="size-5 shrink-0 rounded-full" />
                  <Skeleton className="h-4 w-3/5 max-w-sm" />
                </div>
                <Skeleton className="h-3.5 w-14 shrink-0" />
              </div>
            ))}
          </div>
        </div>

        {[2, 3].map((ch) => (
          <div
            key={ch}
            className="flex flex-wrap items-center justify-between gap-3 py-3"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <ChevronDown className="size-4 shrink-0 text-muted-foreground/40" />
              <Skeleton className="h-4 w-48 max-w-full" />
            </div>
            <Skeleton className="h-3.5 w-28 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Tailored skeleton for the Concept Explorer page (`concept/[slug]/page.tsx`).
 */
export function CourseConceptExplorerSkeleton() {
  return (
    <div data-testid="course-concept-explorer-skeleton" className="space-y-(--reading-section-gap)">
      <div className={studentSectionClass("space-y-(--related-gap)")}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Skeleton className="h-6 w-48 max-w-full" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-1.5 w-24 rounded-md sm:w-32" />
            <Skeleton className="h-4 w-8" />
          </div>
        </div>
        <div className="space-y-1.5">
          <Skeleton className="h-3 w-24" />
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-6 w-28 rounded-md" />
            <Skeleton className="h-6 w-32 rounded-md" />
          </div>
        </div>
      </div>

      {[1, 2].map((section) => (
        <section key={section}>
          <div className="mb-(--compact-gap)">
            <Skeleton className="h-6 w-36" />
          </div>
          <div className="divide-y divide-border/55 border-t border-border/55">
            <div className="py-(--row-padding)">
              <Skeleton className="mb-1.5 h-6 w-56 max-w-full" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12" />
                <Skeleton className="h-4 w-3/4" />
              </div>
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
