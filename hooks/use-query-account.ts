"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/lib/auth-client";
import { useInitialSession } from "@/components/providers/initial-session-provider";
import { isQueryAccountCurrent, subscribeQueryAccount, syncQueryAccount } from "@/lib/query/client";

/** RSC props retain their actor until navigation. Hide them on an auth change. */
export function useQueryAccountCurrent(userId: string): boolean {
  const client = useQueryClient();
  const subscribe = useCallback((listener: () => void) => subscribeQueryAccount(client, listener), [client]);
  const snapshot = useCallback(() => isQueryAccountCurrent(client, userId), [client, userId]);
  return useSyncExternalStore(subscribe, snapshot, () => true);
}

export function useSyncQueryAccount(userId: string | undefined, isPending: boolean): void {
  const client = useQueryClient();
  useEffect(() => {
    if (!isPending) syncQueryAccount(client, userId ?? null);
  }, [client, userId, isPending]);
}

/** Use inside live features; public demos keep their separate local adapters. */
export function useQueryAccountId(): string | undefined {
  const initialSession = useInitialSession();
  const { data, isPending } = useSession();
  const resolvedPending = isPending && !initialSession;
  const userId = isPending && initialSession ? initialSession.user.id : data?.user.id;
  useSyncQueryAccount(userId, resolvedPending);
  return userId;
}
