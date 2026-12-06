import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { Skeleton } from "@/components/ui/skeleton";

export default function CourseLoading() {
  return (
    <ApplicationPage role="status" spacing="space-y-(--compact-gap)">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <div className="flex items-center justify-between gap-3" aria-hidden="true">
        <div className="flex min-w-0 items-center gap-2.5">
          <Skeleton className="size-9 shrink-0 rounded-lg" />
          <div className="min-w-0 flex-1 space-y-1">
            <Skeleton className="h-6 w-48 max-w-full" />
            <Skeleton className="h-3 w-32 max-w-full" />
          </div>
        </div>
        <Skeleton className="h-8 w-24 shrink-0 rounded-md" />
      </div>
      <div className="divide-y divide-border/50 border-t border-border/50" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((item) => (
          <div key={item} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-2/5" />
            </div>
            <Skeleton className="size-5 shrink-0 rounded-md" />
          </div>
        ))}
      </div>
    </ApplicationPage>
  );
}
