import type { ReactNode } from "react";
import { ApplicationPage } from "@/components/application-page";
import { TranslatedText } from "@/components/i18n/translated-text";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function LoadingLabel() {
  return <TranslatedText namespace="tutor.quizForm" messageKey="loading" className="sr-only" />;
}

function Rows({
  count = 4,
  className,
  rowClassName,
}: {
  count?: number;
  className?: string;
  rowClassName?: string;
}) {
  return (
    <div className={cn("divide-y divide-border/55 border-y border-border/55", className)}>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className={cn("flex min-h-11 items-start gap-(--compact-gap) py-(--row-padding)", rowClassName)}>
          <div className="min-w-0 flex-1 space-y-1.5">
            <Skeleton className="h-4 w-3/5" />
            <Skeleton className="h-3 w-2/5" />
          </div>
          <Skeleton className="h-3 w-14 shrink-0" />
        </div>
      ))}
    </div>
  );
}

function Toolbar({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/40 pb-2">
      {children}
    </div>
  );
}

function TabStrip({ width = "w-64" }: { width?: string }) {
  return <Skeleton className={cn("h-9 max-w-full", width)} />;
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <ApplicationPage role="status">
      <LoadingLabel />
      <div aria-hidden className="space-y-(--related-gap)">{children}</div>
    </ApplicationPage>
  );
}

function SectionHeadingBar({ titleWidth = "w-40", metaWidth = "w-24", showActions = false }: { titleWidth?: string; metaWidth?: string; showActions?: boolean }) {
  return (
    <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border/40 pb-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
        <Skeleton className="size-4 shrink-0" />
        <Skeleton className={cn("h-5 max-w-full", titleWidth)} />
        <Skeleton className={cn("h-3 max-w-full", metaWidth)} />
      </div>
      {showActions && <Skeleton className="h-9 w-28 shrink-0" />}
    </div>
  );
}

export function TutorDashboardLoading() {
  return (
    <Shell>
      <div className="grid w-full min-w-0 items-start gap-y-8 lg:grid-cols-12 lg:gap-x-10">
        <div className="min-w-0 space-y-8 lg:col-span-7">
          <section className="min-w-0">
            <SectionHeadingBar titleWidth="w-40" metaWidth="w-28" showActions />
            <Rows count={3} className="divide-border/30 border-y-0" rowClassName="-mx-2 px-2" />
          </section>
          <section className="min-w-0">
            <SectionHeadingBar titleWidth="w-24" metaWidth="w-36" />
            <Rows count={3} className="divide-border/30 border-y-0" rowClassName="-mx-2 px-2" />
          </section>
        </div>
        <div className="min-w-0 space-y-8 lg:col-span-5 lg:border-l lg:border-border/35 lg:pl-10">
          <section className="min-w-0">
            <SectionHeadingBar titleWidth="w-28" metaWidth="w-20" showActions />
            <Rows count={2} className="divide-border/30 border-y-0" rowClassName="-mx-2 px-2" />
          </section>
        </div>
      </div>
    </Shell>
  );
}

function AnalyticsSection({
  titleWidth,
  count,
  orderClassName,
}: {
  titleWidth: string;
  count: number;
  orderClassName?: string;
}) {
  return (
    <section className={cn("min-w-0 space-y-2 border-t border-border pt-4", orderClassName)}>
      <Skeleton className={cn("h-5 max-w-full", titleWidth)} />
      <Rows count={count} className="divide-border/30 border-y-0" />
    </section>
  );
}

export function TutorCourseLoading() {
  return (
    <Shell>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-(--related-gap) gap-y-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-(--related-gap) gap-y-1">
          <Skeleton className="h-4 w-24 max-w-full" />
          <Skeleton className="h-4 w-24 max-w-full" />
          <Skeleton className="h-4 w-28 max-w-full" />
        </div>
        <Skeleton className="h-3 w-28 shrink-0" />
      </div>
      <div className="grid items-start gap-y-(--section-gap) xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] xl:gap-x-10">
        <div className="contents xl:block xl:min-w-0 xl:space-y-(--section-gap)">
          <AnalyticsSection titleWidth="w-40" count={3} />
          <AnalyticsSection titleWidth="w-44" count={3} orderClassName="max-xl:order-3" />
        </div>
        <div className="contents xl:block xl:min-w-0 xl:space-y-(--section-gap)">
          <AnalyticsSection titleWidth="w-36" count={3} orderClassName="max-xl:order-1" />
          <AnalyticsSection titleWidth="w-40" count={2} orderClassName="max-xl:order-2" />
        </div>
      </div>
    </Shell>
  );
}

export function TutorParticipantsLoading() {
  return (
    <Shell>
      <div className="space-y-(--compact-gap)">
        <div className="flex max-w-full items-center gap-1 overflow-hidden">
          <Skeleton className="h-9 w-36 max-w-full" />
          <Skeleton className="h-9 w-24 max-w-full" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="size-9 shrink-0" />
          <Skeleton className="h-9 w-28 max-w-full" />
        </div>
      </div>
      <div className="space-y-(--related-gap)">
        <div className="divide-y divide-border/40 border-y border-border/40 md:hidden">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="space-y-(--compact-gap) py-(--row-padding)">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-start gap-2.5">
                  <Skeleton className="size-8 shrink-0 rounded-lg" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-2/5" />
                    <Skeleton className="h-3 w-3/5" />
                  </div>
                </div>
                <Skeleton className="h-5 w-16 shrink-0" />
              </div>
            </div>
          ))}
        </div>
        <div className="hidden border-y border-border md:block">
          <div className="flex items-center gap-(--compact-gap) border-b border-border bg-muted/40 px-3 py-3">
            <Skeleton className="h-3 flex-1" />
            <Skeleton className="h-3 w-24 shrink-0" />
            <Skeleton className="h-3 w-24 shrink-0" />
            <Skeleton className="h-3 w-24 shrink-0" />
            <Skeleton className="h-3 w-24 shrink-0" />
          </div>
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex items-center gap-(--compact-gap) border-b border-border px-3 py-3 last:border-b-0">
              <div className="flex min-w-0 flex-1 items-center gap-(--compact-gap)">
                <Skeleton className="size-8 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-2/5" />
                  <Skeleton className="h-3 w-3/5" />
                </div>
              </div>
              <Skeleton className="h-5 w-16 shrink-0" />
              <Skeleton className="h-3 w-24 shrink-0" />
              <Skeleton className="h-3 w-24 shrink-0" />
              <Skeleton className="h-3 w-24 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </Shell>
  );
}

export function TutorMaterialsLoading() {
  return (
    <Shell>
      <Toolbar><Skeleton className="h-4 w-28 max-w-full" /><Skeleton className="size-9" /></Toolbar>
      <div className="divide-y divide-border/30">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="flex min-w-0 items-start justify-between gap-(--compact-gap) py-3 sm:items-center">
            <Skeleton className="mt-0.5 size-4 shrink-0 sm:mt-0" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-3 w-4/5" />
            </div>
          </div>
        ))}
      </div>
    </Shell>
  );
}

export function TutorQuizzesLoading() {
  return (
    <Shell>
      <div className="flex max-w-full items-center gap-1 overflow-hidden">
        <Skeleton className="h-9 w-28 max-w-full" />
        <Skeleton className="h-9 w-32 max-w-full" />
      </div>
      <div className="space-y-(--related-gap)">
        <Toolbar><Skeleton className="h-4 w-28 max-w-full" /><Skeleton className="size-9" /></Toolbar>
        <div className="divide-y divide-border/55">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="space-y-(--compact-gap) py-(--row-padding)">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Skeleton className="h-5 w-3/5 max-w-full" />
                    <Skeleton className="h-5 w-16 shrink-0" />
                  </div>
                  <Skeleton className="h-3 w-2/5" />
                </div>
                <Skeleton className="size-9 shrink-0" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </Shell>
  );
}

export function TutorGradingLoading() {
  return (
    <Shell>
      <TabStrip width="w-80" />
      <div className="divide-y divide-border/40 md:hidden">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="space-y-1 py-(--row-padding)">
            <div className="flex flex-wrap items-center gap-1.5">
              <Skeleton className="h-4 w-3/5 max-w-full" />
              <Skeleton className="h-5 w-16 shrink-0" />
            </div>
            <Skeleton className="h-3 w-2/5" />
          </div>
        ))}
      </div>
      <div className="hidden divide-y divide-border/40 md:block">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="flex flex-col justify-between gap-(--compact-gap) py-(--row-padding) sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-5 w-40 max-w-full" />
              <Skeleton className="h-4 w-56 max-w-full" />
            </div>
            <Skeleton className="h-9 w-24 shrink-0" />
          </div>
        ))}
      </div>
    </Shell>
  );
}

function VideoRows() {
  return (
    <div className="space-y-(--related-gap)">
      <div className="flex flex-wrap items-center gap-1 border-b border-border/40 pb-2">
        <Skeleton className="h-9 w-40 min-w-[140px] max-w-sm flex-1 sm:flex-none" />
        <Skeleton className="h-9 w-40 max-w-60" />
        <div className="ml-auto flex shrink-0 items-center gap-1">
          <Skeleton className="size-9" />
          <Skeleton className="size-9" />
        </div>
      </div>
      <div className="flex min-h-10 items-center gap-1.5 border-b border-border/40 pb-1">
        <Skeleton className="h-5 min-w-0 flex-1 max-w-56" />
        <Skeleton className="h-3 w-12 shrink-0" />
        <div className="flex shrink-0 items-center gap-1">
          <Skeleton className="size-9" />
          <Skeleton className="size-9" />
        </div>
      </div>
      <div className="divide-y divide-border/30">
        {Array.from({ length: 3 }, (_, index) => (
          <div key={index} className="-mx-2.5 flex items-center justify-between gap-(--compact-gap) px-2.5 py-(--row-padding)">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <Skeleton className="aspect-video w-28 shrink-0 rounded-lg sm:w-36" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-4 w-3/5" />
                <Skeleton className="h-3 w-2/5" />
              </div>
            </div>
            <Skeleton className="size-9 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function TutorVideosLoading() {
  return <Shell><VideoRows /></Shell>;
}

export function TutorQuizFormLoading() {
  return (
    <Shell>
      <TabStrip width="w-80" />
      <div className="grid grid-cols-1 gap-8 pb-24 md:pb-0 lg:grid-cols-12">
        <div className="space-y-8 lg:col-span-7">
          <div className="space-y-(--related-gap)">
            <div className="mb-3 border-b border-border/40 pb-2"><Skeleton className="h-5 w-40 max-w-full" /></div>
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-9 w-full" />
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-8 lg:col-span-5 lg:border-l lg:border-border/35 lg:pl-8">
          <div className="space-y-(--related-gap)">
            <div className="mb-3 border-b border-border/40 pb-2"><Skeleton className="h-5 w-32 max-w-full" /></div>
            {Array.from({ length: 2 }, (_, index) => (
              <div key={index} className="space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-9 w-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </Shell>
  );
}

export function TutorQuizAttemptsLoading() {
  return (
    <Shell>
      <div className="space-y-1.5"><Skeleton className="h-5 w-44 max-w-full" /><Skeleton className="h-3 w-36 max-w-full" /></div>
      <div className="flex items-center gap-2">
        <Skeleton className="size-9 shrink-0" />
        <Skeleton className="size-9 shrink-0" />
        <Skeleton className="ml-auto h-9 w-28 max-w-full" />
      </div>
      <div className="divide-y divide-border border-y border-border md:hidden">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="space-y-2 py-3">
            <div className="flex justify-between gap-2">
              <Skeleton className="h-4 w-36 max-w-full" />
              <Skeleton className="h-4 w-16 shrink-0" />
            </div>
            <Skeleton className="h-3 w-48 max-w-full" />
          </div>
        ))}
      </div>
      <div className="hidden border-y border-border md:block">
        <div className="flex gap-4 border-b border-border bg-muted p-3">
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-16 shrink-0" />
          <Skeleton className="h-4 w-16 shrink-0" />
          <Skeleton className="hidden h-4 w-24 shrink-0 sm:block" />
        </div>
        <div className="divide-y divide-border">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="flex gap-4 p-3">
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-16 shrink-0" />
              <Skeleton className="h-4 w-16 shrink-0" />
              <Skeleton className="hidden h-4 w-24 shrink-0 sm:block" />
            </div>
          ))}
        </div>
      </div>
    </Shell>
  );
}

export function TutorQuizGradingLoading() {
  return (
    <Shell>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Skeleton className="size-9 shrink-0" />
        <Skeleton className="h-3 w-16 shrink-0" />
      </div>
      <div className="divide-y divide-border/55 border-y border-border/55">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="flex min-h-11 items-start justify-between gap-(--related-gap) py-(--row-padding)">
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-4 w-3/5 max-w-full" />
                <Skeleton className="h-5 w-16 shrink-0" />
              </div>
              <Skeleton className="h-3 w-2/5" />
            </div>
            <Skeleton className="h-9 w-24 max-w-28 shrink-0" />
          </div>
        ))}
      </div>
    </Shell>
  );
}

export function TutorLiveSetupSkeleton() {
  return (
    <div aria-hidden className="max-w-2xl space-y-(--related-gap)">
      <div className="space-y-1.5 border-b border-border/40 pb-2.5">
        <Skeleton className="h-5 w-40 max-w-full" />
        <Skeleton className="h-4 w-64 max-w-full" />
      </div>
      <div className="space-y-1.5"><Skeleton className="h-4 w-28" /><Skeleton className="h-9 w-full" /></div>
      <Skeleton className="h-9 w-44 max-w-full" />
    </div>
  );
}

export function TutorLiveLoading() {
  return (
    <Shell>
      <TutorLiveSetupSkeleton />
    </Shell>
  );
}

export function TutorDocsIndexLoading() {
  return (
    <div role="status" className="min-w-0 space-y-(--group-gap)">
      <LoadingLabel />
      <div aria-hidden className="max-w-3xl space-y-(--section-gap)">
        <Skeleton className="h-9 w-full max-w-sm" />
        {[0, 1].map((category) => (
          <div key={category} className="space-y-1.5">
            <Skeleton className="h-5 w-40 max-w-full" />
            <div className="divide-y divide-border/55 border-t border-border/55">
              {[0, 1].map((row) => (
                <div key={row} className="space-y-1.5 py-(--row-padding)">
                  <Skeleton className="h-4 w-3/5 max-w-full" />
                  <Skeleton className="h-3 w-4/5 max-w-full" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TutorDocLoading() {
  return (
    <div role="status" className="max-w-3xl space-y-(--reading-section-gap)">
      <LoadingLabel />
      <div aria-hidden className="space-y-3">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-7 w-80 max-w-full" />
      </div>
      <div aria-hidden className="space-y-(--reading-section-gap)">
        <Skeleton className="h-4 w-4/5" />
        {[0, 1].map((section) => (
          <div key={section} aria-hidden className="space-y-3">
            <Skeleton className="h-5 w-48" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ))}
      </div>
    </div>
  );
}
