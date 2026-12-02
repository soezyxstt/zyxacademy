"use client";
import { useTranslations } from "@/lib/i18n/client";
import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import { CodingWorkspace } from "./coding-workspace";
import { codingProblemPublicSchema, type CodingProblemPublic } from "@/lib/coding/contracts";
import type { z } from "zod";
import type { liveCodingConfigSchema } from "@/lib/coding/live-server";
export function LiveCodingExercise({ courseId, sessionId, questionIndex, coding, closed }: { courseId: string; sessionId: string; questionIndex: number; coding: z.infer<typeof liveCodingConfigSchema>; closed: boolean }) {
  const t = useTranslations("ui.coding");
  const locale = useLocale();
  const [problem, setProblem] = useState<CodingProblemPublic | null>(null), [error, setError] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    setError(false);
    void fetch(`/api/coding/problems/${encodeURIComponent(coding.problemId)}?${new URLSearchParams({ courseId, version: String(coding.version), locale, surface: JSON.stringify({ kind: "live_quiz", sessionId, questionIndex }) })}`, { signal: abort.signal }).then(async (response) => {
      const body = await response.json(); if (!response.ok) throw new Error("EXERCISE_UNAVAILABLE");
      if (!abort.signal.aborted) setProblem(codingProblemPublicSchema.parse(body.problem));
    }).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => abort.abort();
  }, [courseId, sessionId, questionIndex, coding.problemId, coding.version, locale]);
  if (error) return <p role="alert" className="text-body-sm text-destructive">{t("exerciseUnavailable")}</p>;
  if (!problem) return <p role="status" className="text-body-sm text-muted-foreground">{t("exerciseLoading")}</p>;
  return <CodingWorkspace courseId={courseId} draftKey={`live:${sessionId}:${questionIndex}`} problem={problem} surface={{ kind: "live_quiz", sessionId, questionIndex }} allowHelp={!closed && coding.assistance !== "disabled"} disabled={closed} />;
}
