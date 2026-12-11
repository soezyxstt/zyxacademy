import { CourseRouteLoadingShell } from "@/components/course/skeletons/primitives";
import { CourseQuizGatewaySkeleton } from "@/components/course/skeletons/assessments";

export default function CourseQuizGatewayLoading() {
  return (
    <CourseRouteLoadingShell>
      <CourseQuizGatewaySkeleton announce={false} />
    </CourseRouteLoadingShell>
  );
}
