import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import {
  DashboardGamificationSkeleton,
  DashboardPrimaryLearningSkeleton,
  DashboardSectionSkeleton,
  DashboardTodayPlanSkeleton,
} from "../dashboard-skeletons";

// Desktop keeps the two-column anatomy (primary: activeAndReading +
// weakConcepts; secondary: todayPlan, gamification, reviewQueue,
// availableAssessments, recommendedCourses). On mobile the ready feed order is
// todayPlan, gamification, activeAndReading, reviewQueue,
// availableAssessments, weakConcepts, recommendedCourses, so the column
// wrappers dissolve (`contents`) and the blocks take that order instead of
// stacking column by column.
export default function DashboardLoading() {
  return (
    <ApplicationPage role="status" spacing="space-y-0" className="pb-16">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <div className="grid w-full min-w-0 gap-8 md:gap-10 lg:grid-cols-12" aria-hidden="true">
        <div className="contents min-w-0 md:block md:space-y-10 lg:col-span-7">
          <div className="order-3 md:order-none">
            <DashboardPrimaryLearningSkeleton count={2} />
          </div>
          <div className="order-6 md:order-none">
            <DashboardSectionSkeleton rows={2} />
          </div>
        </div>
        <div className="contents min-w-0 md:block md:space-y-10 lg:col-span-5 lg:border-l lg:border-border/35 lg:pl-10">
          <div className="order-1 md:order-none">
            <DashboardTodayPlanSkeleton firstName="" />
          </div>
          <div className="order-2 md:order-none">
            <DashboardGamificationSkeleton />
          </div>
          <div className="order-[4] md:order-none">
            <DashboardSectionSkeleton rows={3} />
          </div>
          <div className="order-5 md:order-none">
            <DashboardSectionSkeleton rows={2} />
          </div>
          <div className="order-7 md:order-none">
            <DashboardSectionSkeleton rows={2} />
          </div>
        </div>
      </div>
    </ApplicationPage>
  );
}
