"use client";

/**
 * components/notifications/notification-bell.tsx
 *
 * User-facing notification inbox. Renders a bell button with an unread badge
 * and a popover listing the current user's notifications from
 * GET /api/notifications/history.
 *
 * - Clicking a notification marks it read and navigates to its deep link.
 * - "Tandai semua dibaca" clears the unread badge.
 * - The notification runtime publishes inbox refresh events.
 */

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { mutationOptions, queryOptions, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { DISCUSSION_COUNTS_CHANGED } from "@/components/discussions/discussion-count-badge";
import { ZYX_LIFECYCLE_REFRESH_EVENT } from "@/lib/native/lifecycle-refresh";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { StudentAccountBoundary, type StudentAccountState } from "@/components/student-account-boundary";
import { useStudentExperience } from "@/components/student-experience-provider";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { NotificationRuntimeForAccount, ZYX_NOTIFICATIONS_CHANGED } from "./notification-runtime";
import { useTranslations, useAppLocale } from "@/lib/i18n/client";
import { getDefaultHomeLinkForRole } from "@/lib/notifications/catalog";
import { isQueryAccountCurrent } from "@/lib/query/client";
import { ApiResponseError, requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";

import type { NotificationInboxRow } from "./notification-inbox-panel";

const NOTIFICATION_INBOX_PANEL_SURFACE =
  "rounded-md border border-border bg-popover text-popover-foreground shadow-md";

const NotificationInboxPanel = dynamic(
  () =>
    import("./notification-inbox-panel").then(
      (mod) => mod.NotificationInboxPanel,
    ),
  {
    ssr: false,
    loading: () => null,
  },
);

export { ZYX_NOTIFICATIONS_CHANGED } from "./notification-runtime";

const UNREAD_COUNT_STALE_MS = 30_000;

const NOTIFICATION_REFRESH_EVENTS = [
  DISCUSSION_COUNTS_CHANGED,
  ZYX_LIFECYCLE_REFRESH_EVENT,
  ZYX_NOTIFICATIONS_CHANGED,
] as const;

export const notificationInboxRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  body: z.string(),
  type: z.string(),
  read: z.boolean(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
}) satisfies z.ZodType<NotificationInboxRow>;

export const notificationUnreadResponseSchema = z.object({
  unreadCount: z.number().int().nonnegative(),
});
export type NotificationUnreadResponse = z.infer<typeof notificationUnreadResponseSchema>;

export const notificationHistoryResponseSchema = z.object({
  notifications: z.array(notificationInboxRowSchema),
  unreadCount: z.number().int().nonnegative(),
  page: z.number().int().positive().optional(),
  limit: z.number().int().nonnegative().optional(),
});
export type NotificationHistoryResponse = z.infer<typeof notificationHistoryResponseSchema>;

const markReadResponseSchema = z.object({
  success: z.boolean(),
});

type MarkReadSelection = { ids: string[] } | { all: true };

export function notificationUnreadQueryOptions(accountId: string | undefined) {
  return queryOptions({
    queryKey: queryKeys.notifications.unread(accountId),
    queryFn: ({ signal }) =>
      requestJson("/api/notifications/history?countOnly=true", notificationUnreadResponseSchema, {
        credentials: "include",
        signal,
      }),
    staleTime: UNREAD_COUNT_STALE_MS,
  });
}

export function notificationHistoryQueryOptions(
  accountId: string | undefined,
  queryClient?: QueryClient,
) {
  return queryOptions({
    queryKey: queryKeys.notifications.history(accountId),
    queryFn: async ({ signal }) => {
      const data = await requestJson("/api/notifications/history?limit=20", notificationHistoryResponseSchema, {
        credentials: "include",
        signal,
      });
      if (queryClient && accountId && !signal.aborted && isQueryAccountCurrent(queryClient, accountId)) {
        queryClient.setQueryData<NotificationUnreadResponse>(
          queryKeys.notifications.unread(accountId),
          { unreadCount: data.unreadCount },
        );
      }
      return data;
    },
    staleTime: 0,
  });
}

export function invalidateNotificationInboxQueries(queryClient: QueryClient, accountId: string): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.unread(accountId) });
  void queryClient.invalidateQueries({ queryKey: queryKeys.notifications.history(accountId) });
}

export function subscribeNotificationRefresh(
  target: EventTarget,
  queryClient: QueryClient,
  accountId: string,
  onRefresh?: () => void,
): () => void {
  const refresh = (event: Event) => {
    if (
      event instanceof CustomEvent &&
      typeof event.detail === "object" &&
      event.detail !== null &&
      "queryCacheUpdated" in event.detail &&
      (event.detail as { queryCacheUpdated?: unknown }).queryCacheUpdated === true
    ) {
      return;
    }
    if (!isQueryAccountCurrent(queryClient, accountId)) return;
    onRefresh?.();
    invalidateNotificationInboxQueries(queryClient, accountId);
  };
  for (const eventName of NOTIFICATION_REFRESH_EVENTS) {
    target.addEventListener(eventName, refresh);
  }
  return () => {
    for (const eventName of NOTIFICATION_REFRESH_EVENTS) {
      target.removeEventListener(eventName, refresh);
    }
  };
}

function applyMarkReadToCache(
  queryClient: QueryClient,
  accountId: string,
  selection: MarkReadSelection,
): void {
  const historyKey = queryKeys.notifications.history(accountId);
  const unreadKey = queryKeys.notifications.unread(accountId);

  if ("all" in selection) {
    queryClient.setQueryData<NotificationHistoryResponse>(historyKey, (prev) =>
      prev
        ? {
            ...prev,
            unreadCount: 0,
            notifications: prev.notifications.map((row) => ({ ...row, read: true })),
          }
        : prev,
    );
    queryClient.setQueryData<NotificationUnreadResponse>(unreadKey, { unreadCount: 0 });
    return;
  }

  const idSet = new Set(selection.ids);
  const previousHistory = queryClient.getQueryData<NotificationHistoryResponse>(historyKey);
  const newlyReadCount = previousHistory
    ? previousHistory.notifications.filter((row) => !row.read && idSet.has(row.id)).length
    : selection.ids.length;

  if (previousHistory && newlyReadCount > 0) {
    queryClient.setQueryData<NotificationHistoryResponse>(historyKey, {
      ...previousHistory,
      unreadCount: Math.max(0, previousHistory.unreadCount - newlyReadCount),
      notifications: previousHistory.notifications.map((row) =>
        idSet.has(row.id) ? { ...row, read: true } : row,
      ),
    });
  }

  if (newlyReadCount > 0) {
    queryClient.setQueryData<NotificationUnreadResponse>(unreadKey, (prev) => {
      const current = prev?.unreadCount ?? previousHistory?.unreadCount ?? 0;
      return { unreadCount: Math.max(0, current - newlyReadCount) };
    });
  }
}

export function markNotificationsReadMutationOptions(
  queryClient: QueryClient,
  accountId: string | undefined,
) {
  return mutationOptions({
    mutationKey: queryKeys.notifications.mutation("mark-read", accountId),
    mutationFn: async (selection: MarkReadSelection) => {
      const result = await requestJson("/api/notifications/read", markReadResponseSchema, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(selection),
      });
      if (!result.success) {
        throw new ApiResponseError("Notification read acknowledgment failed");
      }
      return result;
    },
    retry: false,
    networkMode: "always",
    onMutate: async (selection) => {
      if ("all" in selection || !accountId || !isQueryAccountCurrent(queryClient, accountId)) return;
      await Promise.all([
        queryClient.cancelQueries({ queryKey: queryKeys.notifications.unread(accountId) }),
        queryClient.cancelQueries({ queryKey: queryKeys.notifications.history(accountId) }),
      ]);
      if (!isQueryAccountCurrent(queryClient, accountId)) return;
      applyMarkReadToCache(queryClient, accountId, selection);
    },
    onSuccess: (_data, selection) => {
      if (!accountId || !isQueryAccountCurrent(queryClient, accountId)) return;
      if ("all" in selection) {
        applyMarkReadToCache(queryClient, accountId, selection);
      }
      invalidateNotificationInboxQueries(queryClient, accountId);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(ZYX_NOTIFICATIONS_CHANGED, { detail: { queryCacheUpdated: true } }));
      }
    },
    onError: () => {
      if (!accountId || !isQueryAccountCurrent(queryClient, accountId)) return;
      invalidateNotificationInboxQueries(queryClient, accountId);
    },
  });
}

function resolveLink(row: NotificationInboxRow, fallbackUrl: string): string {
  const url = row.metadata?.url;
  return typeof url === "string" && url ? url : fallbackUrl;
}

interface NotificationBellProps {
  /** "navbar" styles for the marketing header, "sidebar" for the app shell header. */
  variant?: "navbar" | "sidebar";
}

export function NotificationBell(props: NotificationBellProps) {
  const experience = useStudentExperience();
  return <StudentAccountBoundary>{state => <>
    {props.variant === "navbar" && experience.mode !== "demo" && <NotificationRuntimeForAccount account={state} />}
    <NotificationBellContent key={state.data?.user?.id ?? "anonymous"} {...props} account={state} />
  </>}</StudentAccountBoundary>;
}

function NotificationBellContent({ variant = "sidebar", account }: NotificationBellProps & { account: StudentAccountState }) {
  const t = useTranslations("notifications");
  const { locale } = useAppLocale();
  const { data: session, isPending } = account;
  const experience = useStudentExperience();
  const demo = experience.mode === "demo";
  const router = useRouter();
  const queryClient = useQueryClient();

  const [open, setOpen] = useState(false);
  const accountId = demo ? undefined : session?.user?.id;
  const userRole = (session?.user as { role?: string } | undefined)?.role;
  const fallbackUrl = getDefaultHomeLinkForRole(userRole);
  const canFetch = !demo && !isPending && Boolean(accountId);

  const [unreadReady, setUnreadReady] = useState(
    () => Boolean(accountId && queryClient.getQueryData(queryKeys.notifications.unread(accountId)) !== undefined),
  );

  // Fetch only unread count on mount, deferred until browser idle so it does not compete with LCP or hydration.
  useEffect(() => {
    if (!canFetch || unreadReady) return;
    let idleId: number | undefined;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const enableUnread = () => setUnreadReady(true);

    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(enableUnread, { timeout: 1500 });
    } else {
      timeoutId = setTimeout(enableUnread, 800);
    }
    return () => {
      if (idleId !== undefined && typeof window !== "undefined" && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    };
  }, [canFetch, unreadReady]);

  useEffect(() => {
    if (!canFetch || !accountId) return;
    return subscribeNotificationRefresh(window, queryClient, accountId, () => {
      setUnreadReady(true);
    });
  }, [canFetch, accountId, queryClient]);

  const unreadQuery = useQuery({
    ...notificationUnreadQueryOptions(accountId),
    enabled: canFetch && unreadReady && !open,
  });

  const historyQuery = useQuery({
    ...notificationHistoryQueryOptions(accountId, queryClient),
    enabled: canFetch && open,
  });

  const markReadMutation = useMutation(markNotificationsReadMutationOptions(queryClient, accountId));

  if (isPending || !session?.user) return null;

  const rows: readonly NotificationInboxRow[] = demo ? [] : (historyQuery.data?.notifications ?? []);
  const unread = demo
    ? 0
    : open
      ? (historyQuery.data?.unreadCount ?? unreadQuery.data?.unreadCount ?? 0)
      : (unreadQuery.data?.unreadCount ?? historyQuery.data?.unreadCount ?? 0);
  const loading = !demo && open && historyQuery.isPending;
  const badge = unread > 0 ? (unread > 99 ? "99+" : String(unread)) : null;

  const handleOpen = (next: boolean) => {
    setOpen(next);
    if (next && canFetch) {
      setUnreadReady(true);
    }
  };

  const handleClickRow = (row: NotificationInboxRow) => {
    if (!row.read && !demo && accountId) {
      markReadMutation.mutate({ ids: [row.id] });
    }
    const url = resolveLink(row, fallbackUrl);
    if (url && url.startsWith("/")) {
      router.push(experience.href?.(url) ?? url);
    }
    setOpen(false);
  };

  const handleMarkAllRead = () => {
    if (!unread || demo || !accountId || markReadMutation.isPending) return;
    markReadMutation.mutate({ all: true });
  };

  const triggerClass =
    variant === "navbar"
      ? "relative inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
      : "relative inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground cursor-pointer";

  return (
    <Popover open={open} onOpenChange={handleOpen}>
      <PopoverTrigger asChild>
        <button type="button" className={triggerClass} aria-label={t("bell")} title={t("bell")}>
          <Bell className="size-4 shrink-0" aria-hidden />
          {badge ? (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-status-error px-1 text-[10px] font-bold leading-none text-white">
              {badge}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>
      <PopoverContent aria-label={t("title")} align="end" sideOffset={8}
        className={`${NOTIFICATION_INBOX_PANEL_SURFACE} w-[min(22rem,calc(100vw-2rem))] overflow-hidden p-0`}>
        {open ? (
          <NotificationInboxPanel
            locale={locale}
            copy={{
              title: t("title"),
              markAllRead: t("markAllRead"),
              close: t("close"),
              unread: t("unread"),
              loading: t("loading"),
              empty: t("empty"),
              relative: (unit, count) => t(`relative.${unit}`, { count }),
            }}
            unread={unread}
            rows={rows}
            loading={loading}
            onMarkAllRead={handleMarkAllRead}
            onSelect={row => void handleClickRow(row)}
            onClose={() => setOpen(false)}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
