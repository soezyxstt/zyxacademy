import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { DiscussionWorkspaceSkeleton } from "@/components/discussions/discussion-skeleton";
import { getTranslations } from "@/lib/i18n/server";

export default async function TutorCourseDiscussionsLoading() {
  const t = await getTranslations("discussions");
  return (
    <ApplicationPage data-discussion-page spacing="space-y-(--compact-gap)" className="px-0 pb-2 pt-2 md:px-(--page-gutter) md:pb-3 md:pt-3">
      <PageHeader title={t("title")} />
      <DiscussionWorkspaceSkeleton label={t("loadingThread")} />
    </ApplicationPage>
  );
}
