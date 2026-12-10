"use client";
import { useTranslations } from "@/lib/i18n/client";
import { useLocale } from "next-intl";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { codingProblemPublicSchema, type CodingProblemPublic } from "@/lib/coding/contracts";
import type { z } from "zod";
import type { liveCodingConfigSchema } from "@/lib/coding/live-server";

const CodingWorkspace = dynamic(
  () => import("./coding-workspace").then((module) => module.CodingWorkspace),
  { ssr: false },
);
export function LiveCodingExercise({ courseId, sessionId, questionIndex, coding, closed }: { courseId: string; sessionId: string; questionIndex: number; coding: z.infer<typeof liveCodingConfigSchema>; closed: boolean }) {
  const t = useTranslations("ui.coding");
  const locale = useLocale();
  const requestKey = JSON.stringify([courseId, coding.problemId, coding.version, locale, sessionId, questionIndex]);
  const [loaded, setLoaded] = useState<{ key: string; problem: CodingProblemPublic } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    void fetch(`/api/coding/problems/${encodeURIComponent(coding.problemId)}?${new URLSearchParams({ courseId, version: String(coding.version), locale, surface: JSON.stringify({ kind: "live_quiz", sessionId, questionIndex }) })}`, { signal: abort.signal }).then(async (response) => {
      const body = await response.json(); if (!response.ok) throw new Error("EXERCISE_UNAVAILABLE");
      if (!abort.signal.aborted) { setLoaded({ key: requestKey, problem: codingProblemPublicSchema.parse(body.problem) }); setFailedKey(null); }
    }).catch(() => { if (!abort.signal.aborted) setFailedKey(requestKey); });
    return () => abort.abort();
  }, [courseId, sessionId, questionIndex, coding.problemId, coding.version, locale, requestKey]);
  const activeProblem = loaded?.key === requestKey ? loaded.problem : null;
  if (failedKey === requestKey) return <p role="alert" className="text-body-sm text-destructive">{t("exerciseUnavailable")}</p>;
  if (!activeProblem) return <p role="status" className="text-body-sm text-muted-foreground">{t("exerciseLoading")}</p>;
  return <CodingWorkspace courseId={courseId} draftKey={`live:${sessionId}:${questionIndex}`} problem={activeProblem} surface={{ kind: "live_quiz", sessionId, questionIndex }} allowHelp={!closed && coding.assistance !== "disabled"} disabled={closed} />;
}
