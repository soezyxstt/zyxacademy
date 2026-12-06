import { Bell, History } from "lucide-react";
import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

function ComposeSkeleton() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className={i === 3 ? "h-24 w-full" : "h-9 w-full"} />
        </div>
      ))}
      <Skeleton className="h-9 w-28 max-w-full" />
    </div>
  );
}

function HistorySkeleton() {
  return (
    <div className="divide-y divide-border/60 border-y border-border/60">
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="flex flex-wrap items-center gap-3 px-4 py-3">
          <Skeleton className="h-4 w-40 max-w-full" />
          <Skeleton className="h-5 w-16 shrink-0" />
          <Skeleton className="h-3 w-24" />
        </div>
      ))}
    </div>
  );
}

export default function NotificationsLoading() {
  return (
    <AdminLoadingStatus className="space-y-4">
      <div className="space-y-4 md:hidden" aria-hidden="true">
        <div className="flex gap-2 border-b border-border pb-2">
          <Skeleton className="h-9 min-w-0 flex-1" />
          <Skeleton className="h-9 min-w-0 flex-1" />
        </div>
        <section className="max-w-3xl">
          <ComposeSkeleton />
        </section>
      </div>
      <div className="hidden space-y-4 md:block" aria-hidden="true">
        <section className="max-w-3xl">
          <div className="mb-3 flex items-center gap-2">
            <Bell className="size-4 text-muted-foreground" aria-hidden />
            <Skeleton className="h-4 w-32 max-w-full" />
          </div>
          <ComposeSkeleton />
        </section>
        <section>
          <div className="mb-3 flex items-center gap-2">
            <History className="size-4 text-muted-foreground" aria-hidden />
            <Skeleton className="h-4 w-24 max-w-full" />
          </div>
          <HistorySkeleton />
        </section>
      </div>
    </AdminLoadingStatus>
  );
}
