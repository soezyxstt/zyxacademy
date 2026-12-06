import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseVideoListSkeleton } from "@/components/course/skeletons/core-content";

export default function CourseVideoLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseVideoListSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
