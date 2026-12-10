"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "@/lib/auth-client";
import { useStudentExperience } from "@/components/student-experience-provider";
import { useAppLocale, useTranslations } from "@/lib/i18n/client";
import type { Celebration } from "@/lib/gamification/celebration-contracts";
import { readShown, rememberShown, wasShown, type ShownCelebration } from "@/lib/gamification/celebration-client-policy";
import { ZYX_ACTIVITY_UPDATED_EVENT } from "@/lib/activity-signal";

const KEY = "zyx-celebrations-shown-v1";
const ENDPOINT = "/api/student/gamification/celebrations";
const INTERVAL = 180_000;
const memory: ShownCelebration[] = [];
function readHistory() { try { return readShown(localStorage.getItem(KEY)); } catch { return memory; } }
function saveHistory(history: ShownCelebration[]) { memory.splice(0, memory.length, ...history); try { localStorage.setItem(KEY, JSON.stringify(history)); } catch {} }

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

export function CelebrationListener() {
  const { data: session, isPending } = useSession();
  const experience = useStudentExperience();
  const pathname = usePathname();
  const t = useTranslations("student");
  const { locale } = useAppLocale();
  const user = session?.user as { id?: string; role?: string | null; roles?: string[] | null } | undefined;
  const roles = [user?.role, ...(user?.roles ?? [])];
  const eligible = !isPending && experience.mode === "student" && !!user?.id && !roles.some(role => role === "admin" || role === "tutor" || role === "teacher") && !/^\/(admin|tutor|demo)(\/|$)/.test(pathname);
  const latest = useRef({ t, locale });
  latest.current = { t, locale };
  const refresh = useRef<() => void>(() => {});
  const identity = useRef<string | null>(null);
  identity.current = eligible ? user?.id ?? null : null;

  useEffect(() => {
    if (!eligible || !user?.id) return;
    const userId = user.id;
    let active = true, stopped = false, inFlight = false, lastAttempt = 0, delay = INTERVAL;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    const activeToasts = new Set<string>();
    let dismissToasts: ((ids: Iterable<string>) => void) | undefined;
    const schedule = () => { clearTimeout(timer); if (active && !stopped && !document.hidden) timer = setTimeout(run, delay); };
    const work = async () => {
      const response = await fetch(ENDPOINT, { signal: controller!.signal, cache: "no-store" });
      if (response.status === 401 || response.status === 403) { stopped = true; return; }
      if (!response.ok) throw new Error("fetch failed");
      const body = await response.json();
      if (!active || identity.current !== userId || document.hidden) return;
      const events: Celebration[] = Array.isArray(body.celebrations) ? body.celebrations.slice(0, 10) : [];
      let history = readHistory();
      const ack: string[] = [];
      const toDisplay: Celebration[] = [];
      for (const event of events) {
        if (!event || typeof event.id !== "string") continue;
        if (wasShown(history, userId, event.id)) { ack.push(event.id); continue; }
        if (toDisplay.length >= 3) continue;
        if (event.kind === "badge" && (!event.family || !event.tier || event.tier < 1 || event.tier > 5 || typeof event.lp !== "number")) continue;
        if (event.kind === "rank" && (!event.rank || event.rank === "rakyat")) continue;
        if (event.kind !== "rank" && event.kind !== "badge") continue;
        toDisplay.push(event);
      }
      if (toDisplay.length > 0) {
        const toastMod = await import("./celebration-toast");
        if (!active || identity.current !== userId || document.hidden) return;
        dismissToasts = toastMod.dismissCelebrationToasts;
        for (const event of toDisplay) {
          const { t, locale } = latest.current;
          const toastId = `celebration:${userId}:${event.id}`;
          activeToasts.add(toastId);
          toastMod.showCelebrationToast({ event, toastId, locale, t });
          history = rememberShown(history, userId, event.id);
          saveHistory(history);
          ack.push(event.id);
        }
      }
      if (ack.length && active && identity.current === userId && !document.hidden) {
        const result = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: ack }), signal: controller!.signal });
        if (result.status === 401 || result.status === 403) { stopped = true; return; }
        if (!result.ok) throw new Error("ack failed");
      }
    };
    async function run() {
      if (!active || stopped || document.hidden || inFlight) return;
      inFlight = true; lastAttempt = Date.now(); controller = new AbortController();
      try {
        if (navigator.locks) await navigator.locks.request(`zyx-celebrations:${userId}`, { signal: controller.signal }, async lock => { if (lock && active && !document.hidden) await work(); });
        else await work();
        delay = INTERVAL;
      } catch { if (!controller.signal.aborted) delay = Math.min(delay * 2, 8 * INTERVAL); }
      finally { inFlight = false; schedule(); }
    }
    const trigger = () => { if (Date.now() - lastAttempt >= delay) void run(); };
    const onActivity = () => { void run(); };
    refresh.current = trigger;
    const visibility = () => { if (document.hidden) { clearTimeout(timer); controller?.abort(); } else { trigger(); schedule(); } };
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", trigger);
    window.addEventListener(ZYX_ACTIVITY_UPDATED_EVENT, onActivity);
    const cancelIdle = scheduleIdleTask(() => { if (active) void run(); });
    return () => { active = false; cancelIdle(); clearTimeout(timer); controller?.abort(); if (activeToasts.size > 0) dismissToasts?.(activeToasts); refresh.current = () => {}; document.removeEventListener("visibilitychange", visibility); window.removeEventListener("focus", trigger); window.removeEventListener(ZYX_ACTIVITY_UPDATED_EVENT, onActivity); };
  }, [eligible, user?.id]);
  useEffect(() => { refresh.current(); }, [pathname]);
  return null;
}
