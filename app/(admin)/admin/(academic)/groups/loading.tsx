import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export default function GroupsLoading() {
  return (
    <AdminLoadingStatus className="space-y-4">
      <div className="flex flex-wrap items-center gap-2" aria-hidden="true">
        <Skeleton className="size-9 shrink-0" />
        <Skeleton className="h-9 w-32 max-w-full shrink-0" />
        <Skeleton className="h-9 w-32 max-w-full shrink-0" />
        <Skeleton className="h-9 w-32 max-w-full shrink-0" />
        <Skeleton className="size-9 shrink-0" />
        <Skeleton className="size-9 shrink-0" />
      </div>
      <div className="divide-y divide-border/60 border-y border-border/60 md:hidden" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-start justify-between gap-2.5 py-(--row-padding)">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Skeleton className="h-4 w-36 max-w-full" />
                <Skeleton className="h-5 w-16 shrink-0" />
              </div>
              <Skeleton className="h-3 w-48 max-w-full" />
              <Skeleton className="h-3 w-40 max-w-full" />
            </div>
            <Skeleton className="size-8 shrink-0" />
          </div>
        ))}
      </div>
      <div className="hidden divide-y divide-border/60 border-y border-border/60 md:block" aria-hidden="true">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 px-4 py-3">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Skeleton className="h-4 w-36 max-w-full" />
                <Skeleton className="h-5 w-16 shrink-0" />
              </div>
              <Skeleton className="h-3 w-48 max-w-full" />
            </div>
            <Skeleton className="h-4 w-24 shrink-0" />
            <Skeleton className="h-4 w-20 shrink-0" />
            <Skeleton className="size-8 shrink-0" />
          </div>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}
