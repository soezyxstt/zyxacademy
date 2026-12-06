import { Skeleton } from "@/components/ui/skeleton";
import {
  CourseSkeletonRegion,
  CourseSkeletonSectionHeader,
} from "@/components/course/skeletons/primitives";

type AnnounceProp = {
  announce?: boolean;
};

export function TutorialPkaHomeSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="tutorial-pka-home-skeleton" announce={announce}>
      <div className="space-y-(--section-gap)">
        <div className="flex items-center gap-(--compact-gap) rounded-xl border border-border/60 bg-card p-(--panel-padding)">
          <Skeleton className="size-9 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-4 w-64 max-w-full" />
            <Skeleton className="h-3.5 w-48 max-w-full" />
          </div>
        </div>

        <section className="space-y-3">
          <CourseSkeletonSectionHeader />
          <div className="divide-y divide-border/50">
            <div className="py-(--row-padding)">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Skeleton className="h-4 w-48 max-w-[70%]" />
                <Skeleton className="h-3.5 w-28 shrink-0" />
              </div>
              <div className="mt-2 space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-4/5 max-w-full" />
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <CourseSkeletonSectionHeader />
          <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 pb-2">
            <div className="min-w-0 flex-1 basis-48 space-y-1.5">
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="h-3.5 w-40 max-w-full" />
            </div>
            <Skeleton className="ml-auto h-8 w-24 shrink-0 rounded-md" />
          </div>
        </section>

        <section className="space-y-3">
          <CourseSkeletonSectionHeader />
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2">
            <div className="min-w-0 flex-1 basis-48 space-y-1.5">
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="h-3.5 w-40 max-w-full" />
            </div>
            <Skeleton className="ml-auto h-8 w-28 shrink-0 rounded-md" />
          </div>
        </section>

        <div className="border-t border-border/50 py-(--row-padding) flex items-center gap-(--compact-gap)">
          <Skeleton className="size-5 shrink-0" />
          <Skeleton className="h-4 w-3/4 max-w-lg" />
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

export function TutorialPkaDaftarSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="tutorial-pka-daftar-skeleton" announce={announce}>
      <div className="flex items-center gap-(--compact-gap) border-b border-border/50 pb-(--row-padding)">
        <Skeleton className="size-5 shrink-0" />
        <Skeleton className="h-5 w-2/3 max-w-md" />
      </div>
    </CourseSkeletonRegion>
  );
}

export function TutorialPkaJadwalSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="tutorial-pka-jadwal-skeleton" announce={announce}>
      <div className="space-y-(--compact-gap)">
        <CourseSkeletonSectionHeader />
        <div className="divide-y divide-border/50">
          {[0, 1, 2, 3, 4].map((index) => (
            <div
              key={index}
              className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 py-(--row-padding)"
            >
              <div className="flex min-w-0 flex-1 basis-48 items-start gap-3">
                <Skeleton className="size-8 shrink-0 rounded-md" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-48 max-w-full" />
                  <Skeleton className="h-3.5 w-40 max-w-full" />
                </div>
              </div>
              <Skeleton className="ml-auto h-8 w-24 shrink-0 rounded-md" />
            </div>
          ))}
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

export function TutorialPkaLaporanSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="tutorial-pka-laporan-skeleton" announce={announce}>
      <div className="space-y-(--major-gap)">
        <div className="divide-y divide-border/50">
          {[0, 1, 2].map((index) => (
            <div key={index} className="min-w-0 py-(--row-padding)">
              <div className="flex flex-wrap items-baseline justify-between gap-x-(--related-gap) gap-y-1">
                <Skeleton className="h-4 w-36 max-w-full" />
                <Skeleton className="h-3.5 w-16 shrink-0" />
              </div>
              <div className="mt-1 flex items-start gap-2">
                <Skeleton className="mt-0.5 size-4 shrink-0" />
                <div className="min-w-0 flex-1 space-y-1">
                  <Skeleton className="h-4 w-40 max-w-full" />
                  <Skeleton className="h-3.5 w-2/3 max-w-full" />
                </div>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Skeleton className="size-4 shrink-0" />
          <Skeleton className="h-4 w-3/4 max-w-lg" />
        </div>
      </div>
    </CourseSkeletonRegion>
  );
}

export function TutorialPkaSimulasiStageSkeleton({ announce = true }: AnnounceProp) {
  return (
    <CourseSkeletonRegion testId="tutorial-pka-simulasi-stage-skeleton" announce={announce}>
      <div className="border-t border-border/50 py-(--row-padding) space-y-(--compact-gap)">
        <Skeleton className="h-7 w-2/3 max-w-md" />
        <div className="space-y-2">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6 max-w-full" />
        </div>
        <Skeleton className="mt-(--related-gap) h-10 w-36 max-w-full rounded-md" />
      </div>
    </CourseSkeletonRegion>
  );
}
