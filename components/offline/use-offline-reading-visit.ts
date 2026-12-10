"use client";

import { useEffect, useRef } from "react";
import { subscribeAccountTransition } from "@/lib/auth/account-transition-state";
import { useAppLocale } from "@/lib/i18n/client";
import { captureOfflineScope, isOfflineAccountKnown, isOfflineScopeCurrent, subscribeOfflineScope } from "@/lib/offline/cache-scope";
import { cacheReadingOnOpen } from "@/lib/offline/sync-client";

/** A mounted reader identity represents one visit, including refreshes of its document props. */
export function useOfflineReadingVisit(userId: string | undefined, courseId: string, materialId: string, kind: "article" | "diktat") {
  const { locale } = useAppLocale();
  const lastVisit = useRef<string | null>(null);
  useEffect(() => {
    if (!userId) {
      lastVisit.current = null;
      return;
    }
    let cancelled = false;
    let idleId: number | undefined;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const clearScheduled = () => {
      if (idleId !== undefined && typeof window !== "undefined" && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
        idleId = undefined;
      }
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
        timeoutId = undefined;
      }
    };
    const visit = () => {
      if (cancelled || !isOfflineAccountKnown()) return;
      const token = captureOfflineScope(userId);
      if (!token || token.scope.locale !== locale || !isOfflineScopeCurrent(token)) return;
      const identity = JSON.stringify([token.scope.scopeKey, courseId, materialId, kind]);
      if (lastVisit.current === identity) return;
      const visitId = crypto.randomUUID?.();
      if (!visitId) return;
      lastVisit.current = identity;
      void cacheReadingOnOpen(token, { kind, id: materialId, courseId }, visitId);
    };
    // Defer automatic background caching until browser idle so it never blocks Material Detail LCP.
    const scheduleVisit = () => {
      if (cancelled || idleId !== undefined || timeoutId !== undefined) return;
      if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
        idleId = window.requestIdleCallback(() => {
          idleId = undefined;
          visit();
        }, { timeout: 600 });
      } else {
        timeoutId = setTimeout(() => {
          timeoutId = undefined;
          visit();
        }, 250);
      }
    };
    const unsubscribeScope = subscribeOfflineScope(scheduleVisit);
    const unsubscribeTransition = subscribeAccountTransition(scheduleVisit);
    scheduleVisit();
    return () => { cancelled = true; clearScheduled(); unsubscribeScope(); unsubscribeTransition(); };
  }, [userId, locale, courseId, materialId, kind]);
}
