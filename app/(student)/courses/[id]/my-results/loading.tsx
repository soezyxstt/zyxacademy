import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseMyResultsListSkeleton } from "@/components/course/skeletons/assessments";

export default function CourseMyResultsLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseMyResultsListSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
