import { Users } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { StudentGroupsSkeleton } from "./groups-skeleton";

export default function StudentGroupsLoading() {
  return (
    <ApplicationPage role="status">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader icon={Users} title={<TranslatedText namespace="student" messageKey="navigation.groups" />} />
      <StudentGroupsSkeleton />
    </ApplicationPage>
  );
}
