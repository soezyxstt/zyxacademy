import { Award } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { tabListStickyBarClassName, tabTriggerClassName, tabTriggerActiveClassName } from "@/components/ui/tab-styles";
import { cn } from "@/lib/utils";

export default function StudentAchievementsLoading() {
  return (
    <ApplicationPage role="status">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader icon={Award} title={<TranslatedText namespace="student" messageKey="gamificationUi.achievements" />} />
      <div aria-hidden="true">
        <div data-sticky-tabs-bar="flush" className={tabListStickyBarClassName}>
          {["w-16", "w-14", "w-16", "w-16"].map((width, index) => (
            <div
              key={index}
              className={cn(tabTriggerClassName, index === 0 && tabTriggerActiveClassName, "pointer-events-none")}
            >
              <Skeleton className={cn("h-3.5", width, index > 0 && "opacity-60")} />
            </div>
          ))}
        </div>
        <div className="mt-4 space-y-(--section-gap)">
          <section className="flex flex-wrap items-center gap-4 border-b border-border/40 pb-6">
            <Skeleton className="size-28 shrink-0 rounded-lg" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-6 w-40 max-w-full" />
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="h-3 w-64 max-w-full" />
              <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5 border-t border-border/30 pt-2.5">
                {[0, 1, 2].map((item) => (
                  <div key={item} className="flex items-baseline gap-1.5">
                    <Skeleton className="h-3 w-12" />
                    <Skeleton className="h-4 w-16 shrink-0" />
                  </div>
                ))}
              </div>
            </div>
          </section>
          <section className="@container/badges min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-6 w-36 max-w-full" />
              <Skeleton className="h-8 w-20 shrink-0" />
            </div>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-3 lg:grid-cols-6">
              {[1, 2, 3, 4, 5, 6].map((item) => (
                <div key={item} className="flex min-w-0 flex-col items-center gap-1 bg-card p-3">
                  <Skeleton className="size-[72px] rounded-lg" />
                  <Skeleton className="h-3 w-16 max-w-full" />
                  <Skeleton className="h-3 w-12 max-w-full" />
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </ApplicationPage>
  );
}
