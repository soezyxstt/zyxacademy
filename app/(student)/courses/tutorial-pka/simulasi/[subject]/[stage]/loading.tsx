import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { TutorialPkaSimulasiStageSkeleton } from "@/components/course/skeletons/tutorial-pka";

export default function TutorialPkaSimulasiStageLoading() {
  return (
    <CourseRouteLoadingShell>
      <TutorialPkaSimulasiStageSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
