import { CalendarDays } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";

function AgendaRows({ count }: { count: number }) {
  return (
    <ul className="divide-y divide-border/60">
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 py-3.5">
          <div className="min-w-0 space-y-1.5">
            <Skeleton className="h-4 w-3/5 max-w-full" />
            <Skeleton className="h-3 w-2/5 max-w-full" />
            <Skeleton className="h-3 w-1/3 max-w-full" />
          </div>
          <Skeleton className="h-8 w-24 shrink-0" />
        </li>
      ))}
    </ul>
  );
}

export default function StudentCalendarLoading() {
  return (
    <ApplicationPage role="status">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader icon={CalendarDays} title={<TranslatedText namespace="student" messageKey="routeTitles.calendar" />} />
      <div className="space-y-(--group-gap)" aria-hidden="true">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-border/55 pb-1">
          <Skeleton className="h-8 w-32 max-w-full" />
          <div className="ml-auto flex items-center gap-2">
            <Skeleton className="h-8 w-40 max-w-full" />
            <Skeleton className="h-8 w-28 shrink-0" />
          </div>
        </div>
        <div className="space-y-7">
          <section className="space-y-4">
            <Skeleton className="h-6 w-32 max-w-full" />
            <div>
              <div className="border-b border-border/60 pb-2">
                <Skeleton className="h-3 w-48 max-w-full" />
              </div>
              <AgendaRows count={3} />
            </div>
            <div>
              <div className="border-b border-border/60 pb-2">
                <Skeleton className="h-3 w-40 max-w-full" />
              </div>
              <AgendaRows count={2} />
            </div>
          </section>
          <section className="space-y-4">
            <Skeleton className="h-6 w-24 max-w-full" />
            <AgendaRows count={2} />
          </section>
        </div>
      </div>
    </ApplicationPage>
  );
}
