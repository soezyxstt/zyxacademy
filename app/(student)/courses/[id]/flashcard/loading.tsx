import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseFlashcardSkeleton } from "@/components/course/skeletons/assessments";

export default function CourseFlashcardLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseFlashcardSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
