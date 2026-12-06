import { TranslatedText } from "@/components/i18n/translated-text";
import { Skeleton } from "@/components/ui/skeleton";

export default function BlogArticleLoading() {
  return (
    <article role="status" className="min-h-screen bg-background pb-20">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <div className="mx-auto max-w-7xl px-(--page-gutter) py-6 md:py-8" aria-hidden="true">
        <div className="grid grid-cols-1 items-start gap-(--reading-section-gap) lg:grid-cols-12 lg:gap-section-sm">
          <div className="space-y-(--section-gap) lg:col-span-9">
            <div className="min-w-0 space-y-(--section-gap)">
              <div className="space-y-(--related-gap)">
                <div className="space-y-2">
                  <Skeleton className="h-10 w-4/5 max-w-full md:h-12" />
                  <Skeleton className="h-10 w-2/3 max-w-full md:h-12" />
                </div>
                <div className="flex flex-wrap items-center gap-(--related-gap)">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-4 w-32" />
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-16" />
                </div>
              </div>
              <Skeleton className="aspect-[16/9] w-full rounded-xl" />
              <div className="max-w-[75ch] min-w-0 space-y-3">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12 max-w-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4 max-w-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-5/6 max-w-full" />
                <Skeleton className="h-4 w-2/3 max-w-full" />
              </div>
            </div>
          </div>
          <aside className="space-y-6 lg:col-span-3 lg:sticky lg:top-24">
            <div className="border-b border-border pb-2">
              <Skeleton className="h-5 w-24 max-w-full" />
            </div>
            <div className="divide-y divide-border">
              {[0, 1, 2].map((item) => (
                <div key={item} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-full max-w-full" />
                    <Skeleton className="h-3 w-24" />
                  </div>
                  <Skeleton className="size-14 shrink-0 rounded-lg" />
                </div>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </article>
  );
}
