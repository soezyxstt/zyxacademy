import { afterEach, expect, mock, test } from "bun:test";
import { MutationObserver, QueryClient, QueryObserver } from "@tanstack/react-query";
import { ZYX_LIFECYCLE_REFRESH_EVENT } from "@/lib/native/lifecycle-refresh";
import { syncQueryAccount } from "@/lib/query/client";
import { ApiError, ApiResponseError } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";

mock.module("@/lib/i18n/client", () => ({
  useTranslations: () => (key: string) => key,
  useAppLocale: () => ({ locale: "id" as const }),
}));

const { DISCUSSION_COUNTS_CHANGED } = await import("@/components/discussions/discussion-count-badge");
const {
  ZYX_NOTIFICATIONS_CHANGED,
  markNotificationsReadMutationOptions,
  notificationHistoryQueryOptions,
  notificationUnreadQueryOptions,
  subscribeNotificationRefresh,
} = await import("@/components/notifications/notification-bell");

const originalFetch = globalThis.fetch;
const clients: QueryClient[] = [];

function createTestClient(accountId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  clients.push(client);
  syncQueryAccount(client, accountId);
  return client;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const client of clients.splice(0)) client.clear();
});

test("successful discussion reads refresh the mounted bell and stale responses cannot restore its badge", async () => {
  const client = createTestClient("same-user");
  const target = new EventTarget();
  const requests: Array<{
    url: string;
    signal: AbortSignal | null | undefined;
    resolve: (response: Response) => void;
  }> = [];

  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((resolve) => {
      requests.push({ url: String(input), signal: init?.signal, resolve });
    })) as unknown as typeof fetch;

  const observer = new QueryObserver(client, {
    ...notificationUnreadQueryOptions("same-user"),
    enabled: false,
  });
  const unread: number[] = [];
  const stopObserver = observer.subscribe((result) => {
    if (result.data) unread.push(result.data.unreadCount);
  });

  const enableUnread = () => {
    observer.setOptions({ ...notificationUnreadQueryOptions("same-user"), enabled: true });
  };
  const stopRefresh = subscribeNotificationRefresh(target, client, "same-user", enableUnread);

  const flush = async () => {
    for (let n = 0; n < 8; n++) await Promise.resolve();
  };
  const respond = async (index: number, count: number) => {
    requests[index].resolve(Response.json({ unreadCount: count }));
    await flush();
  };

  target.dispatchEvent(new Event(DISCUSSION_COUNTS_CHANGED));
  await flush();
  expect(requests).toHaveLength(1);
  expect(requests[0].url).toContain("/api/notifications/history?countOnly=true");
  expect(requests[0].signal).toBeInstanceOf(AbortSignal);
  await respond(0, 0);
  expect(unread.at(-1)).toBe(0);

  // Trigger an older fetch, then supersede it with a newer refresh event.
  target.dispatchEvent(new Event(ZYX_NOTIFICATIONS_CHANGED));
  await flush();
  expect(requests).toHaveLength(2);
  target.dispatchEvent(new Event(ZYX_NOTIFICATIONS_CHANGED));
  await flush();
  expect(requests).toHaveLength(3);
  expect(requests[1].signal?.aborted).toBe(true);

  await respond(2, 1);
  await respond(1, 8);
  expect(client.getQueryData<{ unreadCount: number }>(queryKeys.notifications.unread("same-user"))).toEqual({ unreadCount: 1 });
  expect(unread.at(-1)).toBe(1);

  // Self-echoed cache-updated event does not start a duplicate refetch.
  target.dispatchEvent(new CustomEvent(ZYX_NOTIFICATIONS_CHANGED, { detail: { queryCacheUpdated: true } }));
  await flush();
  expect(requests).toHaveLength(3);

  // Switching accounts cancels in-flight fetches and prevents stale responses from writing into the cache.
  target.dispatchEvent(new Event(DISCUSSION_COUNTS_CHANGED));
  await flush();
  expect(requests).toHaveLength(4);
  syncQueryAccount(client, "different-user");
  expect(requests[3].signal?.aborted).toBe(true);
  await respond(3, 99);
  expect(client.getQueryData(queryKeys.notifications.unread("same-user"))).toBeUndefined();
  expect(client.getQueryData(queryKeys.notifications.unread("different-user"))).toBeUndefined();

  // Returning to the account and receiving a lifecycle refresh fetches the latest unread count.
  syncQueryAccount(client, "same-user");
  target.dispatchEvent(new Event(ZYX_LIFECYCLE_REFRESH_EVENT));
  await flush();
  expect(requests).toHaveLength(5);
  expect(requests[4].url).toContain("/api/notifications/history?countOnly=true");
  await respond(4, 3);
  expect(client.getQueryData<{ unreadCount: number }>(queryKeys.notifications.unread("same-user"))).toEqual({ unreadCount: 3 });

  // Cleanup stops future refresh events from issuing requests.
  stopRefresh();
  stopObserver();
  target.dispatchEvent(new Event(DISCUSSION_COUNTS_CHANGED));
  target.dispatchEvent(new Event(ZYX_LIFECYCLE_REFRESH_EVENT));
  await flush();
  expect(requests).toHaveLength(5);
});

test("notification history query validates payloads and syncs the unread count cache", async () => {
  const client = createTestClient("student-a");
  const row = {
    id: "notif-1",
    title: "Balasan baru",
    body: "Tutor membalas pertanyaanmu",
    type: "discussion",
    read: false,
    metadata: { url: "/discussions/thread-1" },
    createdAt: "2026-12-11T10:00:00.000Z",
  };

  let receivedUrl = "";
  let receivedSignal: AbortSignal | null | undefined;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    receivedUrl = String(input);
    receivedSignal = init?.signal;
    return Response.json({ notifications: [row], unreadCount: 2, page: 1, limit: 20 });
  }) as unknown as typeof fetch;

  const history = await client.fetchQuery(notificationHistoryQueryOptions("student-a", client));
  expect(receivedUrl).toBe("/api/notifications/history?limit=20");
  expect(receivedSignal).toBeInstanceOf(AbortSignal);
  expect(history.notifications).toEqual([row]);
  expect(client.getQueryData<{ unreadCount: number }>(queryKeys.notifications.unread("student-a"))).toEqual({ unreadCount: 2 });

  globalThis.fetch = (async () => Response.json({ unreadCount: "bad" })) as unknown as typeof fetch;
  await expect(client.fetchQuery(notificationUnreadQueryOptions("student-b"))).rejects.toBeInstanceOf(ApiResponseError);
  expect(client.getQueryData(queryKeys.notifications.unread("student-b"))).toBeUndefined();
});

test("mark-read mutation updates unread and history caches, validates responses, and invalidates inbox queries", async () => {
  const client = createTestClient("student-a");
  const unreadKey = queryKeys.notifications.unread("student-a");
  const historyKey = queryKeys.notifications.history("student-a");
  const rows = [
    {
      id: "notif-1",
      title: "Satu",
      body: "Isi 1",
      type: "discussion",
      read: false,
      metadata: { url: "/discussions/1" },
      createdAt: "2026-12-11T10:00:00.000Z",
    },
    {
      id: "notif-2",
      title: "Dua",
      body: "Isi 2",
      type: "discussion",
      read: false,
      metadata: { url: "/discussions/2" },
      createdAt: "2026-12-11T10:01:00.000Z",
    },
  ];
  client.setQueryData(unreadKey, { unreadCount: 2 });
  client.setQueryData(historyKey, { notifications: rows, unreadCount: 2, page: 1, limit: 20 });

  const calls: Array<{ url: string; method?: string; body?: string }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method, body: typeof init?.body === "string" ? init.body : undefined });
    return Response.json({ success: true });
  }) as unknown as typeof fetch;

  const options = markNotificationsReadMutationOptions(client, "student-a");
  await new MutationObserver(client, options).mutate({ ids: ["notif-1"] });
  expect(calls[0]).toEqual({ url: "/api/notifications/read", method: "PATCH", body: JSON.stringify({ ids: ["notif-1"] }) });
  expect(client.getQueryData<{ unreadCount: number }>(unreadKey)).toEqual({ unreadCount: 1 });
  expect(client.getQueryData<{ notifications: typeof rows; unreadCount: number }>(historyKey)?.notifications[0]?.read).toBe(true);
  expect(client.getQueryData<{ notifications: typeof rows; unreadCount: number }>(historyKey)?.unreadCount).toBe(1);
  expect(client.getQueryState(unreadKey)?.isInvalidated).toBe(true);
  expect(client.getQueryState(historyKey)?.isInvalidated).toBe(true);

  // Unacknowledged mark-all does not zero out cached unread count.
  globalThis.fetch = (async () => Response.json({ success: false })) as unknown as typeof fetch;
  await expect(new MutationObserver(client, options).mutate({ all: true })).rejects.toBeInstanceOf(ApiResponseError);
  expect(client.getQueryData<{ unreadCount: number }>(unreadKey)).toEqual({ unreadCount: 1 });

  // HTTP 503 throws ApiError and marks inbox queries invalidated for server reconciliation.
  globalThis.fetch = (async () => Response.json({ error: "unavailable" }, { status: 503 })) as unknown as typeof fetch;
  await expect(new MutationObserver(client, options).mutate({ all: true })).rejects.toBeInstanceOf(ApiError);
  expect(client.getQueryState(unreadKey)?.isInvalidated).toBe(true);

  // Acknowledged mark-all clears unread count and marks all cached rows read.
  globalThis.fetch = (async () => Response.json({ success: true })) as unknown as typeof fetch;
  await new MutationObserver(client, options).mutate({ all: true });
  expect(client.getQueryData<{ unreadCount: number }>(unreadKey)).toEqual({ unreadCount: 0 });
  expect(
    client.getQueryData<{ notifications: typeof rows; unreadCount: number }>(historyKey)?.notifications.every((r) => r.read),
  ).toBe(true);
});
