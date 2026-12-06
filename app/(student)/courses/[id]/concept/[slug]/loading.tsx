import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseConceptExplorerSkeleton } from "@/components/course/skeletons/core-content";

export default function CourseConceptLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseConceptExplorerSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
