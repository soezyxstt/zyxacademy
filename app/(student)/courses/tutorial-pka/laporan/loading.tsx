import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { TutorialPkaLaporanSkeleton } from "@/components/course/skeletons/tutorial-pka";

export default function TutorialPkaLaporanLoading() {
  return (
    <CourseRouteLoadingShell>
      <TutorialPkaLaporanSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
