"use client";

import { Skeleton } from "@/components/ui/skeleton";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { z } from "zod";
import { ApiError, ApiResponseError, requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";
import Link from "next/link";
import {
  BrainCircuit,
  BarChart3,
  CheckCircle2,
  AlertTriangle,
  BookOpen,
  Target,
  RefreshCw,
  Lightbulb,
  FileSpreadsheet,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { BetaBadge } from "@/components/ui/badge";
import { FormattedDate } from "@/components/ui/formatted-date";
import { MathText } from "@/components/course/math-text";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { QuizAttemptsSpreadsheet } from "@/app/(admin)/admin/(eval)/quiz-insights/[id]/_components/quiz-attempts-spreadsheet";
import { AdminPageHeader } from "@/components/admin/page-header";
import { AdminEmptyState } from "@/components/admin/state-panels";
import { AdminSectionTitle } from "@/components/admin/section-title";
import { AdminStatStrip, AdminStatStripItem } from "@/components/admin/stat-card";
import { DifficultyBadge } from "@/components/admin/status-badges";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useUrlTab } from "@/hooks/use-url-tab";
import { useMobilePageActions } from "@/components/navigation/mobile-chrome-context";
import { MobileTopNavActionButton } from "@/components/navigation/mobile-top-navbar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export interface QuizDetailResponse {
  template: {
    id: string;
    title: string;
    category: string;
    courseId: string;
    courseName: string;
    timeLimitSeconds: number | null;
    status: string;
    createdAt: string;
  };
  summary: {
    totalStarted: number;
    totalCompleted: number;
    completionRate: number;
    avgScore: number;
    minScore: number;
    maxScore: number;
    medianScore: number;
    avgDurationSeconds: number;
    scoreRanges: {
      range0_20: number;
      range21_40: number;
      range41_60: number;
      range61_80: number;
      range81_100: number;
    };
  };
  questionAnalysis: Array<{
    questionId: string;
    prompt: string;
    options: string[];
    correctIndices: number[];
    tags: string[];
    difficulty: string;
    explanation?: string;
    distractorMap?: any[];
    totalAnswers: number;
    correctCount: number;
    accuracyRate: number;
    optionCounts: Record<number, number>;
  }>;
  conceptAnalysis: Array<{
    tag: string;
    totalAnswered: number;
    correctCount: number;
    accuracyRate: number;
  }>;
  latestAiInsight: {
    id: string;
    sampleSize: number;
    summary: string;
    insights: {
      summaryOverview: string;
      misconceptions: Array<{
        concept: string;
        description: string;
        frequency: "high" | "medium" | "low";
        targetedQuestions?: string[];
      }>;
      teachingRecommendations: Array<{
        topic: string;
        actionItem: string;
        rationale: string;
      }>;
      hardestQuestionsAnalysis: Array<{
        questionId: string;
        promptSnippet: string;
        accuracyRate: number;
        diagnosis: string;
        distractorTrap: string;
      }>;
      easiestQuestionsAnalysis: Array<{
        questionId: string;
        promptSnippet: string;
        accuracyRate: number;
        reason: string;
      }>;
      actionableNextSteps: string[];
    };
    createdAt: string;
  } | null;
}

const quizDetailResponseSchema = z.object({
  template: z.object({
    id: z.string(),
    title: z.string(),
    category: z.string(),
    courseId: z.string(),
    courseName: z.string(),
    timeLimitSeconds: z.number().nullable(),
    status: z.string(),
    createdAt: z.string(),
  }),
  summary: z.object({
    totalStarted: z.number(),
    totalCompleted: z.number(),
    completionRate: z.number(),
    avgScore: z.number(),
    minScore: z.number(),
    maxScore: z.number(),
    medianScore: z.number(),
    avgDurationSeconds: z.number(),
    scoreRanges: z.object({
      range0_20: z.number(),
      range21_40: z.number(),
      range41_60: z.number(),
      range61_80: z.number(),
      range81_100: z.number(),
    }),
  }),
  questionAnalysis: z.array(
    z.object({
      questionId: z.string(),
      prompt: z.string(),
      options: z.array(
        z.union([
          z.string(),
          z.object({ text: z.string().nullable().optional() }).transform((o) => o.text ?? ""),
        ]),
      ),
      correctIndices: z.array(z.number()),
      tags: z.array(z.string()),
      difficulty: z.string(),
      explanation: z.string().nullable().optional().transform((v) => v ?? undefined),
      distractorMap: z.array(z.any()).optional(),
      totalAnswers: z.number(),
      correctCount: z.number(),
      accuracyRate: z.number(),
      optionCounts: z.record(z.string(), z.number()),
    }),
  ),
  conceptAnalysis: z.array(
    z.object({
      tag: z.string(),
      totalAnswered: z.number(),
      correctCount: z.number(),
      accuracyRate: z.number(),
    }),
  ),
  latestAiInsight: z
    .object({
      id: z.string(),
      sampleSize: z.number(),
      summary: z.string().nullable().optional().transform((v) => v ?? ""),
      insights: z
        .object({
          summaryOverview: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
          misconceptions: z
            .array(
              z.object({
                concept: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
                description: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
                frequency: z
                  .string()
                  .transform((v): "high" | "medium" | "low" => {
                    const normalized = v.trim().toLowerCase();
                    if (normalized === "high" || normalized === "medium" || normalized === "low") {
                      return normalized;
                    }
                    return "medium";
                  })
                  .catch("medium"),
                targetedQuestions: z.array(z.string()).optional().catch(undefined),
              }),
            )
            .catch([]),
          teachingRecommendations: z
            .array(
              z.object({
                topic: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
                actionItem: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
                rationale: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
              }),
            )
            .catch([]),
          hardestQuestionsAnalysis: z
            .array(
              z.object({
                questionId: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
                promptSnippet: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
                accuracyRate: z.coerce.number().catch(0),
                diagnosis: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
                distractorTrap: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
              }),
            )
            .catch([]),
          easiestQuestionsAnalysis: z
            .array(
              z.object({
                questionId: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
                promptSnippet: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
                accuracyRate: z.coerce.number().catch(0),
                reason: z.string().nullable().optional().transform((v) => v ?? "").catch(""),
              }),
            )
            .catch([]),
          actionableNextSteps: z.array(z.string()).catch([]),
        })
        .catch({
          summaryOverview: "",
          misconceptions: [],
          teachingRecommendations: [],
          hardestQuestionsAnalysis: [],
          easiestQuestionsAnalysis: [],
          actionableNextSteps: [],
        }),
      createdAt: z.string(),
    })
    .nullable(),
});

const analyzeQuizInsightResponseSchema = z.object({
  success: z.boolean(),
});

export interface QuizInsightDetailClientProps {
  quizId: string;
  lockedCourse?: {
    id: string;
    slug: string;
    title: string;
  };
  backHref?: string;
  backLabel?: string;
}

export function QuizInsightDetailClient({
  quizId,
  lockedCourse,
  backHref = "/admin/quiz-insights",
  backLabel,
}: QuizInsightDetailClientProps) {
  const tx = useTranslations("adminEval.quizInsightDetail");
  const [data, setData] = useState<QuizDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const analyzeQuizInsightMutation = useMutation({
    mutationKey: queryKeys.admin.mutation("quiz-insights", "analyze"),
    mutationFn: () =>
      requestJson(
        `/api/admin/quiz-insights/${encodeURIComponent(quizId)}/analyze`,
        analyzeQuizInsightResponseSchema,
        { method: "POST" },
      ),
    retry: false,
    networkMode: "always",
  });
  const analyzingAi = analyzeQuizInsightMutation.isPending;
  const { mutateAsync: analyzeQuizInsight } = analyzeQuizInsightMutation;
  const [activeTab, setActiveTab] = useUrlTab("tab", "ai-insights");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const detailSeqRef = useRef(0);

  const fetchDetail = useCallback(async () => {
    const seq = ++detailSeqRef.current;
    setLoading(true);
    setErrorMsg(null);
    try {
      const json = await requestJson(
        `/api/admin/quiz-insights/${encodeURIComponent(quizId)}`,
        quizDetailResponseSchema,
      );
      if (seq !== detailSeqRef.current) return;
      setData(json);
    } catch (err) {
      if (seq !== detailSeqRef.current) return;
      if (err instanceof ApiError || err instanceof ApiResponseError) {
        setErrorMsg(tx("loadFailed"));
      } else {
        console.error(err);
        setErrorMsg(tx("connectionError"));
      }
    } finally {
      if (seq === detailSeqRef.current) setLoading(false);
    }
  }, [quizId, tx]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  const handleRunAiAnalysis = useCallback(async () => {
    setErrorMsg(null);
    try {
      const res = await analyzeQuizInsight();
      if (res.success) {
        await fetchDetail();
      } else {
        setErrorMsg(tx("analysisFailed"));
      }
    } catch (err) {
      if (err instanceof ApiError || err instanceof ApiResponseError) {
        setErrorMsg(tx("analysisFailed"));
      } else {
        console.error(err);
        setErrorMsg(tx("analysisError"));
      }
    }
  }, [analyzeQuizInsight, fetchDetail, tx]);

  const hasData = data?.template.id === quizId;
  const analysisDisabled = analyzingAi || !data?.summary.totalCompleted;
  const analysisLabel = tx(analyzingAi ? "analyzing" : "runPerformanceAnalysis");
  const analysisAction = useMemo(() => hasData ? (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <MobileTopNavActionButton
            label={analysisLabel}
            onClick={handleRunAiAnalysis}
            disabled={analysisDisabled}
            aria-busy={analyzingAi}
          >
            {analyzingAi ? <RefreshCw className="motion-safe:animate-spin" aria-hidden /> : <BrainCircuit aria-hidden />}
          </MobileTopNavActionButton>
        </TooltipTrigger>
        <TooltipContent>{analysisLabel}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  ) : null, [analysisDisabled, analysisLabel, analyzingAi, handleRunAiAnalysis, hasData]);
  const analysisInNavbar = useMobilePageActions(analysisAction);

  if (loading && !hasData) {
    return (
      <div role="status" aria-label={tx("loading")} className="space-y-(--section-gap)">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <Skeleton className="h-4 w-80 max-w-full" />
            <Skeleton className="h-3.5 w-64 max-w-full" />
          </div>
          <Skeleton className="hidden size-9 shrink-0 md:block" />
        </div>
        <div className="flex flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center justify-between gap-3 py-1.5 sm:inline-flex sm:justify-start sm:gap-2 sm:py-0">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-4 w-12" />
            </div>
          ))}
        </div>
        <div className="grid gap-(--section-gap) md:grid-cols-2">
          {[0, 1].map((i) => <div key={i} className="space-y-3"><Skeleton className="h-5 w-40" /><Skeleton className="h-32 w-full" /></div>)}
        </div>
      </div>
    );
  }

  if (errorMsg && !hasData) {
    return (
      <div className="p-8 border border-status-error/30 bg-status-error/10 rounded-xl space-y-4 text-center">
        <AlertTriangle className="mx-auto size-8 text-status-error" aria-hidden />
        <p className="text-body-base font-semibold text-status-error">{errorMsg}</p>
        <Button asChild variant="outline" size="sm">
          <Link href={backHref}>{backLabel ?? tx("backLabel")}</Link>
        </Button>
      </div>
    );
  }

  if (!hasData || !data) return null;

  const { template, summary, questionAnalysis, conceptAnalysis, latestAiInsight } = data;

  const formatDuration = (secs: number) => {
    if (!secs) return tx("durationSeconds", { seconds: 0 });
    const mins = Math.floor(secs / 60);
    const remainder = secs % 60;
    if (mins === 0) return tx("durationSeconds", { seconds: remainder });
    return tx("durationMinutesSeconds", { minutes: mins, seconds: remainder });
  };

  const courseDisplayName = lockedCourse?.title || template.courseName || template.courseId;

  return (
    <div className="space-y-(--section-gap)">
      <AdminPageHeader
        icon={BarChart3}
        backHref={backHref}
        backLabel={backLabel ?? tx("backLabel")}
        title={template.title}
      />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <p className="wrap-anywhere text-body-sm font-semibold text-foreground">{template.title}</p>
          <p className="wrap-anywhere text-body-xs text-muted-foreground">
            {courseDisplayName} · {tx(`category.${template.category}`)} · {tx("quizMetadata", { id: template.id, limit: template.timeLimitSeconds ? formatDuration(template.timeLimitSeconds) : tx("unlimited") })} · {tx("createdAt")}{" "}
            <FormattedDate date={template.createdAt} options={{ day: "numeric", month: "short", year: "numeric" }} />
          </p>
        </div>
        {!analysisInNavbar ? analysisAction : null}
      </div>

      {errorMsg && (
        <div role="alert" className="flex items-start gap-2 border-l-2 border-status-error pl-3 text-body-sm text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-status-error" aria-hidden />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Overview Stat Strip */}
      <AdminStatStrip>
        <AdminStatStripItem
          label={tx("completedParticipants")}
          value={summary.totalCompleted}
          caption={tx("completionRateCaption", { rate: summary.completionRate, started: summary.totalStarted })}
          icon={Target}
        />
        <AdminStatStripItem
          label={tx("averageScore")}
          value={`${summary.avgScore} / 100`}
          caption={tx("scoreRangeCaption", { median: summary.medianScore, min: summary.minScore, max: summary.maxScore })}
          icon={BarChart3}
        />
        <AdminStatStripItem
          label={tx("averageTime")}
          value={formatDuration(summary.avgDurationSeconds)}
          icon={BookOpen}
        />
        <AdminStatStripItem
          label={tx("aiEvaluationStatus")}
          value={
            latestAiInsight ? (
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="size-4 shrink-0 text-status-success" aria-hidden />
                <span>{tx("available")}</span>
              </div>
            ) : (
              <span>{tx("notAnalyzed")}</span>
            )
          }
          caption={latestAiInsight ? tx("basedOnAttempts", { count: latestAiInsight.sampleSize }) : undefined}
          icon={BrainCircuit}
          iconClassName={latestAiInsight ? "text-status-success" : undefined}
        />
      </AdminStatStrip>

      {/* Multi-Tab Analytics Section */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList flush={false}>
          <TabsTrigger value="ai-insights" className="gap-2">
            <BrainCircuit className="size-4" aria-hidden />
            <span>{tx("aiEvaluation")}</span>
            <BetaBadge />
          </TabsTrigger>
          <TabsTrigger value="questions" className="gap-2">
            <Target className="size-4" aria-hidden />
            <span>{tx("questionAnalysis")}</span>
          </TabsTrigger>
          <TabsTrigger value="score-dist" className="gap-2">
            <BarChart3 className="size-4" aria-hidden />
            <span>{tx("scoreDistribution")}</span>
          </TabsTrigger>
          <TabsTrigger value="attempts-sheet" className="gap-2">
            <FileSpreadsheet className="size-4" aria-hidden />
            <span>{tx("studentAttempts")}</span>
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: AI evaluation */}
        <TabsContent value="ai-insights">
          {!latestAiInsight ? (
            <AdminEmptyState
              compact
              icon={BrainCircuit}
              title={tx("noAiAnalysis")}
              description={summary.totalCompleted === 0 ? tx("needOneAttempt") : tx("noAiAnalysisDescription")}
            />
          ) : (
            <div className="space-y-8 md:space-y-10">
              {/* Executive Summary */}
              <section className="space-y-2">
                <AdminSectionTitle as="h2" title={tx("evaluationSummary")} icon={Lightbulb} />
                <p className="max-w-prose whitespace-pre-wrap break-words text-body-base text-foreground">
                  {latestAiInsight.insights.summaryOverview || latestAiInsight.summary}
                </p>
              </section>

              {/* Teaching Recommendations & Misconceptions */}
              <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-(--section-gap)">
                {/* Misconceptions */}
                <section className="min-w-0 space-y-2">
                  <AdminSectionTitle as="h2" title={tx("misconceptions")} icon={AlertTriangle} iconClassName="text-status-warning" />
                  {!latestAiInsight.insights.misconceptions?.length ? (
                    <p className="text-body-sm text-muted-foreground">{tx("noCriticalMisconceptions")}</p>
                  ) : (
                    <ul className="divide-y divide-border/30">
                      {latestAiInsight.insights.misconceptions?.map((misc, idx) => (
                        <li key={idx} className="space-y-1 py-(--row-padding)">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                            <h3 className="min-w-0 wrap-anywhere text-body-sm font-semibold text-foreground">{misc.concept}</h3>
                            <span className="inline-flex items-center gap-1.5 text-body-xs text-muted-foreground">
                              {misc.frequency === "high" && <span className="size-1.5 shrink-0 rounded-full bg-status-warning" aria-hidden />}
                              {tx("frequency", { level: tx(`frequencyLevels.${misc.frequency}`) })}
                            </span>
                          </div>
                          <p className="whitespace-pre-wrap break-words text-body-base text-foreground">{misc.description}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                {/* Recommendations */}
                <section className="min-w-0 space-y-2">
                  <AdminSectionTitle as="h2" title={tx("followUps")} icon={Target} />
                  {!latestAiInsight.insights.teachingRecommendations?.length ? (
                    <p className="text-body-sm text-muted-foreground">{tx("noRecommendations")}</p>
                  ) : (
                    <ul className="divide-y divide-border/30">
                      {latestAiInsight.insights.teachingRecommendations?.map((rec, idx) => (
                        <li key={idx} className="space-y-1 py-(--row-padding)">
                          <h3 className="wrap-anywhere text-body-sm font-semibold text-foreground">{rec.topic}</h3>
                          <p className="whitespace-pre-wrap break-words text-body-base text-foreground">{rec.actionItem}</p>
                          <p className="whitespace-pre-wrap break-words text-body-sm text-muted-foreground">{rec.rationale}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>

              {/* Hardest Questions Deep Dive */}
              {latestAiInsight.insights.hardestQuestionsAnalysis?.length > 0 && (
                <section className="min-w-0 space-y-2">
                  <AdminSectionTitle as="h2" title={tx("difficultQuestionsAndDistractors")} icon={AlertTriangle} iconClassName="text-status-warning" />
                  <ul className="divide-y divide-border/30">
                    {latestAiInsight.insights.hardestQuestionsAnalysis.map((item, idx) => (
                      <li key={idx} className="grid gap-(--compact-gap) py-(--row-padding) lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-(--section-gap)">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-body-xs">
                            <span className="min-w-0 wrap-anywhere font-mono text-muted-foreground">ID: {item.questionId}</span>
                            <span className="font-medium tabular-nums text-foreground">{tx("accuracyValue", { value: item.accuracyRate })}</span>
                          </div>
                          <MathText as="div" className="min-w-0 wrap-anywhere text-body-base text-foreground">{item.promptSnippet}</MathText>
                        </div>
                        <div className="min-w-0 space-y-1 wrap-anywhere text-body-sm text-muted-foreground">
                          <p><strong className="text-foreground">{tx("diagnosis")}</strong> {item.diagnosis}</p>
                          <p><strong className="text-foreground">{tx("distractorTrap")}</strong> {item.distractorTrap}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </TabsContent>

        {/* Tab 2: Question Item & Distractor Analysis */}
        <TabsContent value="questions">
          <ol className="divide-y divide-border/40">
            {questionAnalysis.map((q, idx) => (
              <li key={q.questionId} className="space-y-(--compact-gap) py-(--related-gap)">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="text-body-sm font-semibold tabular-nums text-foreground">{idx + 1}.</span>
                    <span className="min-w-0 wrap-anywhere font-mono text-body-xs text-muted-foreground">ID: {q.questionId}</span>
                    <DifficultyBadge difficulty={q.difficulty} />
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
                    <span className="text-body-xs text-muted-foreground">
                      {tx("studentAnswers")}: <strong className="text-foreground">{q.totalAnswers}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-body-xs font-medium text-foreground">
                      {q.accuracyRate < 70 && <span className="size-1.5 shrink-0 rounded-full bg-status-warning" aria-hidden />}
                      {tx("accuracyValue", { value: q.accuracyRate })}
                    </span>
                  </div>
                </div>

                <div className="min-w-0 text-body-base text-foreground">
                  <MarkdownRenderer content={q.prompt} />
                </div>

                {/* Option Breakdown */}
                <div className="space-y-1">
                  <p className="text-body-xs font-semibold text-muted-foreground">{tx("answerDistribution")}</p>
                  <ul className="divide-y divide-border/30">
                    {q.options.map((opt, optIdx) => {
                      const isCorrect = q.correctIndices.includes(optIdx);
                      const chosenCount = q.optionCounts[optIdx] || 0;
                      const percentage = q.totalAnswers > 0 ? Math.round((chosenCount / q.totalAnswers) * 100) : 0;

                      return (
                        <li
                          key={optIdx}
                          className="flex items-baseline justify-between gap-(--compact-gap) py-2 text-foreground"
                        >
                          <div className="flex min-w-0 items-baseline gap-2">
                            <span className="shrink-0 text-body-xs font-semibold">{String.fromCharCode(65 + optIdx)}.</span>
                            <div className="min-w-0 break-words text-body-sm"><MarkdownRenderer content={opt} density="compact" /></div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5 text-right text-body-xs tabular-nums">
                            <span>{chosenCount} ({percentage}%)</span>
                            {isCorrect && (
                              <>
                                <CheckCircle2 className="size-3.5 text-status-success" aria-hidden />
                                <span className="sr-only">{tx("correctOption")}</span>
                              </>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                {q.explanation && (
                  <div className="space-y-1 text-body-base text-foreground">
                    <p className="text-body-sm font-semibold">{tx("solutionExplanation")}</p>
                    <MarkdownRenderer content={q.explanation} />
                  </div>
                )}
              </li>
            ))}
          </ol>
        </TabsContent>

        {/* Tab 3: Score Distribution & Concept Mastery */}
        <TabsContent value="score-dist" className="space-y-4">
          <div className="grid gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-(--section-gap)">
            {/* Score Ranges */}
            <section className="min-w-0 space-y-(--compact-gap)">
              <AdminSectionTitle as="h2" title={tx("scoreDistribution")} icon={BarChart3} />
              <ul className="divide-y divide-border/30">
                {[
                  { label: tx("scoreBands.excellent"), count: summary.scoreRanges.range81_100, color: "bg-status-success" },
                  { label: tx("scoreBands.good"), count: summary.scoreRanges.range61_80, color: "bg-brand-primary" },
                  { label: tx("scoreBands.fair"), count: summary.scoreRanges.range41_60, color: "bg-status-warning" },
                  { label: tx("scoreBands.low"), count: summary.scoreRanges.range21_40, color: "bg-amber-600" },
                  { label: tx("scoreBands.veryLow"), count: summary.scoreRanges.range0_20, color: "bg-status-error"},
                ].map((range, idx) => {
                  const pct = summary.totalCompleted > 0 ? Math.round((range.count / summary.totalCompleted) * 100) : 0;
                  return (
                    <li key={idx} className="space-y-1.5 py-2">
                      <div className="flex flex-wrap justify-between gap-x-2 text-body-xs text-muted-foreground">
                        <span>{range.label}</span>
                        <span className="font-semibold tabular-nums text-foreground">{tx("studentsPercent", { count: range.count, percent: pct })}</span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-sm bg-muted" aria-hidden>
                        <div className={`h-full ${range.color}`} style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Concept Mastery Tags */}
            <section className="min-w-0 space-y-(--compact-gap)">
              <AdminSectionTitle as="h2" title={tx("conceptMastery")} icon={Target} />
              {conceptAnalysis.length === 0 ? (
                <p className="text-body-sm text-muted-foreground">{tx("noQuestionTags")}</p>
              ) : (
                <ul className="divide-y divide-border/30">
                  {conceptAnalysis.map((c, idx) => (
                    <li key={idx} className="space-y-1.5 py-2">
                      <div className="flex flex-wrap justify-between gap-x-2 text-body-sm">
                        <MathText className="min-w-0 wrap-anywhere font-medium text-foreground">{c.tag}</MathText>
                        <span className="shrink-0 text-body-xs tabular-nums text-muted-foreground">
                          <strong className="text-foreground">{tx("accuracyValue", { value: c.accuracyRate })}</strong> ({c.correctCount}/{c.totalAnswered})
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-sm bg-muted" aria-hidden>
                        <div
                          className={`h-full ${c.accuracyRate >= 70 ? "bg-status-success" : "bg-status-warning"}`}
                          style={{ width: `${c.accuracyRate}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </TabsContent>

        {/* Tab 4: Student Attempts Spreadsheet */}
        <TabsContent value="attempts-sheet" className="space-y-4">
          <QuizAttemptsSpreadsheet templateId={quizId} quizTitle={template.title} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
