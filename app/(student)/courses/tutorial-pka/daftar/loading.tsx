import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { TutorialPkaDaftarSkeleton } from "@/components/course/skeletons/tutorial-pka";

export default function TutorialPkaDaftarLoading() {
  return (
    <CourseRouteLoadingShell>
      <TutorialPkaDaftarSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
