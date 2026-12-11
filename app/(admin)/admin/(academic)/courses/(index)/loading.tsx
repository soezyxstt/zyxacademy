import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export default function CoursesLoading() {
  return (
    <AdminLoadingStatus className="@container/courses min-w-0 space-y-(--related-gap)">
      <div className="flex flex-wrap items-center gap-2" aria-hidden="true">
        <Skeleton className="size-9 shrink-0" />
        <Skeleton className="h-9 w-44 max-w-full shrink-0" />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Skeleton className="h-9 w-[4.5rem]" />
          <Skeleton className="size-9 shrink-0" />
        </div>
      </div>
      <div className="divide-y divide-border/60 border-y border-border/60 md:hidden" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((item) => (
          <div key={item} className="flex items-start justify-between gap-3 py-(--row-padding)">
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-3/4" />
              <div className="flex flex-wrap items-center gap-1.5">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-14" />
                <Skeleton className="h-3 w-12" />
              </div>
              <Skeleton className="h-3 w-2/3" />
            </div>
            <Skeleton className="size-8 shrink-0" />
          </div>
        ))}
      </div>
      <div className="hidden divide-y divide-border/60 border-y border-border/60 md:block" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((item) => (
          <div key={item} className="flex items-center gap-4 px-3.5 py-2.5">
            <Skeleton className="h-4 w-16 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-3 w-1/4" />
            </div>
            <Skeleton className="h-4 w-20 shrink-0" />
            <Skeleton className="h-4 w-10 shrink-0" />
            <Skeleton className="h-4 w-10 shrink-0" />
            <Skeleton className="h-4 w-10 shrink-0" />
            <Skeleton className="size-8 shrink-0" />
          </div>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}
