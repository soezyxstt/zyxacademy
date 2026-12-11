"use client";

/** Register granted device tokens and offer a non-blocking, account-scoped permission reminder. */
import dynamic from "next/dynamic";
import { useOnboardingTour } from "@/components/onboarding/tour-context";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { shouldOfferNotificationPermission, rememberNotificationPermissionChoice } from "@/lib/notifications/permission-reminder";
import { useSession } from "@/lib/auth-client";
import { useAppLocale } from "@/lib/i18n/client";
import { isAccountTransitionPending } from "@/lib/auth/account-transition-state";
import { acquirePullToRefreshLock } from "@/lib/pull-to-refresh-lock";

const CONSENT_KEY = "fcm_consent";

const NotificationPermissionDialog = dynamic(
  () =>
    import("./notification-permission-dialog").then(
      (mod) => mod.NotificationPermissionDialog,
    ),
  {
    ssr: false,
    loading: () => null,
  },
);

function scheduleIdleTask(task: () => void): () => void {
  if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
    const idleId = window.requestIdleCallback(task, { timeout: 2000 });
    return () => {
      if (typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
    };
  }
  const timeoutId = setTimeout(task, 1000);
  return () => clearTimeout(timeoutId);
}

export function PushPermissionInit() {
  const tour = useOnboardingTour();
  const pathname = usePathname();
  const router = useRouter();
  const { locale } = useAppLocale();
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);
  const { data: session, isPending } = useSession();
  const [prompt, setPrompt] = useState<{ userId: string; blocked: boolean } | null>(null);

  const userId = session?.user?.id ?? null;
  const userRole = (session?.user as { role?: string } | undefined)?.role;
  const isAdminSurface = pathname.startsWith("/admin") || userRole === "admin";
  const activeIdentityRef = useRef({ userId: null as string | null });
  const eligibleUserId = !isPending ? userId : null;
  if (activeIdentityRef.current.userId !== eligibleUserId) {
    activeIdentityRef.current = { userId: eligibleUserId };
  }
  const inFlightUserRef = useRef<{ userId: string | null } | null>(null);

  const syncGrantedTokenForUser = useCallback(
    async (activeUserId: string, requestPermission: boolean) => {
      const identity = activeIdentityRef.current;
      const isCurrent = () => !isAccountTransitionPending()
        && activeIdentityRef.current === identity && identity.userId === activeUserId;
      if (!activeUserId || !isCurrent()) return;
      if (!requestPermission && inFlightUserRef.current === identity) return;

      inFlightUserRef.current = identity;
      const releaseSyncLock = acquirePullToRefreshLock("notification-sync");
      try {
        const {
          getUnifiedNotificationPermission,
          registerUnifiedPushToken,
          requestUnifiedNotificationPermission,
        } = await import("@/lib/native/notifications");
        if (!isCurrent()) return;
        let permission = await getUnifiedNotificationPermission();
        if (!isCurrent()) return;

        if (requestPermission) {
          permission = await requestUnifiedNotificationPermission();
          if (!isCurrent()) return;
          if (permission === "denied") {
            localStorage.setItem(CONSENT_KEY, "denied");
            return;
          }
          if (permission === "granted") {
            localStorage.setItem(CONSENT_KEY, "granted");
          }
        }

        if (permission !== "granted") return;

        await registerUnifiedPushToken(activeUserId, isCurrent);

        if (!isCurrent() || isAdminSurface) return;
        const {
          isLocalReminderSchedulingSupported,
          loadStudyReminderConfig,
          refreshUpcomingTutorSessionReminders,
          syncStudyReminderNotifications,
        } = await import("@/lib/native/local-reminders");
        if (isLocalReminderSchedulingSupported() && isCurrent()) {
          const config = loadStudyReminderConfig(activeUserId);
          const currentLocale = localeRef.current;
          await syncStudyReminderNotifications(activeUserId, config, { locale: currentLocale }).catch(() => {});
          if (isCurrent()) {
            await refreshUpcomingTutorSessionReminders(activeUserId, { locale: currentLocale }).catch(() => {});
          }
        }
      } catch (err) {
        // Non-fatal; push notifications are enhancement, not core functionality
        console.warn("[FCM] Init error:", err);
      } finally {
        releaseSyncLock();
        if (inFlightUserRef.current === identity) {
          inFlightUserRef.current = null;
        }
      }
    },
    [isAdminSurface]
  );

  // 1. Granted token registration effect: runs for all authenticated roles (student, tutor, admin).
  useEffect(() => {
    if (isPending) return;

    if (!userId) {
      inFlightUserRef.current = null;
      void import("@/lib/firebase/messaging")
        .then(({ clearRegisteredPushTokenIdentity }) => {
          clearRegisteredPushTokenIdentity();
        })
        .catch(() => {});
      void import("@/lib/native/local-reminders")
        .then(({ clearAllLocalRemindersOnLogout }) => clearAllLocalRemindersOnLogout())
        .catch(() => {});
      return;
    }

    let cancelled = false;
    let listenersAttached = false;
    let lastRefresh = 0;
    const refreshRegistration = () => {
      if (cancelled || document.visibilityState !== "visible" || Date.now() - lastRefresh < 60_000) return;
      lastRefresh = Date.now();
      void syncGrantedTokenForUser(userId, false);
    };
    const quietChanged = () => { if (!cancelled) void syncGrantedTokenForUser(userId, false); };

    const cancelIdle = scheduleIdleTask(() => {
      if (cancelled) return;
      void import("@/lib/native/notifications")
        .then(async ({ isNotificationBridgeSupported, getUnifiedNotificationPermission }) => {
          if (cancelled || !isNotificationBridgeSupported()) return;
          if (!listenersAttached) {
            listenersAttached = true;
            window.addEventListener("focus", refreshRegistration);
            window.addEventListener("online", refreshRegistration);
            document.addEventListener("visibilitychange", refreshRegistration);
            window.addEventListener("zyx:quiet-hours-changed", quietChanged);
          }
          const permission = await getUnifiedNotificationPermission();
          if (cancelled) return;
          if (permission === "granted") {
            localStorage.setItem(CONSENT_KEY, "granted");
            void syncGrantedTokenForUser(userId, false);
          }
        })
        .catch(() => {});
    });

    return () => {
      cancelled = true;
      cancelIdle();
      if (listenersAttached) {
        window.removeEventListener("focus", refreshRegistration);
        window.removeEventListener("online", refreshRegistration);
        document.removeEventListener("visibilitychange", refreshRegistration);
        window.removeEventListener("zyx:quiet-hours-changed", quietChanged);
      }
    };
  }, [isPending, userId, syncGrantedTokenForUser]);

  // Check on navigation and when returning to the app. Denied browsers need settings guidance, not another OS prompt.
  useEffect(() => {
    if (isPending || !userId || tour.blocking) {
      setPrompt(null);
      return;
    }
    if (isAdminSurface) {
      setPrompt(null);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let interval: number | undefined;
    let listenersAttached = false;
    let generation = 0;
    const check = async () => {
      const attempt = ++generation;
      if (timer) clearTimeout(timer);
      try {
        const { isNotificationBridgeSupported, getUnifiedNotificationPermission } = await import(
          "@/lib/native/notifications"
        );
        if (cancelled || attempt !== generation || !isNotificationBridgeSupported()) {
          if (!cancelled) setPrompt(null);
          return;
        }
        const permission = await getUnifiedNotificationPermission();
        if (cancelled || attempt !== generation || isAccountTransitionPending()) return;
        if (permission === "granted") {
          setPrompt(current => current?.userId === userId ? null : current);
          return;
        }
        if (permission !== "default" && permission !== "denied") return;
        if (!shouldOfferNotificationPermission(localStorage, userId, Date.now())) return;
        const isExplicitPage = pathname.includes("/settings") || pathname.includes("/notifications");
        timer = setTimeout(() => {
          if (cancelled || attempt !== generation || isAccountTransitionPending()) return;
          if (!shouldOfferNotificationPermission(localStorage, userId, Date.now())) return;
          rememberNotificationPermissionChoice(localStorage, userId, "later", Date.now());
          setPrompt({ userId, blocked: permission === "denied" });
        }, isExplicitPage ? 2000 : 15000);
      } catch { /* Unavailable permission/storage must not block the application. */ }
    };
    const onFocus = () => { if (document.visibilityState === "visible") void check(); };
    const cancelIdle = scheduleIdleTask(() => {
      if (cancelled) return;
      void check();
      if (!listenersAttached) {
        listenersAttached = true;
        window.addEventListener("focus", onFocus);
        document.addEventListener("visibilitychange", onFocus);
        interval = window.setInterval(onFocus, 60 * 60 * 1000);
      }
    });
    return () => {
      cancelled = true;
      cancelIdle();
      if (timer) clearTimeout(timer);
      if (interval !== undefined) window.clearInterval(interval);
      if (listenersAttached) {
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onFocus);
      }
    };
  }, [isPending, userId, isAdminSurface, pathname, tour.blocking]);

  const dismiss = (choice: "later" | "never") => {
    if (prompt?.userId === userId && userId) rememberNotificationPermissionChoice(localStorage, userId, choice, Date.now());
    setPrompt(null);
  };

  if (tour.blocking || !prompt || prompt.userId !== userId || isPending || !userId || isAdminSurface) return null;
  return (
    <NotificationPermissionDialog
      blocked={prompt.blocked}
      onLater={() => dismiss("later")}
      onNever={() => dismiss("never")}
      onEnable={() => {
        const blocked = prompt.blocked;
        dismiss("later");
        if (blocked) {
          router.push("/settings?tab=notifications");
          return;
        }
        void syncGrantedTokenForUser(userId, true);
      }}
    />
  );
}
