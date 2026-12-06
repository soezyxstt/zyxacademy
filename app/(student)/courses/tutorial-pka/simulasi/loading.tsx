import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseQuizListSkeleton } from "@/components/course/skeletons/assessments";

export default function TutorialPkaSimulasiLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseQuizListSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
