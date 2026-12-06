"use client";

import { CalendarCheck, Target } from "lucide-react";
import { useTranslations } from "@/lib/i18n/client";
import { usePathname } from "next/navigation";
import { ApplicationPage } from "@/components/application-page";
import { DashboardSectionHeading } from "@/components/dashboard/dashboard-section-heading";
import { PageHeader } from "@/components/page-header";
import { CourseFlashcardSkeleton, CourseMaterialListSkeleton, CourseMasteryContentSkeleton, CourseOverviewContentSkeleton, CourseProgressContentSkeleton, CourseQuizListSkeleton, CourseTryoutListSkeleton, MaterialReaderContentSkeleton } from "@/components/course/course-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

function TodayPlanRows() {
  return (
    <div className="divide-y divide-border/30">
      {[0, 1, 2].map(i => (
        <div key={i} className="-mx-2 flex items-center gap-3 px-2 py-3.5">
          <Skeleton className="size-5 shrink-0 rounded-md" />
          <Skeleton className="size-4 shrink-0" />
          <Skeleton className="h-4 min-w-0 max-w-md flex-1" />
          {i === 1 && <Skeleton className="h-3 w-16 shrink-0" />}
          <Skeleton className="size-7 shrink-0 rounded-md" />
        </div>
      ))}
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6" data-testid="demo-dashboard-skeleton">
      <div className="-mx-2 flex items-center gap-3 border-b border-border/40 px-2 pb-4 pt-1">
        <Skeleton className="size-14 shrink-0" />
        <div className="min-w-0 flex-1 space-y-1">
          <Skeleton className="h-5 w-40 max-w-full" />
          <Skeleton className="h-5 w-56 max-w-full" />
        </div>
        <Skeleton className="size-4 shrink-0" />
      </div>
      <section>
        <div className="mb-3 flex items-center justify-between gap-3">
          <Skeleton className="h-6 w-40 max-w-full" />
          <Skeleton className="h-4 w-16 shrink-0" />
        </div>
        <TodayPlanRows />
      </section>
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          {[0, 1].map(i => (
            <section key={i} className="space-y-3">
              <Skeleton className="h-6 w-40 max-w-full" />
              {[0, 1, 2, 3].map(j => <Skeleton key={j} className="h-20 w-full" />)}
            </section>
          ))}
        </div>
        <div className="space-y-6 lg:col-span-5">
          {[0, 1, 2].map(i => (
            <section key={i} className="space-y-3">
              <Skeleton className="h-6 w-44 max-w-full" />
              {[0, 1, 2].map(j => <Skeleton key={j} className="h-14 w-full" />)}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DemoTodayPlanSkeleton({ firstName }: { firstName?: string } = {}) {
  const student = useTranslations("student");
  return (
    <div className="mb-4 sm:mb-6" data-testid="demo-today-plan-skeleton" aria-busy="true">
      <PageHeader title={firstName ? <>{student("dashboard.helloPrefix")}, <span className="text-primary">{firstName}</span></> : <Skeleton className="h-7 w-40 max-w-full" />} />
      <section>
        <DashboardSectionHeading icon={CalendarCheck} title={student("dashboard.studyPlan")} meta={<Skeleton className="h-4 w-16" />} />
        <TodayPlanRows />
      </section>
    </div>
  );
}

export function DemoMasterySkeleton() {
  return (
    <section className="space-y-6" data-testid="demo-mastery-skeleton" aria-busy="true">
      {[0, 1, 2, 3].map(i => (
        <div key={i}>
          <DashboardSectionHeading icon={Target} title={<Skeleton className="h-6 w-48 max-w-full" />} meta={<Skeleton className="h-4 w-20" />} />
          <div className="divide-y divide-border/30">
            {[0, 1, 2].map(j => (
              <div key={j} className="flex flex-col gap-2 py-3.5 first:pt-1">
                <div className="flex items-start justify-between gap-3">
                  <Skeleton className="h-4 w-2/5 max-w-full" />
                  <Skeleton className="h-4 w-10 shrink-0" />
                </div>
                <Skeleton className="h-1.5 w-2/3 max-w-full" />
              </div>
            ))}
          </div>
          <div className="mt-3 border-t border-border/40 pt-2.5">
            <Skeleton className="h-4 w-36 max-w-full" />
          </div>
        </div>
      ))}
    </section>
  );
}

function DemoGroupsSkeleton() {
  return (
    <div className="space-y-(--section-gap)" aria-hidden="true">
      <section className="border-t border-border/25 py-(--row-padding)">
        <div className="flex flex-wrap items-start justify-between gap-(--compact-gap) border-b border-border/25 pb-(--related-gap)">
          <div className="min-w-0">
            <Skeleton className="h-7 w-52 max-w-full" />
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <Skeleton className="h-5 w-16 rounded-md" />
              <Skeleton className="h-4 w-40 max-w-full" />
            </div>
          </div>
          <Skeleton className="h-7 w-36 max-w-full shrink-0 rounded-md" />
        </div>
        <div className="py-4">
          <div className="flex items-end justify-between gap-(--related-gap)">
            <div className="space-y-1">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-7 w-44 max-w-full" />
            </div>
            <Skeleton className="h-7 w-20 shrink-0" />
          </div>
          <Skeleton className="mt-3 h-1.5 w-full" />
          <div className="mt-2 flex flex-wrap justify-between gap-2">
            <Skeleton className="h-4 w-36 max-w-full" />
            <Skeleton className="h-4 w-28 max-w-full" />
          </div>
        </div>
        <div className="grid border-t border-border/30 sm:grid-cols-2">
          <div className="space-y-1 py-4 sm:pr-5">
            <Skeleton className="h-5 w-48 max-w-full" />
            <Skeleton className="h-4 w-40 max-w-full" />
          </div>
          <div className="space-y-1 border-t border-border/30 py-(--panel-padding) sm:border-l sm:border-t-0 sm:pl-5">
            <Skeleton className="h-5 w-48 max-w-full" />
            <Skeleton className="h-4 w-40 max-w-full" />
          </div>
        </div>
      </section>
    </div>
  );
}

function DemoQuizPlayerSkeleton() {
  return <div data-testid="demo-quiz-player-skeleton" className="grid grid-cols-1 items-start gap-4 md:gap-6 lg:grid-cols-12">
    <div className="space-y-4 md:space-y-5 lg:col-span-8">
      <div className="flex flex-col gap-2.5 border-b border-border pb-3 sm:flex-row sm:items-center sm:gap-4 md:pb-4"><div className="flex-1 space-y-1.5"><div className="flex justify-between"><Skeleton className="h-4 w-20" /><Skeleton className="h-4 w-24" /></div><Skeleton className="h-2 w-full" /></div><Skeleton className="h-8 w-24 shrink-0" /></div>
      <div className="space-y-5 rounded-xl border border-border/85 bg-card p-4 md:rounded-2xl md:p-6"><div className="flex gap-3"><Skeleton className="size-8 shrink-0" /><Skeleton className="h-5 w-3/4" /></div><div className="space-y-3">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}</div><div className="flex justify-between"><Skeleton className="h-9 w-24" /><Skeleton className="h-9 w-24" /></div></div>
    </div>
    <div className="space-y-4 lg:col-span-4 lg:border-l lg:border-border lg:pl-6"><Skeleton className="h-5 w-40" /><Skeleton className="h-4 w-56 max-w-full" /><div className="flex gap-2">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="size-9" />)}</div></div>
  </div>;
}

export function DemoViewSkeleton({ view }: { view: string }) {
  const t = useTranslations("ui.status");
  let body;
  switch (view) {
    case "overview": case "zyra": body = <CourseOverviewContentSkeleton />; break;
    case "documents": body = <CourseMaterialListSkeleton />; break;
    case "article": case "diktat": body = <MaterialReaderContentSkeleton />; break;
    case "mastery": body = <CourseMasteryContentSkeleton />; break;
    case "progress": body = <CourseProgressContentSkeleton />; break;
    case "flashcards": body = <CourseFlashcardSkeleton />; break;
    case "groups": body = <DemoGroupsSkeleton />; break;
    case "quiz": body = <DemoQuizPlayerSkeleton />; break;
    case "quiz-list": case "quiz-start": case "quiz-review": case "quiz-summary": body = <CourseQuizListSkeleton />; break;
    case "tryout-list": case "tryout": case "tryout-review": body = <CourseTryoutListSkeleton />; break;
    case "dashboard": body = <DashboardSkeleton />; break;
    default: body = <div className="space-y-4"><Skeleton className="h-8 w-48 max-w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-40 w-full" /></div>;
  }
  if (view === "article" || view === "diktat") {
    return <div role="status" aria-busy="true" aria-label={t("loading")}>{body}</div>;
  }
  return <ApplicationPage aria-busy="true" aria-label={t("loading")}>{body}</ApplicationPage>;
}

export function DemoLoading() {
  const pathname = usePathname();
  const last = pathname.split("/").filter(Boolean).at(-1);
  const view = last === "demo" ? "dashboard" : last ?? "dashboard";
  return <div className="min-h-screen bg-background md:flex" aria-busy="true">
    <aside className="hidden w-[248px] max-w-[248px] shrink-0 space-y-5 border-r border-border bg-card px-3 py-5 md:block"><Skeleton className="h-9 w-20" /><Skeleton className="h-24 w-full" />{[0, 1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="h-9 w-full" />)}</aside>
    <div className="min-w-0 flex-1"><div className="h-[var(--mobile-navbar-height,3.25rem)] border-b border-border px-4 py-3 md:hidden"><Skeleton className="h-8 w-32" /></div><DemoViewSkeleton view={view} /></div>
  </div>;
}
