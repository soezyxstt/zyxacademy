import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CoursePlaygroundSkeleton } from "@/components/course/skeletons/assessments";

export default function CoursePlaygroundLoading() {
  return (
    <CourseRouteLoadingShell>
      <CoursePlaygroundSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
