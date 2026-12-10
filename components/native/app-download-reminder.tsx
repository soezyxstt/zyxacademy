"use client";

import dynamic from "next/dynamic";
import { useOnboardingTour } from "@/components/onboarding/tour-context";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { StudentAccountBoundary, type StudentAccountState } from "@/components/student-account-boundary";
import { isNativeApp } from "@/lib/native/runtime";
import type { AppUpdateChannel } from "@/lib/native/updates";

const REMINDER_INTERVAL = 30 * 24 * 60 * 60 * 1000;

const AppDownloadReminderDialog = dynamic(
  () =>
    import("./app-download-reminder-dialog").then(
      (mod) => mod.AppDownloadReminderDialog,
    ),
  {
    ssr: false,
    loading: () => null,
  },
);

export function AppDownloadReminder({ channel }: { channel: AppUpdateChannel }) {
  const pathname = usePathname();
  if (pathname !== "/dashboard" && pathname !== "/tutor") return null;
  return <StudentAccountBoundary>{({ data }) => data &&
    <DashboardReminder key={data.user.id} user={data.user} channel={channel} />
  }</StudentAccountBoundary>;
}

function DashboardReminder({ user, channel }: { user: NonNullable<StudentAccountState["data"]>["user"]; channel: AppUpdateChannel }) {
  const tour = useOnboardingTour();
  const roles = [user.role, ...(user.roles ?? [])];
  const eligible = !roles.includes("admin") && roles.some(role => ["murid", "student", "tutor", "teacher"].includes(role ?? ""));
  const userId = eligible ? user.id : undefined;
  const [openFor, setOpenFor] = useState<string | null>(null);

  useEffect(() => {
    if (!userId || isNativeApp() || tour.blocking) return;
    const ua = navigator.userAgent;
    const platform = /Android/i.test(ua) ? "android" : /Windows/i.test(ua) ? "windows" : /Linux/i.test(ua) ? "linux" : null;
    if (!platform) return;
    const key = `zyx:download-reminder:${userId}`;
    let cancelled = false;
    let timer: number | undefined;
    let idleId: number | undefined;
    let fallbackIdleTimer: number | undefined;
    const canShow = () => !cancelled && document.visibilityState === "visible" &&
      !document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]') &&
      Date.now() - Number(localStorage.getItem(key) ?? 0) >= REMINDER_INTERVAL;
    const armReminder = () => {
      if (cancelled) return;
      timer = window.setTimeout(async () => {
        try {
          if (!canShow()) return;
          const { checkLatestAppRelease, selectDownloadUrlForPlatform } = await import("@/lib/native/updates");
          if (cancelled || !canShow()) return;
          const result = await checkLatestAppRelease(channel);
          if (result.status !== "ok" || !selectDownloadUrlForPlatform(result.release, platform) || !canShow()) return;
          localStorage.setItem(key, String(Date.now()));
          setOpenFor(userId);
        } catch {
          // Skip the prompt when this browser cannot remember the cooldown.
        }
      }, 30_000);
    };
    if (typeof window.requestIdleCallback === "function") {
      idleId = window.requestIdleCallback(armReminder, { timeout: 2000 });
    } else {
      fallbackIdleTimer = window.setTimeout(armReminder, 1000);
    }
    return () => {
      cancelled = true;
      if (idleId !== undefined && typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idleId);
      }
      if (fallbackIdleTimer !== undefined) window.clearTimeout(fallbackIdleTimer);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [channel, userId, tour.blocking]);

  if (!userId || openFor !== userId || tour.blocking) return null;
  return <AppDownloadReminderDialog onClose={() => setOpenFor(null)} />;
}
