import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseMaterialListSkeleton } from "@/components/course/skeletons/core-content";

export default function TutorialPkaMaterialLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseMaterialListSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
