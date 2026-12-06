import { CourseRouteLoadingShell, CourseSkeletonTabStrip } from "@/components/course/skeletons/primitives";
import { CourseLeaderboardContentSkeleton } from "@/components/course/skeletons/assessments";

export default function CourseLeaderboardLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseSkeletonTabStrip count={2} widths={["w-16", "w-20"]} />
      <CourseLeaderboardContentSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
