"use client";

import { useTodayPlan } from "@/hooks/use-today-plan";
import { StudentAccountBoundary } from "@/components/student-account-boundary";
import type { TodayData } from "@/lib/student/today-query";
import Link from "next/link";
import { Layers, ListChecks, BookOpen, ArrowRight, CalendarCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DashboardSectionCount,
  DashboardSectionHeading,
} from "@/components/dashboard/dashboard-section-heading";
import { PageHeader } from "@/components/page-header";
import { cn } from "@/lib/utils";
import { useTranslations } from "@/lib/i18n/client";

export type { TodayData } from "@/lib/student/today-query";
type PlanItem = TodayData["items"][number];

const KIND_ICON: Record<PlanItem["kind"], React.ComponentType<{ className?: string }>> = {
  flashcards: Layers,
  quiz: ListChecks,
  module: BookOpen,
};

type TodayAdapter = { data: TodayData; complete: (itemId: string) => void };

export function TodayPlan({
  firstName,
  serverUserId,
  initialItems,
  adapter,
}: {
  firstName: string;
  serverUserId?: string;
  initialItems?: TodayData["items"];
  adapter?: TodayAdapter;
}) {
  if (adapter) return <TodayPlanView firstName={firstName} data={adapter.data} loading={false} complete={adapter.complete} />;
  return <StudentAccountBoundary>{({ data, isPending }) => {
    if (data?.user.id) {
      const matchesServerUser = !serverUserId || serverUserId === data.user.id;
      return (
        <LiveTodayPlan
          key={data.user.id}
          firstName={matchesServerUser ? firstName : data.user.name.split(" ")[0] ?? ""}
          userId={data.user.id}
          initialItems={matchesServerUser ? initialItems : undefined}
        />
      );
    }
    return <TodayPlanView firstName={firstName} data={null} loading={isPending} complete={() => {}} />;
  }}</StudentAccountBoundary>;
}

function LiveTodayPlan({
  firstName,
  userId,
  initialItems,
}: {
  firstName: string;
  userId: string;
  initialItems?: TodayData["items"];
}) {
  const { data, loading, complete } = useTodayPlan(userId);
  const resolvedData =
    data ?? (initialItems !== undefined ? { streak: { current: 0, longest: 0 }, items: initialItems } : null);
  const resolvedLoading = initialItems !== undefined ? false : loading;
  return <TodayPlanView firstName={firstName} data={resolvedData} loading={resolvedLoading} complete={complete} />;
}

function TodayPlanView({ firstName, data, loading, complete }: { firstName: string; data: TodayData | null; loading: boolean; complete: (itemId: string) => void }) {
  const t = useTranslations("student");
  if (!loading && !data) return null;

  const doneCount = data?.items.filter((i) => i.done).length ?? 0;
  const total = data?.items.length ?? 0;
  const allDone = total > 0 && doneCount === total;


  return (
    <div data-testid="demo-ready-today-plan">
      <PageHeader
        title={
          <>
            {t("dashboard.helloPrefix")}, <span className="text-primary">{firstName}</span>
          </>
        }
      />

      {(loading || total > 0) && (
        <section>
          <DashboardSectionHeading
            icon={CalendarCheck}
            title={t("dashboard.studyPlan")}
            actions={
              !loading ? (
                <DashboardSectionCount tone={allDone ? "success" : "muted"}>
                  {t("dashboard.completedCount", { done: doneCount, total })}
                </DashboardSectionCount>
              ) : null
            }
          />

          {loading ? (
            <div className="divide-y divide-border/30 zebra-no-rows">
              {[1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3 rounded-lg px-2 py-3.5 -mx-2">
                  <div className="size-5 shrink-0 animate-pulse rounded-md bg-muted" />
                  <div className="size-4 shrink-0 animate-pulse rounded-md bg-muted" />
                  <div className="h-5 min-w-0 flex-1 animate-pulse rounded-md bg-muted" />
                  <div className="size-8 shrink-0 animate-pulse rounded-md bg-muted" />
                </div>
              ))}
            </div>
          ) : allDone ? (
            <div className="py-2.5 text-body-sm text-foreground">
              <p className="text-body-sm font-semibold">{t("dashboard.allTargetsDone")}</p>
            </div>
          ) : (
            <ul className="divide-y divide-border/30 zebra-no-rows">
              {data!.items.map((item) => {
                const Icon = KIND_ICON[item.kind];
                return (
                  <li
                    key={item.id}
                    className="group -mx-2 flex items-center gap-3 rounded-lg px-2 py-3.5 transition-colors hover:bg-muted/40"
                  >
                    <Checkbox
                      checked={item.done}
                      disabled={item.done}
                      aria-label={
                        item.done
                          ? t("dashboard.itemDone", { title: item.title })
                          : t("dashboard.markItemDone", { title: item.title })
                      }
                      onCheckedChange={(checked) => {
                        if (checked === true && !item.done) complete(item.id);
                      }}
                      className="size-5 shrink-0 rounded-md border-foreground/60 bg-background hover:border-foreground/80 data-[state=checked]:border-status-success data-[state=checked]:bg-status-success data-[state=checked]:text-primary-foreground disabled:cursor-default disabled:opacity-100"
                    />

                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />

                    <Link
                      href={item.href}
                      className={cn(
                        "min-w-0 flex-1 break-words text-body-sm font-semibold text-foreground transition-colors hover:text-primary",
                        item.done && "text-muted-foreground line-through"
                      )}
                    >
                      {item.title}
                    </Link>

                    {item.count != null && (
                      <span className="shrink-0 text-body-xs tabular-nums text-muted-foreground">
                        {item.kind === "flashcards"
                          ? t("dashboard.todayTargetCards", { count: item.count })
                          : t("dashboard.cardsCount", { count: item.count })}
                      </span>
                    )}

                    <Button variant="ghost" size="icon-sm" asChild className="shrink-0 rounded-md hover:bg-muted/60">
                      <Link href={item.href} aria-label={t("dashboard.openItem", { title: item.title })}>
                        <ArrowRight className="size-4 text-muted-foreground/60 transition-transform [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5 group-hover:text-foreground" />
                      </Link>
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
