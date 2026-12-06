import { BookOpen } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";

export default function StudentCoursesLoading() {
  return (
    <ApplicationPage role="status" className="pb-16">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader icon={BookOpen} title={<TranslatedText namespace="learning" messageKey="catalog.pageTitle" />} />
      <div className="space-y-(--section-gap)" aria-hidden="true">
        <section className="space-y-1">
          <div className="flex items-center justify-between gap-3 pb-1">
            <Skeleton className="h-6 w-40 max-w-full" />
            <Skeleton className="h-3 w-12 shrink-0" />
          </div>
          <div>
            {[1, 2, 3, 4].map((item) => (
              <div key={item} className="flex items-start gap-3 py-(--row-padding)">
                <Skeleton className="mt-0.5 size-9 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="mt-0.5 h-3 w-2/5" />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
      <Skeleton className="mt-10 h-4 w-72 max-w-full" aria-hidden="true" />
    </ApplicationPage>
  );
}
