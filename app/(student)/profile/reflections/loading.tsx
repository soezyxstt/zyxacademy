import { BookmarkCheck } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";

export default function StudentReflectionsLoading() {
  return (
    <ApplicationPage role="status" spacing="space-y-(--section-gap)">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader icon={BookmarkCheck} title={<TranslatedText namespace="student" messageKey="reflections.title" />} />
      <div className="divide-y divide-border/25" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((row) => (
          <div key={row} className="flex items-start justify-between gap-(--related-gap) py-(--row-padding)">
            <div className="min-w-0 flex-1">
              <Skeleton className="h-4 w-56 max-w-full" />
              <div className="mt-1.5 flex flex-wrap gap-x-(--group-gap) gap-y-1">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-3 w-16" />
              </div>
            </div>
            <div className="shrink-0 space-y-1 text-right">
              <Skeleton className="ml-auto h-6 w-10" />
              <Skeleton className="ml-auto h-3 w-12" />
            </div>
          </div>
        ))}
      </div>
    </ApplicationPage>
  );
}
