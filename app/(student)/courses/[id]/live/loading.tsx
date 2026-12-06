import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseLiveJoinSkeleton } from "@/components/course/skeletons/core-content";

export default function CourseLiveLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseLiveJoinSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
