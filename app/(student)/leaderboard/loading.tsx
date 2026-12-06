import { Trophy } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { tabListStickyBarClassName, tabTriggerClassName, tabTriggerActiveClassName } from "@/components/ui/tab-styles";
import { cn } from "@/lib/utils";

export default function StudentLeaderboardLoading() {
  return (
    <ApplicationPage role="status">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader icon={Trophy} title={<TranslatedText namespace="student" messageKey="leaderboard.title" />} />
      <div className="space-y-3" aria-hidden="true">
        <div data-sticky-tabs-bar="flush" className={tabListStickyBarClassName}>
          <div className={cn(tabTriggerClassName, tabTriggerActiveClassName, "pointer-events-none")}>
            <Skeleton className="h-3.5 w-16" />
          </div>
          <div className={cn(tabTriggerClassName, "pointer-events-none")}>
            <Skeleton className="h-3.5 w-16 opacity-60" />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1 pl-1.5 pr-2 md:pr-0">
            <Skeleton className="size-8 shrink-0" />
          </div>
        </div>
        <div className="mt-4 space-y-3">
          <Skeleton className="h-3 w-64 max-w-full" />
          <ol className="divide-y divide-border/25">
            {[1, 2, 3, 4, 5, 6].map((row) => (
              <li key={row} className="flex items-center gap-3 py-(--row-padding)">
                <Skeleton className="h-4 w-8 shrink-0" />
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <Skeleton className="size-8 shrink-0 rounded-full" />
                  <Skeleton className="h-4 w-40 max-w-full" />
                </div>
                <Skeleton className="h-4 w-16 shrink-0" />
              </li>
            ))}
          </ol>
        </div>
      </div>
    </ApplicationPage>
  );
}
