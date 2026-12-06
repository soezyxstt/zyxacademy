import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseMaterialListSkeleton } from "@/components/course/skeletons/core-content";

export default function CourseMaterialLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseMaterialListSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
