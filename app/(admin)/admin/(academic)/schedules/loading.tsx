import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export default function SchedulesLoading() {
  return (
    <AdminLoadingStatus className="min-w-0 space-y-3">
      <div className="space-y-3 md:hidden" aria-hidden="true">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-9 w-40 max-w-full" />
          <Skeleton className="size-9 shrink-0 rounded-lg" />
        </div>
        <div className="divide-y divide-border/60 border-y border-border/60">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="flex items-start justify-between gap-2 py-(--row-padding)">
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-2/5" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-5 w-16 shrink-0" />
            </div>
          ))}
        </div>
      </div>
      <div className="hidden space-y-3 md:block" aria-hidden="true">
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 w-40 max-w-full" />
          <Skeleton className="size-9 shrink-0" />
          <Skeleton className="size-9 shrink-0" />
          <Skeleton className="size-9 shrink-0" />
          <Skeleton className="h-4 w-36 max-w-full" />
          <Skeleton className="ml-auto h-9 w-28 shrink-0" />
        </div>
        <div className="overflow-hidden border-y border-border/60 bg-card">
          <div className="grid grid-cols-7 divide-x divide-border">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="space-y-4 p-2">
                <Skeleton className="mx-auto h-4 w-full max-w-16" />
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-24 w-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </AdminLoadingStatus>
  );
}
