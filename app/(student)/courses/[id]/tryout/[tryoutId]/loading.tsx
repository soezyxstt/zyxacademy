import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { Skeleton } from "@/components/ui/skeleton";
import { TryoutFormPendingSkeleton } from "@/components/course/tryout-form";

export default function CourseTryoutDetailLoading() {
  return (
    <CourseRouteLoadingShell>
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-border/50 pb-2.5">
        <Skeleton className="h-3.5 w-40 max-w-full" />
        <Skeleton className="h-3.5 w-16 shrink-0" />
      </div>
      <TryoutFormPendingSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
