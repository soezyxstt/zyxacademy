"use client";

import { useMemo } from "react";
import {
  FEATURE_USAGE_KEYS,
  type FeatureUsageDailyPoint,
  type FeatureUsageKey,
} from "@/lib/feature-usage-engine";
import { useAppLocale, useTranslations } from "@/lib/i18n/client";
import { useViewportMode } from "@/hooks/use-viewport-mode";
import { AdminEmptyState } from "@/components/admin/state-panels";
import {
  LightweightStackedBarChart,
  type ChartSeriesConfig,
} from "@/components/admin/lightweight-charts";

const FEATURE_COLORS: Record<FeatureUsageKey, string> = {
  materi: "var(--color-brand-primary)",
  flashcard: "var(--color-tertiary-1)",
  kuis: "var(--color-brand-secondary)",
  tryout: "var(--color-status-info)",
  kuisLive: "var(--color-status-warning)",
  zyra: "var(--color-status-success)",
  diskusi: "var(--color-chart-4, var(--color-primary))",
  tutorial: "var(--color-chart-5, var(--color-muted-foreground))",
};

export function FeatureDailyChart({ daily }: { daily: FeatureUsageDailyPoint[] }) {
  const t = useTranslations("adminOps");
  const { locale } = useAppLocale();
  const isMobile = useViewportMode() === "mobile";
  const localeTag = locale === "id" ? "id-ID" : "en-US";

  const activeKeys = useMemo(
    () => FEATURE_USAGE_KEYS.filter((key) => daily.some((point) => point[key] > 0)),
    [daily],
  );

  const axisNumber = useMemo(
    () => new Intl.NumberFormat(localeTag, { notation: "compact", maximumFractionDigits: 1 }),
    [localeTag],
  );

  const tooltipNumber = useMemo(() => new Intl.NumberFormat(localeTag), [localeTag]);

  const chartData = useMemo(() => {
    const dateFormatter = new Intl.DateTimeFormat(localeTag, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    return daily.map((point) => {
      const day = new Date(point.date);
      return {
        ...point,
        displayDate: Number.isNaN(day.valueOf()) ? point.date : dateFormatter.format(day),
      };
    });
  }, [daily, localeTag]);

  const series = useMemo<ChartSeriesConfig[]>(
    () =>
      activeKeys.map((key) => ({
        key,
        label: t(`featureUsageUI.featureLabels.${key}`),
        color: FEATURE_COLORS[key],
        stackId: "usage",
      })),
    [activeKeys, t],
  );

  if (activeKeys.length === 0) return <AdminEmptyState compact title={t("featureUsageUI.noDailyData")} />;

  return (
    <div className="h-56 w-full md:h-72">
      <LightweightStackedBarChart
        data={chartData}
        xKey="displayDate"
        series={series}
        ariaLabel={t("featureUsageUI.daily")}
        maxXTicks={isMobile ? 4 : 7}
        allowDecimals={false}
        formatYTick={(value) => axisNumber.format(value)}
        formatTooltipValue={(value) => tooltipNumber.format(value)}
      />
    </div>
  );
}
