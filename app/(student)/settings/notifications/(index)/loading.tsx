import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";

function ToggleRows({ count }: { count: number }) {
  return (
    <div className="divide-y divide-border/25">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-center justify-between gap-4 rounded-lg py-(--row-padding)">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <Skeleton className="mt-0.5 size-4 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-4 w-56 max-w-full" />
            </div>
          </div>
          <Skeleton className="h-6 w-11 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export default function StudentNotificationSettingsLoading() {
  return (
    <ApplicationPage role="status" spacing="space-y-(--compact-gap)">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader title={<TranslatedText namespace="student" messageKey="notificationPreferences.title" />} />
      <div className="w-full space-y-(--section-gap)" aria-hidden="true">
        <section className="space-y-0">
          <header className="space-y-1 border-b border-border/40 pb-3">
            <Skeleton className="h-6 w-48 max-w-full" />
            <Skeleton className="h-4 w-72 max-w-full" />
          </header>
          <ToggleRows count={4} />
        </section>
        <section className="space-y-0">
          <header className="space-y-1 border-b border-border/40 pb-3">
            <Skeleton className="h-6 w-40 max-w-full" />
            <Skeleton className="h-4 w-80 max-w-full" />
          </header>
          <ToggleRows count={3} />
        </section>
        <div className="flex justify-end border-t border-border/40 pt-(--related-gap)">
          <Skeleton className="h-8 w-20 shrink-0" />
        </div>
      </div>
    </ApplicationPage>
  );
}
