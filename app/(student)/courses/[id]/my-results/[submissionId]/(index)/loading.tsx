import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { Skeleton } from "@/components/ui/skeleton";
import { CourseAttemptReviewSkeleton } from "@/components/course/skeletons/assessments";

export default function CourseMyResultDetailLoading() {
  return (
    <CourseRouteLoadingShell>
      <div className="mb-(--section-gap) flex justify-end">
        <Skeleton className="h-9 w-28 rounded-md" />
      </div>
      <CourseAttemptReviewSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
