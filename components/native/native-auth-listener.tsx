"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { authClient } from "@/lib/auth-client";
import { syncQueryAccount } from "@/lib/query/client";
import { isNativeApp } from "@/lib/native/runtime";

type RoutePersistenceModule = typeof import("@/lib/native/route-persistence");

export function NativeAuthListener() {
  const router = useRouter();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const userIdRef = useRef<string | null>(null);
  const sessionSyncInFlightRef = useRef(false);
  const routePersistenceRef = useRef<Promise<RoutePersistenceModule> | null>(null);

  const loadRoutePersistence = useCallback(() => {
    routePersistenceRef.current ??= import("@/lib/native/route-persistence");
    return routePersistenceRef.current;
  }, []);

  const persistCurrentRoute = useCallback(() => {
    if (typeof window === "undefined" || !isNativeApp()) return;
    const userId = userIdRef.current;
    if (!userId) return;
    const currentPath = `${window.location.pathname}${window.location.search}`;
    void loadRoutePersistence().then(({ persistNativeLastRoute }) => {
      persistNativeLastRoute(userId, currentPath);
    });
  }, [loadRoutePersistence]);

  const syncActiveUser = useCallback(async () => {
    if (sessionSyncInFlightRef.current) return;
    sessionSyncInFlightRef.current = true;
    try {
      const result = await authClient.getSession();
      if (result && !result.error) {
        const nextUserId = result.data?.user?.id ?? null;
        userIdRef.current = nextUserId;
        syncQueryAccount(queryClient, nextUserId);
        if (nextUserId) {
          persistCurrentRoute();
        } else {
          const { clearNativeLastRoute } = await loadRoutePersistence();
          clearNativeLastRoute();
        }
      }
    } finally {
      sessionSyncInFlightRef.current = false;
    }
  }, [loadRoutePersistence, persistCurrentRoute, queryClient]);

  useEffect(() => {
    if (!isNativeApp()) return;
    if (
      pathname === "/sign-in" ||
      pathname.startsWith("/sign-in/") ||
      pathname === "/sign-out" ||
      pathname.startsWith("/sign-out/")
    ) {
      userIdRef.current = null;
      void loadRoutePersistence().then(({ clearNativeLastRoute }) => clearNativeLastRoute());
      return;
    }
    if (userIdRef.current) {
      persistCurrentRoute();
      return;
    }
    void loadRoutePersistence().then(({ isRestorableNativeRoute }) => {
      if (isRestorableNativeRoute(pathname)) {
        void syncActiveUser().catch(() => {
          // Transient network errors must not clear existing native route state.
        });
      }
    });
  }, [loadRoutePersistence, pathname, persistCurrentRoute, syncActiveUser]);

  useEffect(() => {
    if (!isNativeApp()) return;
    let disposed = false;
    const cleanups: Array<() => void> = [];

    const register = (promise: Promise<() => void>) => {
      void promise.then((unsub) => {
        if (disposed) {
          unsub();
          return;
        }
        cleanups.push(unsub);
      });
    };

    void syncActiveUser().catch(() => {
      // Transient network errors must not clear existing native route state.
    });

    const onPageHide = () => persistCurrentRoute();
    const onPopState = () => persistCurrentRoute();
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("popstate", onPopState);
    cleanups.push(() => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("popstate", onPopState);
    });

    void Promise.all([
      import("@/lib/native/deep-links"),
      import("@/lib/native/camera-recovery"),
      import("@/lib/native/lifecycle-refresh"),
    ]).then(([deepLinks, cameraRecovery, lifecycleRefresh]) => {
      if (disposed) return;

      // 1. Direct deep links (App Links, Universal Links, custom schemes, cold-start launch URL, OAuth handoff).
      register(
        deepLinks.subscribeNativeDeepLinks({
          onAuthFinish: (finishPath) => {
            window.location.replace(finishPath);
          },
          onAppRoute: (appPath) => {
            if (appPath.includes("calendarSync=")) {
              window.location.replace(appPath);
              return;
            }
            router.push(appPath);
          },
        }),
      );

      // 2. Android OS process-kill camera result recovery.
      register(
        cameraRecovery.subscribeNativeCameraRestore((targetPath) => {
          router.push(targetPath);
        }),
      );

      // 3. Smart data refresh on network reconnect and app resume, plus route persistence on background.
      register(
        lifecycleRefresh.attachNativeLifecycleRefresh({
          queryClient,
          setOnline: (connected) => {
            onlineManager.setOnline(connected);
          },
          onBackground: persistCurrentRoute,
          refreshSession: syncActiveUser,
        }),
      );
    });

    return () => {
      disposed = true;
      for (const unsub of cleanups) {
        unsub();
      }
    };
  }, [persistCurrentRoute, queryClient, router, syncActiveUser]);

  return null;
}
