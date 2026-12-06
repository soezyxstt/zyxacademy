import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <AdminLoadingStatus className="space-y-5">
      <div className="mb-2 flex justify-end gap-2" aria-hidden="true">
        <Skeleton className="h-9 w-28 max-w-full shrink-0" />
        <Skeleton className="size-9 shrink-0" />
      </div>
      <div className="min-w-0 space-y-8 md:space-y-10">
        <div className="flex flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-baseline justify-between gap-3 py-1.5 sm:inline-flex sm:justify-start sm:gap-2 sm:py-0">
              <Skeleton className="h-3.5 w-20 max-w-full" />
              <Skeleton className="h-4 w-12 shrink-0" />
            </div>
          ))}
        </div>
        <div className="grid min-w-0 gap-8 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] xl:gap-(--section-gap)" aria-hidden="true">
          <div className="min-w-0 space-y-(--compact-gap)">
            <Skeleton className="h-5 w-40 max-w-full" />
            <Skeleton className="h-56 w-full md:h-72" />
          </div>
          <div className="min-w-0 space-y-2">
            <Skeleton className="h-5 w-32" />
            <div className="divide-y divide-border/30">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-(--compact-gap) py-2">
                  <Skeleton className="h-3 w-4" />
                  <div className="min-w-0 space-y-2">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                  <Skeleton className="h-4 w-10 shrink-0" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AdminLoadingStatus>
  );
}
