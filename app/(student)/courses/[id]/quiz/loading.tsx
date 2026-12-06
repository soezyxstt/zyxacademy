import { CourseRouteLoadingShell, CourseSkeletonTabStrip } from "@/components/course/skeletons/primitives";
import { CourseQuizListSkeleton } from "@/components/course/skeletons/assessments";

export default function CourseQuizLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseSkeletonTabStrip count={3} widths={["w-16", "w-14", "w-20"]} />
      <CourseQuizListSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
