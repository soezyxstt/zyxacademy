import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { TutorialPkaHomeSkeleton } from "@/components/course/skeletons/tutorial-pka";

export default function TutorialPkaLoading() {
  return (
    <CourseRouteLoadingShell>
      <TutorialPkaHomeSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
