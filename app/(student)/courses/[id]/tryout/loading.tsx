import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseTryoutListSkeleton } from "@/components/course/skeletons/assessments";

export default function CourseTryoutLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseTryoutListSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
