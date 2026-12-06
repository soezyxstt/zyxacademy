import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <AdminLoadingStatus className="w-full space-y-6">
      <div className="flex flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-baseline justify-between gap-3 py-1.5 sm:inline-flex sm:justify-start sm:gap-2 sm:py-0">
            <Skeleton className="h-3.5 w-20 max-w-full" />
            <Skeleton className="h-4 w-12 shrink-0" />
          </div>
        ))}
      </div>
      <div className="w-full space-y-4">
        <div className="flex w-full flex-wrap items-center gap-2" aria-hidden="true">
          <Skeleton className="h-9 min-w-[140px] flex-1" />
          <Skeleton className="h-9 w-32 shrink-0" />
          <Skeleton className="h-9 w-32 shrink-0" />
          <Skeleton className="h-9 w-28 shrink-0" />
        </div>
        <div className="hidden divide-y divide-border/60 border-y border-border/60 md:block" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3">
              <Skeleton className="h-4 w-36 max-w-full" />
              <Skeleton className="h-4 min-w-0 flex-1" />
              <Skeleton className="h-5 w-16 shrink-0" />
              <Skeleton className="h-4 w-20 shrink-0" />
            </div>
          ))}
        </div>
        <div className="divide-y divide-border border-y border-border md:hidden" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-40 max-w-full" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-5 w-16 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </AdminLoadingStatus>
  );
}
