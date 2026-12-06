import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { QuizAnalyticsLoadingSkeleton } from "@/components/course/quiz-analytics-view";

export default function CourseQuizSummaryLoading() {
  return (
    <CourseRouteLoadingShell slimBar="back-actions">
      <QuizAnalyticsLoadingSkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
