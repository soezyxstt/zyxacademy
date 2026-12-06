import { TranslatedText } from "@/components/i18n/translated-text";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";

export function DashboardHeaderShell({ firstName }: { firstName: string }) {
  return (
    <PageHeader
      title={
        <>
          <TranslatedText namespace="student" messageKey="dashboard.helloPrefix" />
          {", "}
          <span className="text-primary">{firstName}</span>
        </>
      }
    />
  );
}

export function DashboardSectionSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      <div className="flex items-center justify-between border-b border-border/50 pb-2.5">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-16" />
      </div>
      <div className="divide-y divide-border/30">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="space-y-2 py-(--row-padding)">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardPrimaryLearningSkeleton({ count = 2 }: { count?: number }) {
  return (
    <div className="space-y-(--section-gap)" aria-hidden="true">
      <DashboardSectionSkeleton rows={Math.min(Math.max(count, 1), 3)} />
      <DashboardSectionSkeleton rows={2} />
    </div>
  );
}

export function DashboardOnboardingSkeleton() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <section className="min-w-0">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-3">
              <div className="space-y-1">
                <Skeleton className="h-6 w-48 max-w-full" />
                <Skeleton className="h-3 w-56 max-w-full" />
              </div>
              <Skeleton className="h-5 w-20 shrink-0 rounded-md" />
            </div>
            <div className="divide-y divide-border/60">
              {[1, 2].map((article) => (
                <article key={article} className="py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 basis-40">
                      <Skeleton className="h-4 w-2/5 min-w-24" />
                      <Skeleton className="mt-1 h-3 w-32" />
                    </div>
                    <Skeleton className="h-7 w-24 shrink-0 rounded-lg" />
                  </div>
                  <div className="mt-4 flex items-center gap-3">
                    <Skeleton className="h-1.5 min-w-0 flex-1 rounded" />
                    <Skeleton className="h-3 w-10 shrink-0" />
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>

        <div className="space-y-6 lg:col-span-4">
          <section className="min-w-0">
            <div className="space-y-1 border-b border-border/60 pb-3">
              <Skeleton className="h-6 w-36 max-w-full" />
              <Skeleton className="h-3 w-48 max-w-full" />
            </div>
            <div className="mt-3 space-y-3">
              {[1, 2, 3].map((feature) => (
                <div key={feature} className="flex items-start gap-3 py-2">
                  <Skeleton className="size-7 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1">
                    <Skeleton className="h-3.5 w-24" />
                    <Skeleton className="mt-1 h-3 w-40 max-w-full" />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
              <Skeleton className="h-6 w-32 max-w-full" />
              <Skeleton className="h-7 w-24 shrink-0 rounded-lg" />
            </div>
            <Skeleton className="h-40 w-full rounded-xl" />
          </section>
        </div>
      </div>
    </div>
  );
}
