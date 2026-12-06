import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { QuizAnalyticsLoadingSkeleton } from "@/components/course/quiz-analytics-view";

export default function CourseMyResultSummaryLoading() {
  return (
    <CourseRouteLoadingShell slimBar="back">
      <QuizAnalyticsLoadingSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
