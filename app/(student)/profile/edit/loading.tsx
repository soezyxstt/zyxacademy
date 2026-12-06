import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { tabListClassName, tabTriggerClassName, tabTriggerActiveClassName } from "@/components/ui/tab-styles";
import { cn } from "@/lib/utils";

export default function StudentProfileEditLoading() {
  return (
    <ApplicationPage role="status" maxWidth="7xl" spacing="space-y-(--compact-gap)">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader title={<TranslatedText namespace="student" messageKey="profile.editTitle" />} />
      <div className="space-y-(--group-gap)" aria-hidden="true">
        <div className="flex flex-wrap items-center justify-between gap-(--related-gap) border-b pb-(--group-gap)">
          <div className="flex min-w-0 items-center gap-(--related-gap)">
            <Skeleton className="size-22 shrink-0 rounded-full" />
            <div className="min-w-0 space-y-1">
              <Skeleton className="h-5 w-40 max-w-full" />
              <Skeleton className="h-3 w-48 max-w-full" />
            </div>
          </div>
          <Skeleton className="h-8 w-32 shrink-0" />
        </div>
        <div className={tabListClassName}>
          {["w-16", "w-16", "w-16"].map((width, index) => (
            <div
              key={index}
              className={cn(tabTriggerClassName, index === 0 && tabTriggerActiveClassName, "pointer-events-none")}
            >
              <Skeleton className={cn("h-3.5", width, index > 0 && "opacity-60")} />
            </div>
          ))}
        </div>
        <section>
          <header className="space-y-1 border-b border-border/40 pb-3">
            <Skeleton className="h-3 w-32" />
            <Skeleton className="h-3 w-72 max-w-full" />
          </header>
          <div className="pt-4">
            <div className="mb-4 space-y-1.5 border-b border-border/30 pb-3">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-3 w-56 max-w-full" />
            </div>
            <div className="space-y-(--related-gap)">
              <div className="grid min-w-0 grid-cols-1 gap-(--related-gap) md:grid-cols-2">
                {[1, 2, 3].map((field) => (
                  <div key={field} className="min-w-0 space-y-2">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/30 pt-4">
                <Skeleton className="h-8 w-20 shrink-0" />
                <Skeleton className="h-8 w-20 shrink-0" />
              </div>
            </div>
          </div>
        </section>
      </div>
    </ApplicationPage>
  );
}
