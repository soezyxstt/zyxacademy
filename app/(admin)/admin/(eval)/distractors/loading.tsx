import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export default function DistractorsLoading() {
  return (
    <AdminLoadingStatus className="space-y-5">
      <div className="divide-y divide-border/60 border-y border-border/60" aria-hidden="true">
        {Array.from({ length: 2 }, (_, i) => (
          <section key={i} className="space-y-(--compact-gap) py-(--related-gap)">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <Skeleton className="h-5 w-4/5 min-w-0 flex-1" />
              <Skeleton className="h-4 w-16 shrink-0" />
            </div>
            <Skeleton className="h-3 w-32" />
            <div className="space-y-2">
              {Array.from({ length: 4 }, (_, j) => (
                <div key={j} className="space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-4 w-10 shrink-0" />
                  </div>
                  <Skeleton className="h-1.5 w-full" />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}
