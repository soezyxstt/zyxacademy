import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { CourseLoadingHeader } from "@/components/admin/course-detail/course-loading-header";
import { Skeleton } from "@/components/ui/skeleton";

export default function SettingsLoading() {
  return (
    <AdminLoadingStatus className="min-w-0 space-y-(--compact-gap)">
      <CourseLoadingHeader />
      <div className="max-w-4xl space-y-(--section-gap)" aria-hidden="true">
        <div className="space-y-(--compact-gap) border-b border-border/60 pb-(--section-gap)">
          <Skeleton className="h-6 w-36" />
          <div className="grid gap-3 md:grid-cols-2">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="space-y-1.5">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-9 w-full" />
              </div>
            ))}
          </div>
          <Skeleton className="h-9 w-24 max-w-full" />
        </div>
        <div className="space-y-(--compact-gap) border-b border-border/60 pb-(--section-gap)">
          <Skeleton className="h-6 w-40 max-w-full" />
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-9 w-32 max-w-full" />
        </div>
      </div>
    </AdminLoadingStatus>
  );
}
