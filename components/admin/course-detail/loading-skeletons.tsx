import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { CourseLoadingHeader } from "./course-loading-header";
import { Skeleton } from "@/components/ui/skeleton";

function Toolbar() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Skeleton className="size-9" />
      <Skeleton className="h-9 w-28 max-w-full" />
      <Skeleton className="ml-auto size-9" />
    </div>
  );
}

function Rows({ count = 5 }: { count?: number }) {
  return (
    <div className="divide-y divide-border/60 border-y border-border/60">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-start gap-3 py-(--row-padding)">
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3 w-1/4" />
          </div>
          <Skeleton className="size-8 shrink-0" />
        </div>
      ))}
    </div>
  );
}

function Stats() {
  return (
    <div className="flex flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2">
      {[0, 1, 2, 3].map((index) => (
        <div key={index} className="flex items-baseline justify-between gap-3 py-1.5 sm:inline-flex sm:justify-start sm:gap-2 sm:py-0">
          <Skeleton className="h-3.5 w-20 max-w-full" />
          <Skeleton className="h-4 w-10" />
        </div>
      ))}
    </div>
  );
}

function Shell({ children, courseHeader = true }: { children: React.ReactNode; courseHeader?: boolean }) {
  return (
    <AdminLoadingStatus className="min-w-0 space-y-(--compact-gap)">
      {courseHeader && <CourseLoadingHeader />}
      {children}
    </AdminLoadingStatus>
  );
}

function ChapterRows({ count = 5 }: { count?: number }) {
  return (
    <>
      <div className="divide-y divide-border/60 border-y border-border/60 md:hidden" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="space-y-1 py-(--row-padding)">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-2/5" />
                <Skeleton className="h-3 w-1/4" />
              </div>
              <Skeleton className="size-8 shrink-0" />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden divide-y divide-border/50 border-y border-border/60 md:block" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="flex items-center gap-4 px-3.5 py-2.5">
            <Skeleton className="h-5 w-10 shrink-0" />
            <Skeleton className="h-4 min-w-0 flex-1" />
            <Skeleton className="h-4 w-56 shrink-0" />
            <Skeleton className="h-4 w-16 shrink-0" />
            <Skeleton className="size-8 shrink-0" />
          </div>
        ))}
      </div>
    </>
  );
}

export function CourseChaptersLoading() {
  return (
    <Shell>
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-9 min-w-[140px] flex-1 sm:max-w-72" />
        <Skeleton className="h-9 min-w-0 flex-1" />
        <Skeleton className="size-9 shrink-0" />
      </div>
      <ChapterRows />
    </Shell>
  );
}

export function CourseQuizzesLoading() {
  return <Shell><Toolbar /><Rows /></Shell>;
}

export function CourseQuestionsLoading() {
  return (
    <Shell>
      <div className="flex flex-wrap items-center justify-between gap-2" aria-hidden="true">
        <div className="flex basis-64 grow gap-2">
          <Skeleton className="h-9 min-w-0 flex-1" />
          <Skeleton className="h-9 min-w-0 flex-1" />
        </div>
        <Skeleton className="size-9 shrink-0" />
      </div>
      <Toolbar />
      <Rows />
    </Shell>
  );
}

export function CourseResultsLoading() {
  return <Shell><Stats /><Rows /></Shell>;
}

export function CourseAnalyticsLoading() {
  return (
    <Shell>
      <div className="flex flex-wrap items-center justify-between gap-3" aria-hidden="true">
        <div className="min-w-0 space-y-2">
          <Skeleton className="h-5 w-48 max-w-full" />
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
        <Skeleton className="h-9 w-24 shrink-0" />
      </div>
      <Stats />
      <Toolbar />
      <Rows />
    </Shell>
  );
}

export function CourseLeaderboardLoading() {
  return <Shell><Toolbar /><Rows count={6} /></Shell>;
}

export function CourseReviewLoading() {
  return <Shell><Skeleton className="h-9 w-64 max-w-full" /><Toolbar /><Rows /></Shell>;
}

export function CourseReviewDetailLoading() {
  return (
    <Shell>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 p-2" aria-hidden="true">
          <div className="flex items-center gap-1.5">
            <Skeleton className="h-8 w-10 shrink-0" />
            <Skeleton className="h-3 w-10" />
            <Skeleton className="h-8 w-10 shrink-0" />
          </div>
          <Skeleton className="h-8 w-40 max-w-full shrink-0" />
        </div>
        <div className="space-y-(--compact-gap)" aria-hidden="true">
          <Skeleton className="h-6 w-48 max-w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-4/5" />
          <Skeleton className="h-40 w-full" />
        </div>
        <Rows count={3} />
      </div>
    </Shell>
  );
}

export function CourseQuizFormLoading() {
  return (
    <Shell courseHeader={false}>
      <div className="flex flex-wrap items-center justify-between gap-2" aria-hidden="true">
        <div className="flex gap-2">
          <Skeleton className="h-9 w-32 max-w-full" />
          <Skeleton className="size-9 shrink-0" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="size-8 shrink-0" />
          <Skeleton className="h-8 w-32 max-w-full" />
        </div>
      </div>
      <div className="space-y-(--compact-gap)">
        {[0, 1, 2, 3].map((field) => (
          <div key={field} className="space-y-1.5">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
      </div>
    </Shell>
  );
}

export function CourseTryoutsLoading() {
  return <Shell><Toolbar /><Rows /></Shell>;
}

export function CourseAnalyticsDetailLoading() {
  return (
    <Shell courseHeader={false}>
      <div className="hidden justify-end md:flex" aria-hidden="true">
        <Skeleton className="size-9 shrink-0" />
      </div>
      <Stats />
      <Skeleton className="h-4 w-80 max-w-full" aria-hidden="true" />
      <div className="grid gap-(--related-gap) md:grid-cols-2" aria-hidden="true">
        {[0, 1].map((column) => (
          <div key={column} className="space-y-3">
            <Skeleton className="h-5 w-40 max-w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ))}
      </div>
    </Shell>
  );
}
