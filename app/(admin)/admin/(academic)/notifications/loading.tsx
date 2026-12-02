import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export default function NotificationsLoading() {
  return <AdminLoadingStatus className="space-y-4"><div className="flex items-center gap-3 border-b border-border pb-4"><Skeleton className="size-9" /><Skeleton className="h-7 w-40" /></div><div className="max-w-3xl space-y-3"><Skeleton className="h-5 w-32" /><div className="space-y-4 border-b border-border pb-4">{Array.from({ length: 5 }, (_, i) => <div key={i} className="space-y-2"><Skeleton className="h-4 w-24" /><Skeleton className={i === 3 ? "h-24 w-full" : "h-9 w-full"} /></div>)}<Skeleton className="h-9 w-28" /></div></div><Skeleton className="h-5 w-36" /><div className="divide-y divide-border border-y border-border">{Array.from({ length: 3 }, (_, i) => <div key={i} className="space-y-2 p-4"><Skeleton className="h-4 w-48" /><Skeleton className="h-3 w-64 max-w-full" /></div>)}</div></AdminLoadingStatus>;
}
