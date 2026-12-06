import { ApplicationPage } from "@/components/application-page";
import { DiscussionWorkspaceSkeleton } from "@/components/discussions/discussion-skeleton";

export default function StudentDiscussionsLoading() {
  return (
    <ApplicationPage data-discussion-page spacing="space-y-(--compact-gap)" className="px-0 pb-2 pt-2 md:px-(--page-gutter) md:pb-3 md:pt-3">
      <DiscussionWorkspaceSkeleton />
    </ApplicationPage>
  );
}
