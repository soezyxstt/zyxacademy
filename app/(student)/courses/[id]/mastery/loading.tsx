import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseMasteryContentSkeleton } from "@/components/course/skeletons/assessments";

export default function CourseMasteryLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseMasteryContentSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
