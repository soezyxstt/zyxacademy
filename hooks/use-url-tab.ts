"use client";

import { useState, useEffect, useCallback } from "react";

/**
 * Tiny module level registry so every mounted instance that shares a
 * paramKey hears about replaceState writes made by a sibling instance.
 * Listeners re-read the URL with their own default, so instances sharing
 * a key but not a default still resolve the value the URL now encodes.
 */
const urlTabListeners = new Map<string, Set<() => void>>();

function subscribeUrlTab(paramKey: string, listener: () => void) {
  let listeners = urlTabListeners.get(paramKey);
  if (!listeners) {
    listeners = new Set();
    urlTabListeners.set(paramKey, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) urlTabListeners.delete(paramKey);
  };
}

function notifyUrlTabListeners(paramKey: string) {
  const listeners = urlTabListeners.get(paramKey);
  if (!listeners) return;
  for (const listener of [...listeners]) listener();
}

/**
 * Hook for tab or filter state synchronized with URL search params.
 *
 * Uses the browser History API directly so tab changes stay instant and do not
 * trigger a Server Component roundtrip. Reading the initial URL after mount also
 * avoids requiring a Next.js Suspense boundary during prerendering.
 *
 * `defaultTab` is the canonical value omitted from the URL. `initialTab` can be
 * supplied separately when the server already resolved an incoming query value.
 */
export function useUrlTab(
  paramKey: string = "tab",
  defaultTab: string = "default",
  initialTab: string = defaultTab
): [string, (newTab: string) => void] {
  const [tab, setTabState] = useState<string>(initialTab);

  const readCurrentTab = useCallback(() => {
    if (typeof window === "undefined") return defaultTab;
    return new URLSearchParams(window.location.search).get(paramKey) || defaultTab;
  }, [paramKey, defaultTab]);

  const setTab = useCallback(
    (newTab: string) => {
      setTabState(newTab);

      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        if (newTab === defaultTab) {
          url.searchParams.delete(paramKey);
        } else {
          url.searchParams.set(paramKey, newTab);
        }
        window.history.replaceState(null, "", url.toString());
        notifyUrlTabListeners(paramKey);
      }
    },
    [paramKey, defaultTab]
  );

  useEffect(() => {
    setTabState(readCurrentTab());

    const handlePopState = () => {
      setTabState(readCurrentTab());
    };

    const unsubscribe = subscribeUrlTab(paramKey, handlePopState);

    window.addEventListener("popstate", handlePopState);
    return () => {
      unsubscribe();
      window.removeEventListener("popstate", handlePopState);
    };
  }, [paramKey, readCurrentTab]);

  return [tab, setTab];
}
