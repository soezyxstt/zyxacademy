import { Skeleton } from "@/components/ui/skeleton";
import { StudyStatisticsSkeleton } from "@/components/course/study-statistics-card";
import { RecentActivitySkeleton } from "@/components/course/recent-activity-card";
import {
  CourseSkeletonRegion,
  CourseSkeletonSectionHeader,
} from "@/components/course/skeletons/primitives";

type AnnounceProp = {
  announce?: boolean;
};

export function CourseQuizListSkeleton({
  announce = true,
  rows = 4,
}: AnnounceProp & { rows?: number }) {
  return (
    <CourseSkeletonRegion testId="course-quiz-list-skeleton" announce={announce}>
      <ul className="divide-y divide-border/50 border-t border-border/50">
        {Array.from({ length: rows }, (_, index) => (
          <li
            key={index}
            className="flex min-w-0 items-center justify-between gap-3 py-(--row-padding)"
          >
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-3/5 max-w-md" />
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>
            <Skeleton className="h-7 w-16 shrink-0 rounded-md" />
          </li>
        ))}
      </ul>
    </CourseSkeletonRegion>
  );
}

export function CourseQuizGatewaySkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-quiz-gateway-skeleton" announce={announce}>
      <div className="grid min-w-0 gap-(--section-gap) lg:grid-cols-12">
        <div className="min-w-0 space-y-(--related-gap) lg:col-span-8">
          <div className="space-y-2">
            <Skeleton className="h-6 w-3/5 max-w-md" />
            <Skeleton className="h-3.5 w-2/5 max-w-xs" />
          </div>
          <dl className="divide-y divide-border/50 border-y border-border/50 sm:flex sm:flex-row sm:divide-y-0 sm:divide-x sm:divide-border/50">
            {[0, 1, 2].map((index) => (
              <div
                key={index}
                className="flex items-center justify-between gap-(--compact-gap) py-2 sm:min-w-0 sm:flex-1 sm:px-(--compact-gap) sm:first:pl-0"
              >
                <Skeleton className="h-3.5 w-16 max-w-full" />
                <Skeleton className="h-4 w-12 shrink-0" />
              </div>
            ))}
          </dl>
          <div className="space-y-2">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="flex items-start gap-2">
                <Skeleton className="mt-1.5 size-1.5 shrink-0 rounded-full" />
                <Skeleton
                  className={[
                    "h-4 max-w-full",
                    index === 0 && "w-4/5",
                    index === 1 && "w-3/5",
                    index === 2 && "w-2/3",
                    index === 3 && "w-1/2",
                  ].filter(Boolean).join(" ")}
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end border-t border-border/50 pt-(--compact-gap)">
            <Skeleton className="h-9 w-28 shrink-0 rounded-md" />
          </div>
        </div>
        <div className="min-w-0 space-y-(--compact-gap) lg:col-span-4 lg:border-l lg:border-border/50 lg:pl-(--section-gap)">
          <CourseSkeletonSectionHeader />
          <div className="divide-y divide-border/50">
            {[0, 1].map((index) => (
              <div key={index} className="flex items-center justify-between gap-3 py-(--row-padding)">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-24 max-w-full" />
                  <Skeleton className="h-3 w-16 max-w-full" />
                </div>
                <Skeleton className="h-3.5 w-12 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

export function CourseTryoutListSkeleton({
  announce = true,
  rows = 3,
}: AnnounceProp & { rows?: number }) {
  return (
    <CourseSkeletonRegion testId="course-tryout-list-skeleton" announce={announce}>
      <ul className="divide-y divide-border/50 border-t border-border/50">
        {Array.from({ length: rows }, (_, index) => (
          <li
            key={index}
            className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 py-(--row-padding) md:grid-cols-[1fr_auto_minmax(10rem,auto)]"
          >
            <div className="col-span-2 min-w-0 space-y-1.5 md:col-span-1">
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-4 w-40 max-w-full flex-1" />
                <Skeleton className="h-5 w-16 shrink-0 rounded-md" />
              </div>
              <Skeleton className="h-3 w-2/5 max-w-xs" />
            </div>
            <div className="flex items-center gap-1 md:justify-center">
              <Skeleton className="h-3 w-3" />
              <Skeleton className="h-3 w-10" />
            </div>
            <Skeleton className="h-8 w-20 shrink-0 justify-self-end rounded-md" />
          </li>
        ))}
      </ul>
    </CourseSkeletonRegion>
  );
}

export function CourseFlashcardSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-flashcard-skeleton" announce={announce}>
      <div className="mx-auto max-w-2xl space-y-(--related-gap) pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-0">
        <div className="space-y-2">
          <Skeleton className="h-1 w-full rounded-md" />
          <div className="flex justify-between px-1 flex-wrap items-center gap-2">
            <Skeleton className="h-3.5 w-44 max-w-full" />
            <div className="flex items-center gap-3">
              <Skeleton className="h-5 w-20 rounded-md" />
              <Skeleton className="h-5 w-24 rounded-md" />
            </div>
          </div>
        </div>
        <div className="min-h-64 rounded-2xl border border-border/60 bg-card p-(--panel-padding) flex flex-col justify-between gap-(--related-gap)">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Skeleton className="h-5 w-28 rounded-md" />
            <Skeleton className="h-3.5 w-16" />
          </div>
          <div className="flex flex-1 flex-col items-center justify-center gap-2.5 py-4">
            <Skeleton className="h-5 w-3/4 max-w-md" />
            <Skeleton className="h-5 w-1/2 max-w-xs" />
          </div>
          <Skeleton className="h-8 w-24 self-center rounded-md" />
        </div>
        <div className="flex justify-end">
          <Skeleton className="h-8 w-20 rounded-md" />
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

export function CoursePlaygroundSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-playground-skeleton" announce={announce}>
      <div className="@container/python space-y-(--related-gap)">
        <Skeleton className="h-3.5 w-2/3 max-w-lg" />
        <div className="rounded-lg border border-border/60 bg-background overflow-hidden flex flex-col @min-[640px]/python:flex-row">
          <div className="@min-[640px]/python:hidden h-11 border-b border-border/50 px-3 flex items-center gap-2">
            <Skeleton className="h-7 w-20 rounded-md" />
            <Skeleton className="h-7 w-16 rounded-md" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="h-10 border-b border-border/50 px-3 flex items-center justify-between gap-2">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="size-7 shrink-0 rounded-md" />
            </div>
            <div className="min-h-[260px] p-(--panel-padding) space-y-2.5">
              {["w-full", "w-11/12", "w-4/5", "w-2/3", "w-5/6", "w-3/5"].map((width, index) => (
                <Skeleton key={index} className={`h-3.5 max-w-full ${width}`} />
              ))}
            </div>
          </div>
          <div className="@min-[640px]/python:w-2/5 @min-[640px]/python:border-l border-t @min-[640px]/python:border-t-0 border-border/50 bg-muted/30">
            <div className="h-10 border-b border-border/50 px-3 flex items-center justify-between gap-2">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="size-7 shrink-0 rounded-md" />
            </div>
            <div className="min-h-[220px] p-(--panel-padding) space-y-2.5">
              {["w-3/5", "w-4/5", "w-1/2", "w-2/3"].map((width, index) => (
                <Skeleton key={index} className={`h-3.5 max-w-full ${width}`} />
              ))}
            </div>
          </div>
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

export function CourseMyResultsListSkeleton({
  rows = 4,
  announce = true,
}: { rows?: number; announce?: boolean }) {
  return (
    <CourseSkeletonRegion testId="course-my-results-skeleton" announce={announce}>
      <ul className="divide-y divide-border/50 border-t border-border/50">
        {Array.from({ length: rows }, (_, index) => (
          <li key={index} className="flex min-w-0 items-start gap-3 py-(--row-padding)">
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-5 w-3/5 max-w-md" />
              <Skeleton className="h-3 w-2/5 max-w-xs" />
            </div>
            <Skeleton className="h-4 w-12 shrink-0" />
          </li>
        ))}
      </ul>
    </CourseSkeletonRegion>
  );
}

export function CourseAttemptReviewSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-attempt-review-skeleton" announce={announce}>
      <div className="space-y-(--section-gap)">
        <div className="space-y-1.5">
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-3.5 w-36" />
        </div>
        <div className="grid gap-(--section-gap) md:grid-cols-2">
          {[0, 1].map((column) => (
            <div key={column} className="min-w-0 space-y-2">
              <Skeleton className="h-4 w-24" />
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-4 w-3/5" />
              </div>
            </div>
          ))}
        </div>
        <div className="divide-y divide-border/50 border-t border-border/50">
          {[0, 1, 2].map((index) => (
            <div key={index} className="flex items-start gap-3 py-(--row-padding)">
              <Skeleton className="size-7 shrink-0 rounded-md" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-4/5 max-w-md" />
                <Skeleton className="h-4 w-3/5 max-w-sm" />
                <div className="space-y-1.5 pt-1">
                  <Skeleton className="h-3.5 w-2/5 max-w-full" />
                  <Skeleton className="h-3.5 w-1/3 max-w-full" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

export function CourseSolutionReaderSkeleton({ announce = true, embedded = false }: AnnounceProp & { embedded?: boolean }) {
  return (
    <CourseSkeletonRegion testId="course-solution-reader-skeleton" announce={announce}>
      <div className={embedded ? "w-full space-y-(--section-gap)" : "mx-auto w-full max-w-7xl space-y-(--section-gap) px-4 py-(--section-gap) md:px-(--page-gutter)"}>
        {!embedded ? (
          <div className="flex items-center justify-between border-b border-border/50 pb-2 gap-2">
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-3.5 w-1/2 max-w-xs" />
              <Skeleton className="h-4 w-2/5 max-w-sm" />
            </div>
            <Skeleton className="size-8 shrink-0 rounded-md" />
          </div>
        ) : null}
        <div className="grid gap-8 lg:grid-cols-[16rem_minmax(0,1fr)] xl:gap-12">
          <aside className="hidden lg:block space-y-(--compact-gap)">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-9 w-full rounded-md" />
            <div className="space-y-1">
              {["w-4/5", "w-3/5", "w-2/3", "w-1/2", "w-3/5", "w-2/5"].map((width, index) => (
                <div key={index} className="flex items-center gap-2.5 rounded-lg px-3 py-2.5">
                  <Skeleton className="size-5 shrink-0 rounded-md" />
                  <Skeleton className={`h-3.5 min-w-0 flex-1 ${width}`} />
                </div>
              ))}
            </div>
          </aside>
          <div className="min-w-0 max-w-3xl space-y-(--related-gap)">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-6 w-3/4 max-w-full" />
            <div className="divide-y divide-border/50 border-t border-border/50">
              {[0, 1, 2, 3].map((index) => (
                <div key={index} className="flex items-start gap-3 py-2.5">
                  <Skeleton className="size-7 shrink-0 rounded-md" />
                  <div className="min-w-0 flex-1 space-y-1.5 pt-0.5">
                    <Skeleton className="h-4 w-3/5 max-w-full" />
                    <Skeleton className="h-3.5 w-2/5 max-w-full" />
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-9 w-28 rounded-md" />
              <Skeleton className="h-9 w-28 rounded-md" />
            </div>
            {[0, 1].map((index) => (
              <div key={index} className="space-y-2 border-l-2 border-border/60 pl-3">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-4/5" />
              </div>
            ))}
          </div>
        </div>
        {!embedded ? (
          <div className="lg:hidden fixed inset-x-0 bottom-0 border-t border-border/60 bg-background/95 px-4 py-2.5 flex justify-between z-20 gap-2">
            <Skeleton className="size-10 shrink-0 rounded-md" />
            <Skeleton className="size-10 shrink-0 rounded-md" />
          </div>
        ) : null}
      </div>
    </CourseSkeletonRegion>
  );
}

export function CourseMasteryContentSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-mastery-content-skeleton" announce={announce}>
      <div className="space-y-(--major-gap)">
        <div className="flex flex-wrap items-center justify-between gap-(--related-gap)">
          <div className="min-w-0 flex-1 basis-60 space-y-1.5">
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-6 w-2/3 max-w-sm" />
            <Skeleton className="h-3.5 w-40" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </div>
          <Skeleton className="h-8 w-24 shrink-0 rounded-md" />
        </div>
        <div className="space-y-(--compact-gap)">
          <CourseSkeletonSectionHeader showMeta={false} />
          <div className="divide-y divide-border/50 border-b border-border/50">
            {[0, 1, 2].map((index) => (
              <div key={index}>
                <div className="flex min-h-11 items-center justify-between gap-(--compact-gap)">
                  <Skeleton className="h-4 w-2/5 max-w-xs" />
                  <div className="flex shrink-0 items-center gap-2">
                    <Skeleton className="h-3.5 w-16" />
                    <Skeleton className="size-4" />
                  </div>
                </div>
                {index === 0 && (
                  <div className="divide-y divide-border/30 pb-1">
                    {[0, 1].map((nestedIndex) => (
                      <div
                        key={nestedIndex}
                        className="flex items-center justify-between gap-(--compact-gap) py-2 pl-4"
                      >
                        <Skeleton className="h-3.5 w-40 max-w-full" />
                        <Skeleton className="h-3.5 w-12 shrink-0" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

export function CourseProgressContentSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-progress-content-skeleton" announce={announce}>
      <div className="space-y-(--major-gap)">
        <StudyStatisticsSkeleton />
        <div className="grid min-w-0 gap-y-(--major-gap) lg:grid-cols-12 lg:gap-x-(--reading-section-gap)">
          <div className="min-w-0 lg:col-span-7">
            <RecentActivitySkeleton />
          </div>
          <div className="min-w-0 space-y-(--compact-gap) lg:col-span-5">
            <CourseSkeletonSectionHeader showMeta={false} />
            <div className="divide-y divide-border/50">
              {[0, 1].map((index) => (
                <div key={index} className="flex min-h-11 items-center gap-3 py-(--row-padding)">
                  <Skeleton className="size-4 shrink-0" />
                  <Skeleton className="h-4 w-36 max-w-full" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

export function CourseLeaderboardContentSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-leaderboard-skeleton" announce={announce}>
      <div className="space-y-(--section-gap)">
        <section className="min-w-0 space-y-(--compact-gap)">
          <CourseSkeletonSectionHeader showMeta={false} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Skeleton className="h-4 w-44 max-w-full" />
            <div className="flex shrink-0 items-center gap-2">
              <Skeleton className="size-5 shrink-0" />
              <Skeleton className="h-5 w-14 shrink-0" />
            </div>
          </div>
        </section>
        <section className="min-w-0 space-y-(--compact-gap)">
          <CourseSkeletonSectionHeader showMeta={false} />
          <ol className="divide-y divide-border/50">
            {[0, 1, 2].map((index) => (
              <li key={index} className="flex items-start gap-3 py-(--row-padding)">
                <Skeleton className="size-8 shrink-0 rounded-lg" />
                <Skeleton className="size-10 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-36 max-w-full" />
                  <Skeleton className="mt-1 h-3 w-48 max-w-full" />
                  <Skeleton className="mt-0.5 h-3 w-40 max-w-full" />
                </div>
                <Skeleton className="h-5 w-14 shrink-0" />
              </li>
            ))}
          </ol>
        </section>
      </div>
    </CourseSkeletonRegion>
  );
}
