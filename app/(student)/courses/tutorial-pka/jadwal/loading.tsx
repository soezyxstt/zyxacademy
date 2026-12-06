import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { TutorialPkaJadwalSkeleton } from "@/components/course/skeletons/tutorial-pka";

export default function TutorialPkaJadwalLoading() {
  return (
    <CourseRouteLoadingShell>
      <TutorialPkaJadwalSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
