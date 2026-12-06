import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export default function QuestionsLoading() {
  return (
    <AdminLoadingStatus className="w-full space-y-4">
      <div className="-mx-(--page-gutter) flex h-10 w-[calc(100%+2*var(--page-gutter))] items-center gap-0.5 border-b border-border/80 px-0 md:px-(--page-gutter)" aria-hidden="true">
        <Skeleton className="h-5 w-32 max-w-full shrink-0" />
        <Skeleton className="h-5 w-32 max-w-full shrink-0" />
        <Skeleton className="ml-auto size-9 shrink-0" />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-2" aria-hidden="true">
        <Skeleton className="h-9 min-w-[140px] flex-1" />
        <Skeleton className="h-9 w-32 shrink-0" />
        <Skeleton className="h-9 w-32 shrink-0" />
        <Skeleton className="h-9 w-28 shrink-0" />
        <Skeleton className="size-9 shrink-0" />
      </div>
      <div className="divide-y divide-border/60 border-y border-border/60" aria-hidden="true">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex items-start gap-3 py-(--row-padding)">
            <Skeleton className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="h-4 w-3/5" />
              <div className="flex flex-wrap gap-2">
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-5 w-16" />
              </div>
            </div>
            <Skeleton className="size-8 shrink-0" />
          </div>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}
