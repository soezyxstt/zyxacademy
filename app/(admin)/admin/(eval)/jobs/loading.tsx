import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export default function JobsLoading() {
  return (
    <AdminLoadingStatus className="space-y-5">
      <div className="mb-(--compact-gap) flex flex-wrap items-center justify-between gap-2" aria-hidden="true">
        <Skeleton className="h-4 w-28 max-w-full" />
        <Skeleton className="h-9 w-32 shrink-0" />
      </div>
      <div className="divide-y divide-border" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-start gap-4 py-4">
            <Skeleton className="mt-0.5 size-5 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-4 w-48 max-w-full" />
                <Skeleton className="h-5 w-20 shrink-0" />
              </div>
              <Skeleton className="h-3 w-36 max-w-full" />
            </div>
          </div>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}
