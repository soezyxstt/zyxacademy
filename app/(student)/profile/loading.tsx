import { UserRound } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";

export default function StudentProfileLoading() {
  return (
    <ApplicationPage role="status" spacing="space-y-4 md:space-y-(--compact-gap)">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader icon={UserRound} title={<TranslatedText namespace="student" messageKey="profile.pageTitle" />} />

      {/* Mobile hub skeleton matching StudentProfileMobile */}
      <div className="space-y-4 md:hidden" aria-hidden="true">
        <div className="flex flex-col items-center gap-4 border-b border-border/25 pb-4 text-center">
          <Skeleton className="size-28 shrink-0 rounded-full" />
          <div className="flex flex-col items-center gap-1.5">
            <Skeleton className="h-8 w-40 max-w-full" />
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3.5 w-24" />
          </div>
          <Skeleton className="h-7 w-28 rounded-md" />
        </div>
        <nav className="grid grid-cols-2 gap-2.5">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((item) => (
            <Skeleton key={item} className="min-h-12 w-full rounded-lg" />
          ))}
        </nav>
        <section className="border-t border-border pt-3">
          <Skeleton className="min-h-11 w-full rounded-xl" />
        </section>
      </div>

      {/* Desktop profile skeleton matching StudentProfileView */}
      <div className="hidden space-y-(--compact-gap) md:block" aria-hidden="true">
        <div className="mb-2 flex justify-end">
          <Skeleton className="size-9 shrink-0 rounded-md" />
        </div>
        <section className="border-b border-border/25 pb-4">
          <div className="flex items-center gap-4">
            <Skeleton className="size-28 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-1">
              <Skeleton className="h-8 w-48 max-w-full" />
              <Skeleton className="h-4 w-64 max-w-full" />
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="mt-2 h-9 w-32 rounded-md" />
            </div>
          </div>
        </section>
        <div className="grid min-w-0 gap-(--section-gap) lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-(--section-gap)">
            <section className="space-y-(--compact-gap)">
              <Skeleton className="h-6 w-32" />
              <div className="divide-y divide-border/25">
                {[1, 2, 3].map((item) => (
                  <div key={item} className="flex items-center gap-(--compact-gap) py-(--row-padding)">
                    <Skeleton className="size-4 shrink-0" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                ))}
              </div>
            </section>
            <div className="divide-y divide-border/25">
              {[1, 2, 3].map((item) => (
                <div key={item} className="flex items-center gap-(--compact-gap) py-(--row-padding)">
                  <Skeleton className="size-4 shrink-0" />
                  <Skeleton className="h-4 w-1/3" />
                </div>
              ))}
            </div>
          </div>
          <section className="@container/badges min-w-0 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Skeleton className="h-6 w-36 max-w-full" />
              <Skeleton className="h-7 w-24 shrink-0 rounded-md" />
            </div>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border @sm/badges:grid-cols-3">
              {[1, 2, 3, 4, 5, 6].map((item) => (
                <div key={item} className="flex flex-col items-center gap-1 bg-card p-3">
                  <Skeleton className="size-14 rounded-lg" />
                  <Skeleton className="h-3 w-16 max-w-full" />
                  <Skeleton className="h-3 w-12 max-w-full" />
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </ApplicationPage>
  );
}
