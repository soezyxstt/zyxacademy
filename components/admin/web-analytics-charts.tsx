"use client";

import { useMemo } from "react";
import type { AnalyticsDashboardData } from "@/lib/analytics-dashboard";
import { useAppLocale, useTranslations } from "@/lib/i18n/client";
import { useViewportMode } from "@/hooks/use-viewport-mode";
import { AdminEmptyState } from "@/components/admin/state-panels";
import { LightweightLineChart, type ChartSeriesConfig } from "@/components/admin/lightweight-charts";

export function WebAnalyticsCharts({ data }: { data: AnalyticsDashboardData["dailyData"] }) {
  const t = useTranslations("adminOps.webAnalytics");
  const { locale } = useAppLocale();
  const isMobile = useViewportMode() === "mobile";
  const localeTag = locale === "id" ? "id-ID" : "en-US";

  const chartData = useMemo(() => {
    const date = new Intl.DateTimeFormat(localeTag, {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
    return data.map((point) => {
      const day = new Date(point.date);
      return {
        ...point,
        displayDate: Number.isNaN(day.valueOf()) ? point.date : date.format(day),
      };
    });
  }, [data, localeTag]);

  const series = useMemo<ChartSeriesConfig[]>(
    () => [
      {
        key: "views",
        label: t("views"),
        color: "var(--color-brand-primary)",
      },
      {
        key: "sessions",
        label: t("chartSessions"),
        color: "var(--color-tertiary-1)",
        dashed: true,
      },
    ],
    [t],
  );

  if (chartData.length === 0) {
    return <AdminEmptyState compact title={t("noChartData")} />;
  }

  return (
    <div className="h-56 w-full md:h-72">
      <LightweightLineChart
        data={chartData}
        xKey="displayDate"
        series={series}
        ariaLabel={t("visitorsTrend")}
        maxXTicks={isMobile ? 4 : 7}
        allowDecimals={false}
        formatYTick={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v))}
        formatTooltipValue={(v) => v.toLocaleString(localeTag)}
      />
    </div>
  );
}
