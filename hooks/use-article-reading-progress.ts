"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PublicArticleReadModel, PublicSectionReadModel } from "@/lib/articles/structured-read-model";
import { articleProgressQuery } from "@/lib/articles/progress-query";
import { articleProgressMutation } from "@/lib/articles/progress-mutation";
import {
  createArticleCompletions,
  createArticleVisit,
  isHistoricalSectionWriteBlocked,
  type ArticleCompletionIntent,
  type ArticleProgressUpdate,
} from "@/lib/articles/progress-contract";
import { isQueryAccountCurrent } from "@/lib/query/client";
import { useQueryAccountCurrent } from "@/hooks/use-query-account";

type Props = {
  article: PublicArticleReadModel;
  studentId?: string;
  courseId?: string;
  activeSection: PublicSectionReadModel | null;
  enabled: boolean;
};

export function useArticleReadingProgress({ article, studentId, courseId, activeSection, enabled }: Props) {
  const client = useQueryClient();
  const currentAccount = useQueryAccountCurrent(studentId ?? "");
  const canSave = enabled && Boolean(studentId) && currentAccount;
  const [idleReady, setIdleReady] = useState(false);
  useEffect(() => {
    if (!canSave) return;
    let cancelled = false;
    const activate = () => {
      if (!cancelled) setIdleReady(true);
    };
    if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") {
      const idleId = window.requestIdleCallback(activate, { timeout: 500 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback(idleId);
      };
    }
    const timer = window.setTimeout(activate, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [canSave]);
  const fetchReady = canSave && idleReady;
  const activeSectionId = activeSection?.id;
  const options = articleProgressQuery(studentId ?? "", article.id, article.version);
  const query = useQuery({
    ...options,
    enabled: canSave && fetchReady,
    initialDataUpdatedAt: 0,
    refetchOnMount: "always",
    // The write path needs a successful signed-in GET even when the display cache is fresh.
    initialData: canSave ? {
      articleId: article.id,
      articleVersion: article.version,
      sectionProgress: article.progress?.sectionProgress ?? {},
    } : undefined,
  });
  // SSR/initial data deliberately contains no account-private history. Never let
  // a write cancel the first GET or race a new permission/revision check.
  const hydrated = canSave && fetchReady && query.isSuccess && query.isFetchedAfterMount && !query.isFetching;
  const history = canSave && query.isSuccess ? query.data?.history : undefined;
  const writeBoundary = useRef({ hydrated, history });
  writeBoundary.current = { hydrated, history };
  const initialProgress = article.progress?.sectionProgress;
  const confirmedProgress = useMemo(
    () => canSave ? query.data?.sectionProgress ?? initialProgress ?? {} : initialProgress ?? {},
    [canSave, query.data?.sectionProgress, initialProgress],
  );
  const [pendingCompletions, setPendingCompletions] = useState<ReadonlySet<string>>(new Set());
  const completionsRef = useRef(createArticleCompletions(initialProgress ?? {}));
  const contentContainerRef = useRef<HTMLDivElement | null>(null);
  const visitRef = useRef<ReturnType<typeof createArticleVisit> | null>(null);
  const mountedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    completionsRef.current.confirm(confirmedProgress);
  }, [confirmedProgress]);

  const { mutateAsync } = useMutation(articleProgressMutation(client, studentId ?? "", article.id, article.version, courseId));

  const save = useCallback(async (update: ArticleProgressUpdate) => {
    if (!writeBoundary.current.hydrated || isHistoricalSectionWriteBlocked(writeBoundary.current.history, update.sectionId) ||
      !canSave || !studentId || !isQueryAccountCurrent(client, studentId)) return;
    let accepted = false;
    try {
      await mutateAsync(update);
      accepted = true;
    } catch {
      // Time is additive and an interrupted response may have committed. Do not
      // replay its elapsed delta or retry completion without an explicit action.
    } finally {
      if (update.completed) {
        completionsRef.current.settle(update.sectionId, accepted);
        if (mountedRef.current) {
          setPendingCompletions((current) => {
            const next = new Set(current);
            next.delete(update.sectionId);
            return next;
          });
        }
      }
    }
  }, [canSave, client, mutateAsync, studentId]);

  const completeSection = useCallback((sectionId: string, intent: ArticleCompletionIntent) => {
    if (!writeBoundary.current.hydrated || isHistoricalSectionWriteBlocked(writeBoundary.current.history, sectionId) ||
      !canSave || !studentId || !isQueryAccountCurrent(client, studentId)) return;
    const update = completionsRef.current.request(sectionId, intent, visitRef.current);
    if (!update) return;
    setPendingCompletions((current) => new Set(current).add(sectionId));
    void save(update);
  }, [canSave, client, save, studentId]);

  useEffect(() => {
    if (!hydrated || !activeSectionId || isHistoricalSectionWriteBlocked(history, activeSectionId)) return;
    const visit = createArticleVisit(activeSectionId);
    visitRef.current = visit;
    const interval = window.setInterval(() => visit.tick(), 1000);
    const flush = () => {
      const update = completionsRef.current.flush(visit);
      if (update) void save(update);
    };
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
      if (visitRef.current === visit) visitRef.current = null;
    };
  }, [activeSectionId, hydrated, history, save]);

  useEffect(() => {
    if (!hydrated) return;
    let interactedAt = 0;
    const indicate = () => { interactedAt = Date.now(); };
    const keyboard = (event: KeyboardEvent) => {
      if (["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(event.key)) indicate();
    };
    const measureScroll = () => {
      if (!contentContainerRef.current || Date.now() - interactedAt > 1500) return;
      const windowHeight = window.innerHeight;
      for (const section of article.sections) {
        if (isHistoricalSectionWriteBlocked(writeBoundary.current.history, section.id)) continue;
        const element = document.getElementById(`section-${section.slug}`);
        if (!element) continue;
        const rect = element.getBoundingClientRect();
        if (rect.height <= 0) continue;
        const percent = Math.min(100, Math.max(0, Math.round(((windowHeight - rect.top) / rect.height) * 100)));
        if (visitRef.current?.sectionId === section.id) visitRef.current.observe(percent);
        const isReadThrough = percent >= 85 || (rect.bottom <= windowHeight * 0.85 && rect.top < windowHeight * 0.4);
        if (isReadThrough) completeSection(section.id, "scroll");
      }
    };
    // Coalesce scroll events into one layout read per frame.
    let scrollFrame = 0;
    const handleScroll = () => {
      if (scrollFrame) return;
      scrollFrame = window.requestAnimationFrame(() => {
        scrollFrame = 0;
        measureScroll();
      });
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("wheel", indicate, { passive: true });
    window.addEventListener("touchmove", indicate, { passive: true });
    window.addEventListener("keydown", keyboard);
    return () => {
      if (scrollFrame) window.cancelAnimationFrame(scrollFrame);
      window.removeEventListener("scroll", handleScroll);
      window.removeEventListener("wheel", indicate);
      window.removeEventListener("touchmove", indicate);
      window.removeEventListener("keydown", keyboard);
    };
  }, [article.sections, hydrated, completeSection]);

  const sectionProgressMap = useMemo(() => {
    if (!pendingCompletions.size) return confirmedProgress;
    const progress = { ...confirmedProgress };
    for (const id of pendingCompletions) {
      progress[id] = { ...progress[id], maxReadPercent: 100, completed: true, timeSpentSeconds: progress[id]?.timeSpentSeconds ?? 0 };
    }
    return progress;
  }, [confirmedProgress, pendingCompletions]);

  const completeRemaining = useCallback(() => {
    if (!canSave) return;
    for (const section of article.sections) completeSection(section.id, "explicit");
  }, [article.sections, canSave, completeSection]);

  return { sectionProgressMap, contentContainerRef, completeRemaining, history, hydrated };
}
