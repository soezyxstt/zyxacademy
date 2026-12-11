"use client";

import { ZyraUsageSkeleton } from "@/components/admin/content-loading-skeletons";
import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { adminUsageQuery, type UsageRangeDays } from "@/lib/admin/ops-query";
import { useQueryAccountId } from "@/hooks/use-query-account";
import { AdminEmptyState, AdminErrorState } from "@/components/admin/state-panels";
import {
  LightweightGroupedBarChart,
  type ChartSeriesConfig,
} from "@/components/admin/lightweight-charts";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAppLocale, useTranslations } from "@/lib/i18n/client";
import { useViewportMode } from "@/hooks/use-viewport-mode";

const USERS_PER_PAGE = 15;

export function ZyraUsageCharts() {
  const t = useTranslations("admin.usageCharts");
  const { locale } = useAppLocale();
  const isMobile = useViewportMode() === "mobile";
  const [dateRange, setDateRange] = useState<UsageRangeDays>(30);
  const [userPage, setUserPage] = useState(1);
  const userId = useQueryAccountId();

  const { data, isPending, error, refetch } = useQuery(adminUsageQuery(userId ?? "", dateRange));

  const localeTag = locale === "id" ? "id-ID" : "en-US";
  const tickDateFormatter = useMemo(
    () => new Intl.DateTimeFormat(localeTag, { day: "numeric", month: "short" }),
    [localeTag],
  );
  const tooltipDateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(localeTag, {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
    [localeTag],
  );

  const formatDateTick = useCallback(
    (value: string) => {
      try {
        const [y, m, d] = value.split("-");
        const date = new Date(Number(y), Number(m) - 1, Number(d));
        return Number.isNaN(date.valueOf()) ? value : tickDateFormatter.format(date);
      } catch {
        return value;
      }
    },
    [tickDateFormatter],
  );

  const formatTooltipLabel = useCallback(
    (label: string) => {
      try {
        const [y, m, d] = label.split("-");
        const date = new Date(Number(y), Number(m) - 1, Number(d));
        return Number.isNaN(date.valueOf()) ? label : tooltipDateFormatter.format(date);
      } catch {
        return label;
      }
    },
    [tooltipDateFormatter],
  );

  const chartSeries = useMemo<ChartSeriesConfig[]>(
    () => [
      {
        key: "inputTokens",
        label: t("input"),
        color: "var(--color-brand-primary)",
        stackId: "tokens",
        yAxis: "left",
      },
      {
        key: "outputTokens",
        label: t("output"),
        color: "var(--color-brand-secondary)",
        stackId: "tokens",
        yAxis: "left",
      },
      {
        key: "requests",
        label: t("requests"),
        color: "var(--color-status-info)",
        yAxis: "right",
      },
    ],
    [t],
  );

  if (error) {
    return (
      <div className="space-y-(--compact-gap)">
        <AdminErrorState message={t("loadFailed")} onRetry={() => refetch()} />
      </div>
    );
  }

  const users = data?.users ?? [];
  const daily = data?.daily ?? [];
  const totalUsers = users.length;
  const totalUserPages = Math.max(1, Math.ceil(totalUsers / USERS_PER_PAGE));
  const safeUserPage = Math.min(userPage, totalUserPages);
  const startUserIndex = (safeUserPage - 1) * USERS_PER_PAGE;
  const endUserIndex = Math.min(startUserIndex + USERS_PER_PAGE, totalUsers);
  const pagedUsers = users.slice(startUserIndex, endUserIndex);

  return (
    <section className="min-w-0 space-y-(--related-gap)">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-body-base font-semibold text-foreground">
            {t("heading")}
          </h2>
        </div>
        <Select
          value={String(dateRange)}
          onValueChange={(val) => {
            setDateRange(val === "7" ? 7 : val === "90" ? 90 : 30);
            setUserPage(1);
          }}
        >
          <SelectTrigger aria-label={t("rangeLabel")} className="h-9 text-body-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7">{t("days", { count: 7 })}</SelectItem>
            <SelectItem value="30">{t("days", { count: 30 })}</SelectItem>
            <SelectItem value="90">{t("days", { count: 90 })}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {isPending || !userId ? (
        <ZyraUsageSkeleton />
      ) : (
        <>
          <div className="min-w-0 space-y-3">
            <h3 className="mb-4 text-body-sm font-semibold text-foreground">
              {t("daily")}
            </h3>
            <div className={daily.length ? "h-56 md:h-72 w-full" : "w-full"}>
              {daily.length > 0 ? (
                <LightweightGroupedBarChart
                  data={daily}
                  xKey="date"
                  series={chartSeries}
                  ariaLabel={t("daily")}
                  maxXTicks={isMobile ? 4 : 7}
                  allowLeftDecimals={false}
                  allowRightDecimals={false}
                  formatXTick={formatDateTick}
                  formatLeftYTick={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))}
                  formatRightYTick={(v) => String(v)}
                  formatTooltipLabel={formatTooltipLabel}
                  formatTooltipValue={(v) => v.toLocaleString(locale)}
                />
              ) : (
                <AdminEmptyState title={t("emptyRange")} />
              )}
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="font-heading text-body-base font-semibold text-foreground">
              {t("userHeading")}
            </h3>
            {users.length === 0 ? (
              <AdminEmptyState title={t("emptyUsers")} />
            ) : (
              <>
                <div className="hidden md:block overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-body-sm">
                    <thead>
                      <tr className="border-b border-border bg-muted/40">
                        <th className="px-4 py-3 text-left font-semibold text-muted-foreground">
                          {t("user")}
                        </th>
                        <th className="px-4 py-3 text-right font-semibold text-muted-foreground">
                          {t("requests")}
                        </th>
                        <th className="px-4 py-3 text-right font-semibold text-muted-foreground">
                          {t("input")}
                        </th>
                        <th className="px-4 py-3 text-right font-semibold text-muted-foreground">
                          {t("output")}
                        </th>
                        <th className="px-4 py-3 text-right font-semibold text-muted-foreground">
                          {t("tokens")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedUsers.length > 0 ? (
                        pagedUsers.map((u) => (
                          <tr
                            key={u.userId}
                            className="border-b border-border last:border-0 transition-colors hover:bg-muted/20"
                          >
                            <td className="px-4 py-3 font-medium text-foreground">
                              {u.name || t("unknownUser")}
                              {u.email && (
                                <span className="block text-body-xs font-normal text-muted-foreground">
                                  {u.email}
                                </span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right text-foreground">
                              {u.requests.toLocaleString(locale)}
                            </td>
                            <td className="px-4 py-3 text-right text-muted-foreground">
                              {u.inputTokens.toLocaleString(locale)}
                            </td>
                            <td className="px-4 py-3 text-right text-muted-foreground">
                              {u.outputTokens.toLocaleString(locale)}
                            </td>
                            <td className="px-4 py-3 text-right font-medium text-foreground">
                              {u.totalTokens.toLocaleString(locale)}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                            {t("emptyUsers")}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <ul className="divide-y divide-border/40 border-y border-border md:hidden">
                  {pagedUsers.map((u) => (
                    <li key={u.userId} className="py-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="m-0 wrap-anywhere text-body-sm font-medium text-foreground">
                            {u.name || t("unknownUser")}
                          </p>
                          {u.email && (
                            <p className="m-0 mt-1 wrap-anywhere text-body-xs text-muted-foreground">
                              {u.email}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <p className="m-0 text-body-sm font-semibold text-foreground">
                            {u.totalTokens.toLocaleString(locale)}
                          </p>
                          <p className="m-0 mt-1 text-body-xs text-muted-foreground">
                            {t("tokens")}
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-body-xs tabular-nums text-muted-foreground">
                        <span>{t("requestCount", { count: u.requests })}</span>
                        <span>
                          {t("tokenCounts", { input: u.inputTokens, output: u.outputTokens })}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {totalUsers > USERS_PER_PAGE && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-body-xs text-muted-foreground">
                <span>
                  {t("pageSummary", {
                    start: startUserIndex + 1,
                    end: endUserIndex,
                    total: totalUsers,
                  })}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeUserPage <= 1}
                    onClick={() => setUserPage((prev) => Math.max(1, prev - 1))}
                  >
                    {t("previous")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeUserPage >= totalUserPages}
                    onClick={() =>
                      setUserPage((prev) => Math.min(totalUserPages, prev + 1))
                    }
                  >
                    {t("next")}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
