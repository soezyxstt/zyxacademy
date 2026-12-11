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

export function DashboardTodayPlanSkeleton({ firstName }: { firstName: string }) {
  return (
    <div>
      <DashboardHeaderShell firstName={firstName} />
      <div aria-hidden="true">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <Skeleton className="h-6 w-40 max-w-full" />
          <Skeleton className="h-4 w-20 shrink-0" />
        </div>
        <div className="divide-y divide-border/30 zebra-no-rows">
          {[0, 1].map((index) => (
            <div key={index} className="flex items-center gap-3 rounded-lg px-2 py-3.5 -mx-2">
              <Skeleton className="size-5 shrink-0 rounded-md" />
              <Skeleton className="size-4 shrink-0 rounded-md" />
              <Skeleton className="h-5 min-w-0 flex-1" />
              <Skeleton className="size-8 shrink-0 rounded-md" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DashboardGamificationSkeleton() {
  return (
    <div aria-hidden="true" className="flex -mx-2 items-center gap-3 border-b border-border/40 px-2 pb-4 pt-1">
      <Skeleton className="size-14 shrink-0 rounded-md" />
      <div className="min-w-0 flex-1 space-y-1">
        <Skeleton className="h-4 w-32 max-w-full" />
        <Skeleton className="h-3 w-48 max-w-full" />
      </div>
      <Skeleton className="size-4 shrink-0" />
    </div>
  );
}

export function DashboardSectionSkeleton({ rows = 2 }: { rows?: number }) {
  return (
    <div aria-hidden="true">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <Skeleton className="h-6 w-40 max-w-full" />
        <Skeleton className="h-4 w-16 shrink-0" />
      </div>
      <div className="divide-y divide-border/25">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="py-(--row-padding)">
            <Skeleton className="h-5 w-3/5 max-w-full" />
            <Skeleton className="mt-1 h-4 w-2/5 max-w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardPrimaryLearningSkeleton({ count = 2 }: { count?: number }) {
  const courseRows = Math.min(Math.max(count, 1), 3);
  return (
    <div className="space-y-10" aria-hidden="true">
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <Skeleton className="h-6 w-44 max-w-full" />
          <Skeleton className="h-4 w-20 shrink-0" />
        </div>
        <div className="divide-y divide-border/25">
          {Array.from({ length: courseRows }, (_, index) => (
            <div key={index} className="px-2 py-4 -mx-2">
              <Skeleton className="h-6 w-3/5 max-w-full" />
              <div className="mt-2 flex items-center gap-3">
                <Skeleton className="h-1.5 w-28 max-w-full rounded-full" />
                <Skeleton className="h-5 w-10 shrink-0" />
                <Skeleton className="h-4 w-24 max-w-full" />
              </div>
              {index === 0 && <Skeleton className="mt-2 h-5 w-2/5 max-w-full" />}
            </div>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <Skeleton className="h-6 w-40 max-w-full" />
          <Skeleton className="h-4 w-16 shrink-0" />
        </div>
        <div className="divide-y divide-border/30">
          {[0, 1].map((index) => (
            <div key={index} className="flex items-center justify-between gap-3 px-2 py-3.5 -mx-2">
              <div className="min-w-0 flex-1">
                <Skeleton className="h-5 w-3/5 max-w-full" />
                <div className="mt-1 flex items-center gap-2">
                  <Skeleton className="h-4 w-28 max-w-[40%]" />
                  <Skeleton className="h-1 w-16 shrink-0 rounded-full" />
                  <Skeleton className="h-4 w-8 shrink-0" />
                </div>
              </div>
              <Skeleton className="size-4 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DashboardOnboardingSkeleton() {
  return (
    <div className="space-y-6" aria-hidden="true">
      <PageHeader title={<TranslatedText namespace="student" messageKey="dashboard.coursesForYou" />} />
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

          <section className="@container/onboarding-features border-b border-border/70 pb-6">
            <Skeleton className="mb-4 h-6 w-48 max-w-full" />
            <div className="grid gap-3 @min-[32rem]/onboarding-features:grid-cols-2 @min-[49rem]/onboarding-features:grid-cols-3">
              {[1, 2, 3].map((feature) => (
                <div key={feature} className="py-2">
                  <Skeleton className="size-7 rounded-lg" />
                  <Skeleton className="mt-2.5 h-3.5 w-24 max-w-full" />
                  <Skeleton className="mt-1 h-3 w-40 max-w-full" />
                  <Skeleton className="mt-1 h-3 w-32 max-w-full" />
                </div>
              ))}
            </div>
          </section>

          <section className="@container/onboarding-plans space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
              <Skeleton className="h-6 w-40 max-w-full" />
              <Skeleton className="h-8 w-28 shrink-0 rounded-lg" />
            </div>
            <Skeleton className="mt-2 h-4 w-56 max-w-full" />
            <div className="grid gap-3 @min-[32rem]/onboarding-plans:grid-cols-2 @min-[49rem]/onboarding-plans:grid-cols-3">
              {[1, 2, 3].map((tier) => (
                <section key={tier} className="flex min-w-0 flex-col border-t border-border py-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <Skeleton className="h-4 w-20" />
                      {tier === 2 ? <Skeleton className="h-5 w-16 shrink-0 rounded-md" /> : null}
                    </div>
                    <div className="mt-2.5 space-y-1">
                      <Skeleton className="h-5 w-28 max-w-full" />
                      <Skeleton className="h-3 w-32 max-w-full" />
                    </div>
                    <Skeleton className="mt-2 h-3 w-36 max-w-full" />
                  </div>
                </section>
              ))}
            </div>
          </section>
        </div>

        <div className="space-y-6 lg:col-span-4">
          <section className="border-t border-border pt-4">
            <Skeleton className="h-5 w-36 max-w-full" />
            <div className="mt-3.5 flex flex-col gap-2.5">
              <Skeleton className="h-10 w-full rounded-lg" />
              <Skeleton className="h-10 w-full rounded-lg" />
            </div>
          </section>

          <section className="border-t border-border pt-4">
            <Skeleton className="h-5 w-32 max-w-full" />
            <Skeleton className="mt-2 h-3 w-full max-w-full" />
            <Skeleton className="mt-1 h-3 w-4/5" />
            <Skeleton className="mt-4 h-9 w-full rounded-lg" />
          </section>
        </div>
      </div>
    </div>
  );
}
