import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseProgressContentSkeleton } from "@/components/course/skeletons/assessments";

export default function CourseProgressLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseProgressContentSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
