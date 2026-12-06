import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

function StatStripSkeleton({ count }: { count: number }) {
  return (
    <div className="flex flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-baseline justify-between gap-3 py-1.5 sm:inline-flex sm:justify-start sm:gap-2 sm:py-0">
          <Skeleton className="h-3.5 w-20 max-w-full" />
          <Skeleton className="h-4 w-12 shrink-0" />
        </div>
      ))}
    </div>
  );
}

export default function Loading() {
  return (
    <AdminLoadingStatus className="space-y-8 md:space-y-10">
      <div className="mb-2 flex justify-end" aria-hidden="true">
        <Skeleton className="h-9 w-36 max-w-full shrink-0" />
      </div>
      <StatStripSkeleton count={4} />
      <div className="grid min-w-0 gap-8 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] xl:gap-(--section-gap)" aria-hidden="true">
        <div className="min-w-0 space-y-(--compact-gap)">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-56 w-full md:h-72" />
        </div>
        <div className="min-w-0 space-y-2">
          <Skeleton className="h-5 w-32" />
          <div className="divide-y divide-border/30">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center justify-between gap-(--compact-gap) py-2">
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
                <Skeleton className="h-4 w-12 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="space-y-3" aria-hidden="true">
        <Skeleton className="h-5 w-32" />
        <div className="hidden divide-y divide-border/60 border-y border-border/60 md:block">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-4 px-4 py-3">
              <Skeleton className="h-4 w-6 shrink-0" />
              <Skeleton className="h-4 min-w-0 flex-1" />
              <Skeleton className="h-4 w-16 shrink-0" />
              <Skeleton className="h-4 w-16 shrink-0" />
              <Skeleton className="h-4 w-20 shrink-0" />
            </div>
          ))}
        </div>
        <div className="divide-y divide-border/30 border-y border-border/60 md:hidden">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-4 w-12 shrink-0" />
            </div>
          ))}
        </div>
      </div>
      <Skeleton className="h-4 w-80 max-w-full" aria-hidden="true" />
    </AdminLoadingStatus>
  );
}
