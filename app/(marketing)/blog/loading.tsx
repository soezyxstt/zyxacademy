import { TranslatedText } from "@/components/i18n/translated-text";
import { PageOrnaments } from "@/components/ui/page-ornaments";
import { Skeleton } from "@/components/ui/skeleton";

function ArticleRows({ count }: { count: number }) {
  return (
    <div className="divide-y divide-border">
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="flex items-start gap-3 py-4 sm:gap-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-3 w-32 max-w-full" />
            <Skeleton className="h-5 w-4/5 max-w-full" />
            <Skeleton className="h-4 w-3/5 max-w-full" />
          </div>
          <Skeleton className="order-last h-16 w-20 shrink-0 rounded-md sm:h-20 sm:w-28" />
        </div>
      ))}
    </div>
  );
}

export default function BlogLoading() {
  return (
    <div role="status" className="relative overflow-hidden bg-background">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageOrnaments variant="about" />
      <div className="relative z-10" aria-hidden="true">
        <header className="relative overflow-hidden border-b border-border bg-background py-8 text-left md:py-12">
          <div className="marketing-container space-y-4">
            <Skeleton className="h-11 w-2/3 max-w-full md:h-14" />
            <Skeleton className="h-4 w-full max-w-2xl" />
            <Skeleton className="h-4 w-1/2 max-w-2xl" />
          </div>
        </header>
        <div className="marketing-container space-y-8 pb-10 lg:space-y-12 lg:pb-14">
          <nav className="flex flex-wrap gap-x-5 gap-y-1 border-b border-border py-2">
            {["w-12", "w-16", "w-14", "w-16", "w-12"].map((width, index) => (
              <div key={index} className="flex min-h-10 items-center">
                <Skeleton className={`h-4 ${width}`} />
              </div>
            ))}
          </nav>
          <section className="space-y-4">
            <Skeleton className="h-7 w-40 max-w-full" />
            <div className="grid items-start gap-4 lg:grid-cols-5 lg:gap-6">
              <div className="flex flex-col overflow-hidden rounded-xl border border-border-strong bg-card lg:col-span-3">
                <Skeleton className="aspect-video w-full rounded-none" />
                <div className="space-y-1.5 p-4 sm:p-6">
                  <Skeleton className="h-3 w-36 max-w-full" />
                  <Skeleton className="h-7 w-4/5 max-w-full" />
                  <Skeleton className="h-4 w-full max-w-full" />
                  <Skeleton className="h-4 w-2/3 max-w-full" />
                </div>
              </div>
              <div className="min-w-0 divide-y divide-border border-y border-border lg:col-span-2">
                <ArticleRows count={3} />
              </div>
            </div>
          </section>
          <div className="space-y-6 gap-8 lg:columns-2">
            {[0, 1].map((section) => (
              <section key={section} className="min-w-0 space-y-0 break-inside-avoid-column">
                <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-border pb-2">
                  <Skeleton className="h-5 w-28 max-w-full" />
                  <Skeleton className="h-4 w-12 shrink-0" />
                </div>
                <ArticleRows count={2} />
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
