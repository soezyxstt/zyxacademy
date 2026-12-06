import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseStudyPathSkeleton } from "@/components/course/skeletons/core-content";

export default function CourseStudyPathLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseStudyPathSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
