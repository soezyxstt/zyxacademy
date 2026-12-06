"use client";

import type { StudyStatisticsData } from "@/types/course-learning";
import { Skeleton } from "@/components/ui/skeleton";
import { useTranslations } from "@/lib/i18n/client";

const comparisonLayout = "flex min-w-0 flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2";
const metricRow = "flex min-w-0 items-baseline justify-between gap-x-3 py-1.5 sm:inline-flex sm:justify-start sm:gap-x-1.5 sm:py-0";

export function StudyStatisticsSkeleton() {
  const t = useTranslations("studentCourse");
  return (
    <div className={comparisonLayout} aria-busy="true">
      {(["studyTime", "completedDocuments", "reviewedCards", "streak"] as const).map((id) => (
        <div key={id} className={metricRow}>
          <span className="min-w-0 wrap-anywhere text-body-sm text-muted-foreground">{t(`course.statistics.${id}`)}</span>
          <Skeleton className="h-5 w-16 shrink-0" />
        </div>
      ))}
    </div>
  );
}

interface StudyStatisticsCardProps {
  data: (Omit<StudyStatisticsData, "studyTimeMin" | "cardsReviewedCount"> & { studyTimeMin: number | null; cardsReviewedCount: number | null }) | null;
  isLoading?: boolean;
}

export function StudyStatisticsCard({
  data,
  isLoading = false,
}: StudyStatisticsCardProps) {
  const t = useTranslations("studentCourse");
  if (isLoading) {
    return <StudyStatisticsSkeleton />;
  }

  const stats = data || {
    studyTimeMin: 0,
    completedMaterialsCount: 0,
    cardsReviewedCount: 0,
    currentStreakDays: 0,
  };
  const metrics = [
    { id: "studyTime", value: stats.studyTimeMin === null ? "-" : t("course.statistics.minutes", { count: stats.studyTimeMin }) },
    { id: "completedDocuments", value: t("course.statistics.materials", { count: stats.completedMaterialsCount }) },
    { id: "reviewedCards", value: stats.cardsReviewedCount === null ? "-" : t("course.statistics.reviews", { count: stats.cardsReviewedCount }) },
    { id: "streak", value: t("course.statistics.days", { count: stats.currentStreakDays }) },
  ] as const;

  return (
    <dl className={comparisonLayout} aria-label={t("course.statistics.title")}>
      {metrics.map(({ id, value }) => (
        <div key={id} className={metricRow}>
          <dt className="min-w-0 wrap-anywhere text-body-sm text-muted-foreground">{t(`course.statistics.${id}`)}</dt>
          <dd className="shrink-0 text-body-sm font-semibold tabular-nums text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
