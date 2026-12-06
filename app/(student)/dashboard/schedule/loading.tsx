import { CalendarDays } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { ScheduleCalendarSkeleton } from "./schedule-client";

export default function StudentScheduleLoading() {
  return (
    <ApplicationPage role="status" spacing="space-y-(--related-gap)">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader icon={CalendarDays} title={<TranslatedText namespace="student" messageKey="schedule.title" />} />
      <ScheduleCalendarSkeleton />
    </ApplicationPage>
  );
}
