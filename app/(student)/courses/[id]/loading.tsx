import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseOverviewContentSkeleton } from "@/components/course/skeletons/core-content";

export default function CourseLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseOverviewContentSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
