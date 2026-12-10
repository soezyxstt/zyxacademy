import { Skeleton } from "@/components/ui/skeleton";
import { studentSectionClass } from "@/components/course/course-surfaces";
import { cn } from "@/lib/utils";
import {
  CourseSkeletonRegion,
  CourseSkeletonSectionHeader,
  CourseSkeletonTabStrip,
  CourseSkeletonToolbar,
} from "@/components/course/skeletons/primitives";

type AnnounceProp = {
  announce?: boolean;
};

function CatalogRows({ count }: { count: number }) {
  return (
    <div>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-start gap-3 py-(--row-padding)">
          <Skeleton className="mt-0.5 size-9 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-5 w-3/4 max-w-full" />
            <Skeleton className="mt-0.5 h-3 w-2/5 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function CourseCatalogSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion announce={announce}>
      <CourseSkeletonTabStrip count={4} widths={["w-16", "w-20", "w-14", "w-24"]} />
      <div className="space-y-(--section-gap)">
        <section className="space-y-1">
          <CourseSkeletonSectionHeader />
          <CatalogRows count={4} />
        </section>
        <section className="space-y-1">
          <CourseSkeletonSectionHeader />
          <CatalogRows count={3} />
        </section>
      </div>
      <Skeleton className="mt-10 h-4 w-64 max-w-full" />
    </CourseSkeletonRegion>
  );
}

export function CourseOverviewPrimaryActionsSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-overview-highlights-skeleton" announce={announce}>
      <div className="@container/course-actions mb-6">
        <div className="grid grid-cols-1 gap-2.5 @min-[36rem]/course-actions:grid-cols-3 @min-[36rem]/course-actions:gap-3">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className="flex min-w-0 items-center gap-3 rounded-xl border border-border/60 bg-card/70 px-3.5 py-3"
            >
              <Skeleton className="size-9 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1">
                <Skeleton className="h-5 w-16 max-w-full" />
                <Skeleton className="mt-0.5 h-4 w-24 max-w-full" />
              </div>
              <Skeleton className="size-4 shrink-0" />
            </div>
          ))}
        </div>
      </div>
      <div className="mb-6 text-left" aria-hidden="true">
        <div className="mb-1.5 flex items-center gap-1.5">
          <Skeleton className="size-3.5 shrink-0" />
          <Skeleton className="h-4 w-28 max-w-full" />
        </div>
        <div className="flex items-center gap-3 rounded-lg px-2.5 py-2.5">
          <Skeleton className="size-7 shrink-0 rounded-lg" />
          <Skeleton className="h-5 min-w-0 flex-1" />
          <Skeleton className="size-4 shrink-0" />
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

export function CourseChapterOutlineSkeleton({
  announce = true,
  rows = 4,
}: AnnounceProp & { rows?: number }) {
  return (
    <CourseSkeletonRegion testId="course-chapter-outline-skeleton" announce={announce}>
      <section className="mt-(--section-gap)">
        <CourseSkeletonSectionHeader />
        <ul className="divide-y divide-border/50">
          {Array.from({ length: rows }, (_, index) => (
            <li key={index} className="flex items-center gap-3 py-(--row-padding)">
              <Skeleton className="size-7 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1">
                <Skeleton className="h-4 w-3/5 max-w-full" />
                <div className="mt-0.5 flex flex-wrap items-center gap-2">
                  <Skeleton className="h-3.5 w-24 max-w-full" />
                  {index < 2 && (
                    <span className="inline-block h-1 w-14 overflow-hidden rounded-sm bg-muted" aria-hidden="true">
                      <span className="block h-full w-1/2 rounded-sm bg-primary/50" />
                    </span>
                  )}
                </div>
              </div>
              <Skeleton className="size-4 shrink-0" />
            </li>
          ))}
        </ul>
      </section>
    </CourseSkeletonRegion>
  );
}

export function CourseOverviewContentSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-overview-content-skeleton" announce={announce}>
      <CourseOverviewPrimaryActionsSkeleton announce={false} />
      <div className="mb-6">
        <CourseChapterOutlineSkeleton announce={false} />
      </div>
      <div className="grid grid-cols-2 gap-2 border-t border-border/50 pt-(--related-gap) md:hidden">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <div
            key={index}
            className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-xl border border-border/60 bg-card/70 px-3 py-2"
          >
            <Skeleton className="size-7 shrink-0 rounded-md" />
            <Skeleton className="h-4 min-w-0 flex-1" />
          </div>
        ))}
      </div>
    </CourseSkeletonRegion>
  );
}

function MaterialChapterHeader({ expanded = false }: { expanded?: boolean }) {
  return (
    <div
      className={cn(
        "flex w-full items-center gap-2.5 px-2.5 py-3 sm:gap-3 sm:px-3.5",
        !expanded && "border-b border-border/50",
      )}
    >
      <Skeleton className="h-5 w-12 shrink-0 rounded-md sm:w-14" />
      <Skeleton className="h-5 min-w-0 flex-1 max-w-md" />
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <Skeleton className="h-4 w-14" />
        <Skeleton className="size-4 shrink-0" />
      </div>
    </div>
  );
}

export function CourseMaterialListSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-material-list-skeleton" announce={announce}>
      <div className="space-y-(--compact-gap)">
        <CourseSkeletonTabStrip count={5} widths={["w-16", "w-14", "w-20", "w-14", "w-24"]} />
        <div>
          <div className="border-b border-border/50">
            <MaterialChapterHeader expanded />
            <div className="divide-y divide-border/50 pb-1.5">
              {[0, 1, 2].map((index) => (
                <div
                  key={index}
                  className="flex min-w-0 items-center gap-3 px-2.5 py-2.5 sm:px-3.5"
                >
                  <Skeleton className="aspect-[16/10] w-20 shrink-0 rounded-lg border border-border/60 sm:w-28" />
                  <div className="min-w-0 flex-1">
                    <Skeleton className="h-5 w-3/4 max-w-full" />
                    <Skeleton className="mt-1 h-3 w-40 max-w-[70%]" />
                  </div>
                  <Skeleton className="size-4 shrink-0" />
                </div>
              ))}
            </div>
          </div>
          {[0, 1, 2, 3].map((index) => (
            <MaterialChapterHeader key={index} />
          ))}
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

type MaterialReaderContentSkeletonProps = {
  courseId?: string;
  courseTitle?: string;
  backHref?: string;
  showHeader?: boolean;
  hideHeader?: boolean;
  announce?: boolean;
};

export function MaterialReaderContentSkeleton({
  showHeader = true,
  hideHeader = false,
  announce = true,
}: MaterialReaderContentSkeletonProps) {
  const renderHeader = !hideHeader && showHeader;
  return (
    <CourseSkeletonRegion testId="material-reader-skeleton" announce={announce}>
      <div className="flex min-h-svh w-full flex-col bg-background">
        {renderHeader && (
          <header className="sticky top-0 z-30 border-b border-border/60 bg-background/95 backdrop-blur">
            <div className="flex items-center justify-between gap-3 px-4 py-2 sm:px-6">
              <div className="min-w-0 flex-1">
                <Skeleton className="h-4 w-48 max-w-[55%]" />
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <div className="flex items-center gap-2 md:hidden">
                  {[0, 1, 2].map((index) => (
                    <Skeleton key={index} className="size-8 rounded-md" />
                  ))}
                </div>
                <div className="hidden items-center gap-2 md:flex">
                  {[0, 1, 2, 3, 4].map((index) => (
                    <Skeleton key={index} className="size-8 rounded-md" />
                  ))}
                </div>
              </div>
            </div>
            <div className="h-0.5 w-full bg-muted">
              <div className="h-full w-1/3 bg-primary/50" />
            </div>
          </header>
        )}
        <div className="flex min-w-0 flex-1">
          <main className="min-w-0 flex-1 pt-3.5 pb-28 sm:pt-6 sm:pb-32">
            <div className="mx-auto max-w-4xl space-y-(--section-gap) px-4 sm:px-8 lg:px-10">
              <div className="space-y-3 border-b border-border/60 pb-4">
                <Skeleton className="h-6 w-40 max-w-full" />
                <Skeleton className="h-4 w-2/5 max-w-full" />
                <div className="space-y-2 pt-1">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-11/12" />
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="h-4 w-3/5" />
                </div>
              </div>
              <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-(--panel-padding)">
                <Skeleton className="h-4 w-40 max-w-full" />
                <div className="space-y-2">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-11/12" />
                  <Skeleton className="h-4 w-3/4" />
                </div>
              </div>
              <div className="space-y-3">
                <Skeleton className="h-6 w-1/2 max-w-full" />
                <div className="space-y-2">
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-4 w-5/6" />
                  <Skeleton className="h-4 w-4/5" />
                  <Skeleton className="h-4 w-2/3" />
                </div>
              </div>
            </div>
          </main>
          <aside className="sticky top-[49px] hidden h-[calc(100svh-49px)] w-64 shrink-0 flex-col border-l border-border/50 md:flex lg:w-68">
            <div className="flex items-center justify-between border-b border-border/50 px-3 py-2">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="size-7 shrink-0 rounded-md" />
            </div>
            <div className="space-y-1 px-3 py-3">
              {["w-4/5", "w-3/5", "w-2/3", "w-1/2", "w-3/5", "w-2/5"].map((width, index) => (
                <div key={index} className={cn("px-2 py-1.5", index > 1 && index < 4 && "ml-4")}>
                  <Skeleton className={cn("h-3.5 max-w-full", width)} />
                </div>
              ))}
            </div>
          </aside>
        </div>
        <div className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-2 border-t border-border/60 bg-background/95 px-4 py-2.5 md:hidden">
          <Skeleton className="size-10 shrink-0 rounded-md" />
          <Skeleton className="h-10 flex-1 max-w-44 rounded-md" />
          <Skeleton className="size-10 shrink-0 rounded-md" />
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

function VideoPlaylist({ rows }: { rows: number }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3 border-b border-border/50 pb-2">
        <Skeleton className="h-5 w-52 max-w-[55%]" />
        <div className="flex shrink-0 items-center gap-2">
          <Skeleton className="h-3 w-14" />
          <Skeleton className="size-4 shrink-0" />
        </div>
      </div>
      <div className="divide-y divide-border/50">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex items-center gap-3 py-(--row-padding)">
            <Skeleton className="aspect-video w-28 shrink-0 rounded-lg border border-border/60 sm:w-36" />
            <div className="min-w-0 flex-1">
              <Skeleton className="h-5 w-2/3 max-w-full" />
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <Skeleton className="h-4 w-16 shrink-0" />
                <Skeleton className="h-3.5 w-36 max-w-full" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function CourseVideoListSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-video-list-skeleton" announce={announce}>
      <div className="space-y-(--section-gap)">
        <CourseSkeletonToolbar>
          <Skeleton className="size-9 shrink-0" />
          <Skeleton className="h-9 w-44 max-w-full" />
        </CourseSkeletonToolbar>
        <VideoPlaylist rows={3} />
        <VideoPlaylist rows={2} />
      </div>
    </CourseSkeletonRegion>
  );
}

export function CourseConceptExplorerSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-concept-explorer-skeleton" announce={announce}>
      <div className="space-y-(--reading-section-gap)">
        <div className={studentSectionClass("space-y-(--related-gap)")}>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Skeleton className="h-6 w-48 max-w-full" />
            <div className="flex items-center gap-2">
              <Skeleton className="h-1.5 w-24 rounded-md sm:w-32" />
              <Skeleton className="h-4 w-8" />
            </div>
          </div>
          {[0, 1].map((group) => (
            <div key={group} className="space-y-1.5">
              <Skeleton className="h-3 w-24" />
              <div className="flex flex-wrap gap-2">
                <Skeleton className="h-6 w-20 max-w-full rounded-md" />
                <Skeleton className="h-6 w-28 max-w-full rounded-md" />
                <Skeleton className="h-6 w-16 max-w-full rounded-md" />
              </div>
            </div>
          ))}
        </div>
        {[0, 1, 2].map((section) => (
          <section key={section}>
            <div className="mb-(--compact-gap)">
              <Skeleton className="h-6 w-36 max-w-full" />
            </div>
            <div className="divide-y divide-border/50 border-t border-border/50">
              {[0, 1].map((item) => (
                <div key={item} className="py-(--row-padding)">
                  <Skeleton className="mb-1.5 h-5 w-2/5 max-w-full" />
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-11/12" />
                    <Skeleton className="h-4 w-3/4" />
                  </div>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </CourseSkeletonRegion>
  );
}

export function CourseStudyPathSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-study-path-skeleton" announce={announce}>
      <div className="space-y-(--related-gap)">
        <div className="flex flex-wrap items-center gap-2 border-b border-border/50 pb-3">
          <Skeleton className="h-4 w-28 max-w-full" />
          <Skeleton className="h-9 w-16 rounded-md" />
          <Skeleton className="h-4 w-10" />
          <Skeleton className="h-9 w-24 shrink-0 rounded-md" />
        </div>
        <section className="grid gap-3 border-l-2 border-border/60 py-2 pl-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
          <div className="min-w-0">
            <Skeleton className="h-3.5 w-28 max-w-full" />
            <Skeleton className="mt-1 h-6 w-3/5 max-w-full" />
            <Skeleton className="mt-1 h-3.5 w-44 max-w-full" />
          </div>
          <Skeleton className="h-9 w-24 shrink-0 justify-self-end rounded-md" />
        </section>
        <div className="divide-y divide-border/50 border-y border-border/50">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <Skeleton className="size-4 shrink-0" />
                <Skeleton className="h-4 w-52 max-w-full" />
              </div>
              <Skeleton className="h-3.5 w-28 shrink-0" />
            </div>
            <div className="divide-y divide-border/50 border-t border-border/50">
              {[0, 1, 2].map((step) => (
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
          {[0, 1].map((chapter) => (
            <div key={chapter} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <Skeleton className="size-4 shrink-0" />
                <Skeleton className="h-4 w-48 max-w-full" />
              </div>
              <Skeleton className="h-3.5 w-28 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

export function CourseLiveJoinSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="course-live-join-skeleton" announce={announce}>
      <div className="max-w-md space-y-(--related-gap) py-(--group-gap)">
        <Skeleton className="h-5 w-44 max-w-[75%]" />
        <div className="flex gap-2">
          <Skeleton className="h-10 min-w-0 flex-1 rounded-md" />
          <Skeleton className="h-9 w-20 shrink-0 rounded-md" />
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}
