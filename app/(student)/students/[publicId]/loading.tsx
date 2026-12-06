import { UserRound } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";

export default function StudentPublicProfileLoading() {
  return (
    <ApplicationPage role="status">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader icon={UserRound} title={<TranslatedText namespace="discussions" messageKey="profileStudentTitle" />} />
      <div className="space-y-(--section-gap)" aria-hidden="true">
        <section className="border-b border-border/25 pb-4">
          <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
            <Skeleton className="size-28 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1">
              <Skeleton className="mx-auto h-8 w-48 max-w-full sm:mx-0" />
              <Skeleton className="mx-auto h-4 w-40 max-w-full sm:mx-0" />
              <Skeleton className="mx-auto h-4 w-56 max-w-full sm:mx-0" />
              <div className="flex flex-wrap justify-center gap-2 pt-2 sm:justify-start">
                <Skeleton className="h-9 w-28 shrink-0" />
              </div>
            </div>
            <div className="flex shrink-0 items-center justify-center gap-3">
              <Skeleton className="size-16 shrink-0 rounded-lg" />
              <div className="flex items-center gap-2 sm:flex-col sm:gap-0">
                <Skeleton className="size-16 shrink-0 rounded-lg" />
                <Skeleton className="mt-1 h-4 w-12" />
              </div>
            </div>
          </div>
        </section>
        <section className="@container/badges min-w-0 space-y-3">
          <Skeleton className="h-6 w-36 max-w-full" />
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
    </ApplicationPage>
  );
}
