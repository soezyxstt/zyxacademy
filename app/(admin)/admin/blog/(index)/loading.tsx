import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export default function BlogLoading() {
  return (
    <AdminLoadingStatus className="space-y-5">
      <div className="flex justify-end" aria-hidden="true">
        <Skeleton className="size-9 shrink-0" />
      </div>
      <div className="divide-y divide-border/60 border-y border-border md:hidden" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="space-y-2 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <Skeleton className="size-8 shrink-0" />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden divide-y divide-border/60 border-y border-border/60 md:block" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-4 py-3">
            <Skeleton className="h-4 min-w-0 flex-1" />
            <Skeleton className="h-3 w-24 shrink-0" />
            <Skeleton className="h-5 w-16 shrink-0" />
            <Skeleton className="size-8 shrink-0" />
          </div>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}
