import { BookOpen } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { CourseCatalogSkeleton } from "@/components/course/skeletons/core-content";

export default function StudentCoursesLoading() {
  return (
    <ApplicationPage role="status" className="pb-16">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader icon={BookOpen} title={<TranslatedText namespace="learning" messageKey="catalog.pageTitle" />} />
      <CourseCatalogSkeleton announce={false} />
    </ApplicationPage>
  );
}
