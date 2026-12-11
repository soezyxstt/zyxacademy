"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ScanSearch,
  Target,
  Users,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Minus,
} from "lucide-react";
import { toast } from "@/components/ui/toast";
import { queryKeys } from "@/lib/query/keys";
import { useAppLocale, useTranslations } from "@/lib/i18n/client";
import { MathText } from "@/components/course/math-text";
import { useMobilePageActions } from "@/components/navigation/mobile-chrome-context";
import { MobileTopNavActionButton } from "@/components/navigation/mobile-top-navbar";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Reveal } from "@/components/ui/reveal";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DistributionBar } from "@/components/tutor/distribution-bar";
import { ConceptRanking } from "@/components/tutor/concept-ranking";
import { WatchlistTable } from "@/components/tutor/watchlist-table";
import dynamic from "next/dynamic";
import type { SnapshotPayload, WeakConcept } from "@/lib/cohort-analytics";

const ConceptDrilldown = dynamic(
  () => import("@/components/tutor/concept-drilldown").then((module) => module.ConceptDrilldown),
  { ssr: false, loading: () => null }
);

function relativeTime(date: Date, locale: string, justNow: string): string {
  const hours = Math.floor((Date.now() - date.getTime()) / (1000 * 60 * 60));
  if (hours < 1) return justNow;
  return new Intl.RelativeTimeFormat(locale === "id" ? "id-ID" : "en-US", { numeric: "auto" }).format(-hours, "hour");
}

interface Props {
  courseId: string;
  analytics: SnapshotPayload;
  updatedAt: string | null;
}

const sectionTitle = "flex min-w-0 items-center gap-2 font-heading text-body-base font-bold text-foreground";
const headingIcon = "size-4 shrink-0 text-muted-foreground";
const metadata = "text-body-xs tabular-nums text-muted-foreground";
const section = "min-w-0 space-y-2 border-t border-border pt-4";
const emptyMessage = "text-body-sm text-muted-foreground";

export function AnalyticsClient({ courseId, analytics, updatedAt }: Props) {
  const router = useRouter();
  const t = useTranslations("tutor.analytics");
  const routeT = useTranslations("tutor.routeTitles");
  const { locale } = useAppLocale();
  const refreshMutation = useMutation({
    mutationKey: [...queryKeys.tutor.analytics(courseId), "refresh"],
    mutationFn: async () => {
      const response = await fetch(`/api/tutor/analytics/refresh?courseId=${encodeURIComponent(courseId)}`, {
        method: "POST",
      });
      if (!response.ok) throw new Error("Refresh failed");
    },
    retry: false,
    networkMode: "always",
  });
  const isPending = refreshMutation.isPending;
  const refreshAsync = refreshMutation.mutateAsync;
  const [drillConcept, setDrillConcept] = useState<WeakConcept | null>(null);
  const [drillMounted, setDrillMounted] = useState(false);
  const conceptLabelPrefix = useId();
  const drillTrigger = useRef<HTMLButtonElement | null>(null);
  const refreshLabel = t("refresh");
  const refreshFailed = t("refreshFailed");

  const handleRefresh = useCallback(() => {
    void (async () => {
      try {
        await refreshAsync();
        router.refresh();
      } catch {
        toast.error(refreshFailed);
      }
    })();
  }, [refreshAsync, refreshFailed, router]);

  const refreshAction = useMemo(() => (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <MobileTopNavActionButton label={refreshLabel} aria-busy={isPending} disabled={isPending} onClick={handleRefresh}>
            <RefreshCw className={isPending ? "animate-spin motion-reduce:animate-none" : undefined} aria-hidden />
          </MobileTopNavActionButton>
        </TooltipTrigger>
        <TooltipContent>{refreshLabel}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  ), [handleRefresh, isPending, refreshLabel]);
  const refreshInNavbar = useMobilePageActions(refreshAction);

  const priorityNames = new Set(analytics.weakConcepts.map((concept) => concept.conceptName));
  const otherConcepts = analytics.allConcepts.filter((concept) => !priorityNames.has(concept.conceptName));
  const drillTrends = drillConcept ? (analytics.conceptTrends[drillConcept.conceptName] ?? []) : [];
  const drillMissed = drillConcept ? (analytics.mostMissed[drillConcept.conceptName] ?? []) : [];
  const headlineMetrics = [
    { label: routeT("enrolled"), value: analytics.enrolledCount },
    { label: routeT("activeThisWeek"), value: analytics.activeCount },
    ...(analytics.engagement.quizParticipationPct > 0
      ? [{ label: routeT("quizParticipation"), value: `${analytics.engagement.quizParticipationPct}%` }]
      : []),
  ];

  return (
    <div className="space-y-(--section-gap)">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-(--related-gap) gap-y-2">
        <dl className="flex min-w-0 flex-wrap items-baseline gap-x-(--related-gap) gap-y-1">
          {headlineMetrics.map(({ label, value }) => (
            <div key={label} className="flex flex-wrap items-baseline gap-x-1.5">
              <dt className={metadata}>{label}</dt>
              <dd className="text-body-sm font-semibold tabular-nums text-foreground">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex min-w-0 items-center gap-2">
          <span className={metadata} aria-live="polite">
            {updatedAt ? (
              <time dateTime={updatedAt}>{t("updated", { relative: relativeTime(new Date(updatedAt), locale, t("justNow")) })}</time>
            ) : t("notCalculated")}
          </span>
          {!refreshInNavbar && refreshAction}
        </div>
      </div>

      <Reveal>
        <div className="grid items-start gap-y-(--section-gap) xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] xl:gap-x-10">
          <div className="contents xl:block xl:min-w-0 xl:space-y-(--section-gap)">
            <section className={section} aria-labelledby="weak-heading">
              <h2 id="weak-heading" className={sectionTitle}>
                <Target className={headingIcon} aria-hidden />
                {t("priorityConcepts")}
              </h2>
              {analytics.weakConcepts.length === 0 ? (
                <p className={emptyMessage}>{t("insufficientConceptData")}</p>
              ) : (
                <ul className="divide-y divide-border/30">
                  {analytics.weakConcepts.map((concept, index) => {
                    const trends = analytics.conceptTrends[concept.conceptName] ?? [];
                    const first = trends[0];
                    const last = trends.at(-1);
                    const change = first && last && trends.length > 1 ? last.avgMastery - first.avgMastery : null;
                    const TrendIcon = change === null ? null : change > 0 ? TrendingUp : change < 0 ? TrendingDown : Minus;
                    const labelId = `${conceptLabelPrefix}-${index}`;
                    return (
                      <li key={concept.conceptName} className="grid min-h-11 min-w-0 grid-cols-[minmax(0,1fr)_3.5rem_auto] items-center gap-x-2 py-(--row-padding)">
                        <div className="min-w-0">
                          <div id={labelId} className="wrap-anywhere text-body-sm font-medium text-foreground">
                            <MathText>{concept.conceptName}</MathText>
                          </div>
                          <span className={metadata}>{t("students", { count: concept.studentCount })}</span>
                        </div>
                        <div className="space-y-1 tabular-nums text-foreground">
                          <span className="flex items-center justify-end gap-1.5 text-body-sm">
                            <span className="sr-only">{t("averageMastery")}: </span>{concept.avgMastery}
                            {TrendIcon && change !== null && (
                              <>
                                <TrendIcon className={change > 0 ? "size-4 text-status-success" : change < 0 ? "size-4 text-status-warning" : "size-4 text-muted-foreground"} aria-hidden />
                                <span className="sr-only">
                                  {change > 0 ? t("trendIncreasing") : change < 0 ? t("trendDecreasing") : t("trendStable")}
                                </span>
                              </>
                            )}
                          </span>
                          <DistributionBar low={concept.bucketLow} mid={concept.bucketMid} high={concept.bucketHigh} total={concept.studentCount} className="w-full" />
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-lg"
                          aria-haspopup="dialog"
                          aria-labelledby={`${labelId}-action ${labelId}`}
                          onClick={(event) => {
                            drillTrigger.current = event.currentTarget;
                            setDrillMounted(true);
                            setDrillConcept(concept);
                          }}
                        >
                          <span id={`${labelId}-action`} className="sr-only">{t("viewConcept")}</span>
                          <ChevronRight className="text-muted-foreground" aria-hidden />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {otherConcepts.length > 0 && (
                <Collapsible className="border-t border-border/30">
                  <CollapsibleTrigger asChild>
                    <Button variant="ghost" className="group h-auto min-h-11 w-full justify-between whitespace-normal px-0 text-left">
                      {t("moreConcepts", { count: otherConcepts.length })}
                      <ChevronDown className="size-4 shrink-0 text-muted-foreground group-data-[state=open]:rotate-180" aria-hidden />
                    </Button>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <ConceptRanking concepts={otherConcepts} />
                  </CollapsibleContent>
                </Collapsible>
              )}
            </section>

            <section className={`max-xl:order-3 ${section}`} aria-labelledby="misconceptions-heading">
              <h2 id="misconceptions-heading" className={sectionTitle}>
                <ScanSearch className={headingIcon} aria-hidden />
                {t("commonMisconceptions")}
              </h2>
              {analytics.topMisconceptions.length === 0 ? (
                <p className={emptyMessage}>{t(updatedAt ? "noMisconceptions" : "notCalculated")}</p>
              ) : (
                <ul className="divide-y divide-border/30">
                  {analytics.topMisconceptions.slice(0, 10).map((item) => (
                    <li key={item.misconceptionKoId} className="flex items-start justify-between gap-(--compact-gap) py-(--row-padding)">
                      <div className="min-w-0">
                        <MathText className="block wrap-anywhere text-body-sm font-medium text-foreground" as="span">{item.label}</MathText>
                        <span className={`block wrap-anywhere ${metadata}`}>
                          <MathText as="span">{item.conceptName}</MathText> &middot; {t("attempts", { count: item.sampleSize })}
                        </span>
                      </div>
                      <span className="shrink-0 text-body-sm tabular-nums text-foreground">{item.pctSelected}%</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
          <div className="contents xl:block xl:min-w-0 xl:space-y-(--section-gap)">
            <section className={`max-xl:order-1 ${section}`} aria-labelledby="watchlist-heading">
              <h2 id="watchlist-heading" className={sectionTitle}>
                <Users className={headingIcon} aria-hidden />
                {t("needsAttention")}
              </h2>
              {!updatedAt && analytics.watchlist.length === 0 ? (
                <p className={emptyMessage}>{t("watchlistNotCalculated")}</p>
              ) : (
                <WatchlistTable students={analytics.watchlist} />
              )}
            </section>

            <section className={`max-xl:order-2 ${section}`} aria-labelledby="interventions-heading">
              <h2 id="interventions-heading" className={sectionTitle}>
                <ClipboardCheck className={headingIcon} aria-hidden />
                {t("activeInterventions")}
              </h2>
              {analytics.interventionCounts.length === 0 ? (
                <p className={emptyMessage}>{t("noInterventions")}</p>
              ) : (
                <ul className="divide-y divide-border/30">
                  {analytics.interventionCounts.map((item) => (
                    <li key={item.conceptName} className="flex items-start justify-between gap-(--compact-gap) py-(--row-padding)">
                      <MathText className="min-w-0 wrap-anywhere text-body-sm text-foreground" as="span">{item.conceptName}</MathText>
                      <span className="shrink-0 text-body-sm tabular-nums text-foreground">{item.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      </Reveal>

      {drillMounted && (
        <ConceptDrilldown
          open={drillConcept !== null}
          onClose={() => setDrillConcept(null)}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            drillTrigger.current?.focus();
          }}
          concept={drillConcept}
          trends={drillTrends}
          mostMissed={drillMissed}
          courseId={courseId}
        />
      )}
    </div>
  );
}
