"use client";

/**
 * app/admin/notifications/_components/history-table.tsx
 *
 * Displays the paginated notification history for the admin.
 * Shows the recipient (name + id), message, type, delivery status, read status
 * and timestamp. Delivery status is derived from the persisted FCM stats:
 * - attempted === 0 -> the user had no registered device (never pushed).
 * - succeeded > 0 && failedCount === 0 -> delivered to every device.
 * - succeeded > 0 && failedCount > 0 -> delivered to some devices.
 * - succeeded === 0 && attempted > 0 -> every device failed.
 */

import { useEffect, useState, useTransition } from "react";
import { CheckCircle2, Circle, ChevronLeft, ChevronRight, AlertTriangle, Ban } from "lucide-react";
import { AdminEmptyState } from "@/components/admin/state-panels";
import { Button } from "@/components/ui/button";
import { AdminTable } from "@/components/admin/table";
import { getNotificationHistoryAction, type NotificationHistoryRow } from "../actions";
import { useTranslations, useAppLocale } from "@/lib/i18n/client";
import { MiddleTruncate } from "@/components/ui/middle-truncate";

// ─── Type labels and colors ───────────────────────────────────────────────────

function TypeBadge({ label }: { type: string; label: string }) {
  return (
    <span className="inline-flex items-center rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 text-body-xs font-medium text-foreground">
      {label}
    </span>
  );
}

// ─── Delivery status ──────────────────────────────────────────────────────────

function DeliveryStatus({ row }: { row: NotificationHistoryRow }) {
  const t = useTranslations("adminOps");
  const { attempted, succeeded, failedCount } = row;

  if (attempted === 0) {
    return (
      <span className="flex items-center gap-1 text-body-xs text-muted-foreground">
        <Ban className="size-3.5" />
        {t("notificationUI.noDevice")}
      </span>
    );
  }
  if (succeeded > 0 && failedCount === 0) {
    return (
      <span className="flex items-center gap-1 text-body-xs text-status-success">
        <CheckCircle2 className="size-3.5" />
        {t("notificationUI.sent")}
      </span>
    );
  }
  if (succeeded > 0 && failedCount > 0) {
    return (
      <span className="flex items-center gap-1 text-body-xs text-status-warning">
        <AlertTriangle className="size-3.5" />
        {t("notificationUI.partial")}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1 text-body-xs text-status-error">
      <AlertTriangle className="size-3.5" />
      {t("notificationUI.failed")}
    </span>
  );
}

// ─── Relative time helper ─────────────────────────────────────────────────────

function formatRelative(date: Date, t: ReturnType<typeof useTranslations>): string {
  const now = Date.now();
  const diff = now - new Date(date).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return t("notificationUI.justNow");
  if (mins < 60) return t("notificationUI.minutes", { count: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t("notificationUI.hours", { count: hours });
  const days = Math.floor(hours / 24);
  return t("notificationUI.days", { count: days });
}

// Renders a deterministic UTC ISO date on the initial (server) render and
// only switches to the relative label and localized title after mount, so
// server and client markup match regardless of timezone or minute boundary.
function RelativeTimestamp({ createdAt, className }: { createdAt: Date | string; className?: string }) {
  const t = useTranslations("adminOps");
  const { locale } = useAppLocale();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const date = new Date(createdAt);
  const iso = date.toISOString();

  if (!mounted) {
    return (
      <time dateTime={iso} title={iso} className={className}>
        {iso.slice(0, 10)}
      </time>
    );
  }

  return (
    <time
      dateTime={iso}
      title={date.toLocaleString(locale === "en" ? "en-US" : "id-ID")}
      className={className}
    >
      {formatRelative(date, t)}
    </time>
  );
}

// ─── Component ────────────────────────────────────────────────────────────────

interface Props {
  history: NotificationHistoryRow[];
  total: number;
  pageSize: number;
}

export function NotificationHistoryTable({ history: initialHistory, total, pageSize }: Props) {
  const t = useTranslations("adminOps");
  const [history, setHistory] = useState(initialHistory);
  const [page, setPage] = useState(1);
  const [isPending, startTransition] = useTransition();

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const loadPage = (nextPage: number) => {
    if (nextPage < 1 || nextPage > totalPages || nextPage === page) return;
    startTransition(async () => {
      const result = await getNotificationHistoryAction(nextPage, pageSize);
      setHistory(result.rows);
      setPage(nextPage);
    });
  };

  if (total === 0) {
    return (
      <AdminEmptyState title={t("notificationUI.emptyHistory")} />
    );
  }

  return (
    <div className="space-y-3">
      {/* Desktop table */}
      <div className="hidden md:block">
        <AdminTable>
          {/* Header */}
          <div className="grid grid-cols-[1.6fr_auto_auto_auto_auto] gap-4 px-5 py-3 border-b border-border bg-muted/30">
            <span className="text-body-xs font-semibold text-muted-foreground">{t("notificationUI.message")}</span>
            <span className="text-body-xs font-semibold text-muted-foreground">{t("notificationUI.type")}</span>
            <span className="text-body-xs font-semibold text-muted-foreground">{t("notificationUI.status")}</span>
            <span className="text-body-xs font-semibold text-muted-foreground">{t("notificationUI.read")}</span>
            <span className="text-body-xs font-semibold text-muted-foreground">{t("notificationUI.time")}</span>
          </div>

          {/* Rows */}
          <ul className="divide-y divide-border/60">
            {history.map((row) => (
              <li
                key={row.id}
                className="grid grid-cols-[1.6fr_auto_auto_auto_auto] gap-4 px-5 py-3.5 hover:bg-muted/20 transition-colors"
              >
                {/* Message */}
                <div className="min-w-0">
                  <MiddleTruncate as="p" text={row.title} className="text-body-sm font-medium text-foreground" />
                  {row.body ? (
                    <p className="text-body-xs text-muted-foreground truncate mt-0.5">{row.body}</p>
                  ) : null}
                  <p className="text-body-xs text-muted-foreground truncate mt-1">
                    {row.userName || row.userId}
                  </p>
                </div>

                {/* Type badge */}
                <div className="flex items-center">
                  <TypeBadge type={row.type} label={t(`notificationUI.types.${row.type}`)} />
                </div>

                {/* Delivery status */}
                <div className="flex items-center">
                  <DeliveryStatus row={row} />
                </div>

                {/* Read status */}
                <div className="flex items-center">
                  {row.read ? (
                    <span className="flex items-center gap-1 text-body-xs text-status-success">
                      <CheckCircle2 className="size-3.5" />
                      {t("notificationUI.read")}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-body-xs text-muted-foreground">
                      <Circle className="size-3.5" />
                      {t("notificationUI.unread")}
                    </span>
                  )}
                </div>

                {/* Timestamp */}
                <div className="flex items-center">
                  <RelativeTimestamp createdAt={row.createdAt} className="text-body-xs text-muted-foreground" />
                </div>
              </li>
            ))}
          </ul>
        </AdminTable>
      </div>

      {/* Mobile stacked rows */}
      <ul className="divide-y divide-border/60 border-y border-border/60 md:hidden">
        {history.map((row) => (
          <li key={row.id} className="space-y-1.5 py-(--row-padding)">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-body-sm font-medium text-foreground break-words">{row.title}</p>
                {row.body ? (
                  <p className="text-body-xs text-muted-foreground line-clamp-2 mt-0.5">{row.body}</p>
                ) : null}
                <p className="text-body-xs text-muted-foreground truncate mt-0.5">
                  {row.userName || row.userId}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <RelativeTimestamp createdAt={row.createdAt} className="text-body-xs text-muted-foreground whitespace-nowrap" />
                <TypeBadge type={row.type} label={t(`notificationUI.types.${row.type}`)} />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <DeliveryStatus row={row} />
                {row.attempted > 0 && (
                  <span className="text-body-xs tabular-nums text-muted-foreground">
                    ({row.succeeded}/{row.attempted})
                  </span>
                )}
              </div>
              {row.read ? (
                <span className="flex items-center gap-1 text-body-xs text-status-success">
                  <CheckCircle2 className="size-3.5" />
                  {t("notificationUI.read")}
                </span>
              ) : (
                <span className="flex items-center gap-1 text-body-xs text-muted-foreground">
                  <Circle className="size-3.5" />
                  {t("notificationUI.unread")}
                </span>
              )}
            </div>
          </li>
        ))}
      </ul>

      {/* Pagination */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-body-xs text-muted-foreground">
          {t("notificationUI.itemsOnPage", { total, page, pages: totalPages })}
        </p>
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={page <= 1 || isPending}
            onClick={() => loadPage(page - 1)}
            className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-body-sm font-medium text-foreground"
          >
            <ChevronLeft className="size-3.5" aria-hidden />
            {t("notificationUI.previous")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            type="button"
            disabled={page >= totalPages || isPending}
            onClick={() => loadPage(page + 1)}
            className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-body-sm font-medium text-foreground"
          >
            {t("notificationUI.next")}
            <ChevronRight className="size-3.5" aria-hidden />
          </Button>
        </div>
      </div>
    </div>
  );
}
