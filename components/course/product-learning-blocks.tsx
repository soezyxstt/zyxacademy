"use client";

import React, { useState } from "react";
import {
  BookOpen,
  BookOpenCheck,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  HelpCircle,
  Loader2,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MarkdownRenderer, type MarkdownDensity } from "@/components/course/markdown-renderer";
import { MathText } from "@/components/course/math-text";
import { ArticleMarkdownScope } from "@/components/coding/article-coding";
import { useFormativeCheckEndpointBase } from "@/components/course/formative-check-endpoint-context";
import { InteractiveDocumentArticleLocation, InteractiveDocumentGrant } from "@/components/course/interactive-document-context";
import type {
  PublicFormativeCheckPayload,
  PublicLearningTimeEstimate,
  PublicWorkedExamplePayload,
} from "@/lib/articles/structured-read-model";
import type { FormativeLearnerResponse } from "@/lib/materials/formative-evaluation";
import { cn } from "@/lib/utils";
import { useTranslations } from "@/lib/i18n/client";

export interface ProductWorkedExampleProps {
  title?: string | null;
  content?: string;
  contentNode?: React.ReactNode;
  workedExample?: PublicWorkedExamplePayload;
  example?: PublicWorkedExamplePayload;
  className?: string;
  density?: MarkdownDensity;
}

/** Presents a worked example with a vertical timeline stepper in the course article. */
export function ProductWorkedExample({
  title,
  content = "",
  workedExample: workedExampleProp,
  example,
  contentNode,
  className,
  density = "default",
}: ProductWorkedExampleProps) {
  const tFormative = useTranslations("learning.formative");
  const workedExample = workedExampleProp ?? example;
  if (!workedExample) return null;
  return (
    <section
      aria-label={title || tFormative("workedExample")}
      className={cn("space-y-4", className)}
    >
      {/* Header */}
      <div className="flex items-center gap-2">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <BookOpen className="size-3.5" />
        </span>
        <h3 className="font-heading text-body-base font-bold text-foreground">
          <MathText className="normal-case">{title || tFormative("workedExample")}</MathText>
        </h3>
      </div>

      {/* Problem Prompt */}
      {contentNode || content ? (
        <div className="text-body-base leading-relaxed text-foreground">
          {contentNode ?? <ArticleMarkdownScope id="content"><MarkdownRenderer content={content} density={density} /></ArticleMarkdownScope>}
        </div>
      ) : null}

      {/* Vertical Timeline Stepper */}
      <ol className="relative ml-3 space-y-5 border-l-2 border-border/80 pl-5">
        {workedExample.steps.map((step) => (
          <li key={step.stepIndex} className="relative">
            {/* Step number badge pinned to the vertical line */}
            <span className="absolute -left-[35px] top-0 flex size-5.5 items-center justify-center rounded-full border-2 border-primary/70 bg-background font-mono text-body-2xs font-bold text-primary shadow-2xs">
              {step.stepIndex + 1}
            </span>

            <div className="space-y-1">
              <h4 className="font-heading text-body-sm font-bold text-foreground">
                <MathText className="normal-case">{step.label}</MathText>
              </h4>

              <div className="text-body-sm leading-relaxed text-foreground">
                <ArticleMarkdownScope id={`step:${step.stepIndex}:explanation`}><MarkdownRenderer content={step.explanation} density={density} /></ArticleMarkdownScope>
              </div>

              {step.reason ? (
                <div className="text-body-sm leading-relaxed text-muted-foreground">
                  <ArticleMarkdownScope id={`step:${step.stepIndex}:reason`}><MarkdownRenderer content={step.reason} density={density} /></ArticleMarkdownScope>
                </div>
              ) : null}
            </div>
          </li>
        ))}

      {/* Solution Verification */}
      {workedExample.verification ? (
        <li className="relative text-body-base">
          <span className="absolute -left-[35px] top-0 flex size-5.5 items-center justify-center rounded-full border-2 border-primary/70 bg-background font-mono text-body-2xs font-bold text-primary">{workedExample.steps.length + 1}</span>
          <div className="min-w-0 leading-relaxed text-foreground">
            <span className="mb-0.5 block text-body-sm font-semibold text-primary">
              {tFormative("verification")}
            </span>
            <ArticleMarkdownScope id="verification"><MarkdownRenderer content={workedExample.verification} density={density} /></ArticleMarkdownScope>
          </div>
        </li>
      ) : null}
      </ol>
    </section>
  );
}

export interface ProductFormativeCheckProps {
  collapsedByDefault?: boolean;
  onResultChange?: (correct: boolean) => void;
  density?: MarkdownDensity;
  title?: string | null;
  content: string;
  contentNode?: React.ReactNode;
  formativeCheck: PublicFormativeCheckPayload;
  locator: {
    articleId: string;
    articleVersion: number;
    sectionId: string;
    blockId: string;
  };
  className?: string;
}

type FormativeCheckUiState = "idle" | "answering" | "submitting" | "evaluated" | "revealed" | "error";

export function isFormativeOptionInteractiveTarget(target: Element, option?: Element): boolean {
  return Boolean((option && !option.contains(target)) || target.closest("button, input, select, textarea, a, figure, [data-learning-visual]"));
}

export function isFormativeVisualInputEnter(key: string, target: Element): boolean {
  return key === "Enter" && Boolean(target.closest("[data-learning-visual] input"));
}

interface FormativeCheckResult {
  verdict: "correct" | "partial" | "incorrect" | "ungradable";
  feedback: string;
  criteria?: Array<{ criterionId: string; status: "met" | "partial" | "missed" }>;
  misconceptions?: string[];
  canRetry: boolean;
  revealAllowed: boolean;
}

interface FormativeCheckReveal {
  answer: string;
  explanation: string;
  visualAccess?: { answer?: string; explanation?: string };
}

export function ProductFormativeReveal({ reveal }: { reveal: FormativeCheckReveal }) {
  const tFormative = useTranslations("learning.formative");
  return <div className="space-y-3 rounded-lg border border-border/80 bg-muted/30 p-4 animate-fade-in">
    <div>
      <span className="mb-1 block text-body-2xs font-bold uppercase tracking-wider text-muted-foreground">{tFormative("answer")}</span>
      <div className="text-body-sm font-semibold text-foreground"><ArticleMarkdownScope id="answer"><InteractiveDocumentGrant grant={reveal.visualAccess?.answer}><MarkdownRenderer content={reveal.answer} density="compact" /></InteractiveDocumentGrant></ArticleMarkdownScope></div>
    </div>
    <div className="border-t border-border/60 pt-2.5">
      <span className="mb-1 block text-body-2xs font-bold uppercase tracking-wider text-muted-foreground">{tFormative("explanation")}</span>
      <div className="text-body-sm leading-relaxed text-foreground"><ArticleMarkdownScope id="reveal"><InteractiveDocumentGrant grant={reveal.visualAccess?.explanation}><MarkdownRenderer content={reveal.explanation} /></InteractiveDocumentGrant></ArticleMarkdownScope></div>
    </div>
  </div>;
}

const verdictClasses: Record<FormativeCheckResult["verdict"], string> = {
  correct: "border-status-success/40 bg-status-success/10 text-foreground",
  partial: "border-status-warning/40 bg-status-warning/10 text-foreground",
  incorrect: "border-status-error/40 bg-status-error/10 text-foreground",
  ungradable: "border-border/80 bg-muted/30 text-muted-foreground",
};

import { useStudentExperience } from "@/components/student-experience-provider";

export function ProductFormativeCheck({
  collapsedByDefault = false,
  onResultChange,
  density: _density = "default",
  title,
  content,
  formativeCheck,
  contentNode,
  locator,
  className,
}: ProductFormativeCheckProps) {
  const t = useTranslations("studentCourse");
  const tFormative = useTranslations("learning.formative");
  const [open, setOpen] = useState(!collapsedByDefault);
  const [contentHidden, setContentHidden] = useState(!open);
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) setContentHidden(false);
    else if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setContentHidden(true);
  }
  React.useEffect(() => {
    if (open) return;
    const timer = window.setTimeout(() => setContentHidden(true), 170);
    return () => window.clearTimeout(timer);
  }, [open]);
  const endpointBase = useFormativeCheckEndpointBase();
  const experience = useStudentExperience();
  const optionIdPrefix = React.useId();
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [textValue, setTextValue] = useState("");
  const [numericValue, setNumericValue] = useState("");
  const [conceptualValue, setConceptualValue] = useState("");
  const [uiState, setUiState] = useState<FormativeCheckUiState>("idle");
  const [result, setResult] = useState<FormativeCheckResult | null>(null);
  const [reveal, setReveal] = useState<FormativeCheckReveal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hintIndex, setHintIndex] = useState(0);
  const [isRevealing, setIsRevealing] = useState(false);

  const optionLetters = ["A", "B", "C", "D", "E", "F"];
  const isLegacy = formativeCheck.evaluationMode === null;
  const isEvaluated = Boolean(result);
  const hints = formativeCheck.feedbackPolicy?.hints ?? [];
  const isSubmitting = uiState === "submitting";

  const getLearnerResponse = (): FormativeLearnerResponse | null => {
    switch (formativeCheck.checkKind) {
      case "multiple_choice":
        return selectedOptionId ? { kind: "choice", optionId: selectedOptionId } : null;
      case "short_answer":
        return textValue.trim() ? { kind: "text", text: textValue } : null;
      case "numeric_answer":
        return numericValue.trim() ? { kind: "numeric", value: numericValue } : null;
      case "conceptual_explanation":
        return conceptualValue.trim() ? { kind: "conceptual", text: conceptualValue } : null;
    }
  };

  const setAnswering = () => {
    if (!isEvaluated && !isSubmitting) {
      setError(null);
      setUiState("answering");
    }
  };

  const responseError = (status: number, action: "evaluate" | "reveal") => {
    if (status === 401) return tFormative(action === "evaluate" ? "signInEvaluate" : "signInReveal");
    if (status === 403) return tFormative("accessDenied");
    if (status === 409) return tFormative("staleMaterial");
    if (status === 404 || status === 422) return tFormative("checkUnavailable");
    if (status === 400 && action === "evaluate") return tFormative("invalidResponse");
    return tFormative(action === "evaluate" ? "evaluateFailed" : "revealFailed");
  };

  const submitResponse = async () => {
    if (experience.mode === "demo") { setError(tFormative("signInEvaluate")); setUiState("error"); return; }
    const response = getLearnerResponse();
    if (!response) {
      setError(tFormative("responseRequired"));
      setUiState("error");
      return;
    }

    setError(null);
    setUiState("submitting");
    try {
      const serverResponse = await fetch(`${endpointBase}/evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...locator, response }),
      });
      const body = (await serverResponse.json().catch(() => null)) as { ok?: boolean; result?: FormativeCheckResult } | null;
      if (!serverResponse.ok || !body?.ok || !body.result) {
        setError(responseError(serverResponse.status, "evaluate"));
        setUiState("error");
        return;
      }
      setResult(body.result);
      onResultChange?.(body.result.verdict === "correct");
      setReveal(null);
      setUiState("evaluated");
    } catch {
      setError(tFormative("evaluateFailed"));
      setUiState("error");
    }
  };

  const revealAnswer = async () => {
    if (experience.mode === "demo") { setError(tFormative("signInReveal")); setUiState("error"); return; }
    if (reveal) {
      setReveal(null);
      setUiState(result ? "evaluated" : "idle");
      return;
    }

    setError(null);
    setIsRevealing(true);
    try {
      const serverResponse = await fetch(`${endpointBase}/reveal`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(locator),
      });
      const body = (await serverResponse.json().catch(() => null)) as FormativeCheckReveal | null;
      if (!serverResponse.ok || !body || typeof body.answer !== "string" || typeof body.explanation !== "string") {
        setError(responseError(serverResponse.status, "reveal"));
        setUiState("error");
        return;
      }
      setReveal({ answer: body.answer, explanation: body.explanation, visualAccess: body.visualAccess });
      setUiState("revealed");
    } catch {
      setError(tFormative("revealFailed"));
      setUiState("error");
    } finally {
      setIsRevealing(false);
    }
  };

  const retry = () => {
    onResultChange?.(false);
    setResult(null);
    setReveal(null);
    setError(null);
    setHintIndex(0);
    setUiState("answering");
  };

  const criteriaSummary = result?.criteria
    ? (() => {
        const met = result.criteria.filter((criterion) => criterion.status === "met").length;
        const partial = result.criteria.filter((criterion) => criterion.status === "partial").length;
        return partial > 0 ? tFormative("criteriaPartial", { met, partial }) : tFormative("criteriaMet", { met });
      })()
    : null;

  return (
    <Collapsible open={open} onOpenChange={setOpen}
      className={cn(
        "rounded-lg border border-border/70 bg-card p-3",
        className,
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
            <HelpCircle className="size-3.5" />
          </span>
          <h3 className="font-heading text-body-sm font-bold text-foreground">
            <MathText className="normal-case">{title || tFormative("title")}</MathText>
          </h3>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-2">
          {!open && result?.verdict === "correct" ? <span className="flex items-center gap-1 text-body-xs text-status-success"><CheckCircle2 className="size-4" />{t("articleReader.correctCheck")}</span> : null}
          <CollapsibleTrigger asChild><Button variant="ghost" size="sm" disabled={isSubmitting || isRevealing}>{open ? t("articleReader.closeCheck") : result ? t("articleReader.viewCheckResult") : t("articleReader.startCheck")}{open ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}</Button></CollapsibleTrigger>
        </div>
      </div>
      <CollapsibleContent forceMount hidden={contentHidden} inert={!open} className="data-[state=closed]:[animation-fill-mode:forwards]">
      <div className="pt-4 space-y-4">
      {/* Question prompt */}
      {contentNode || content ? (
        <div className="text-body-base leading-relaxed text-foreground">
          {contentNode ?? <ArticleMarkdownScope id="content"><MarkdownRenderer content={content} /></ArticleMarkdownScope>}
        </div>
      ) : null}

      <form onSubmit={(event) => { event.preventDefault(); void submitResponse(); }} onKeyDown={(event) => { if (isFormativeVisualInputEnter(event.key, event.target as Element)) event.preventDefault(); }} className="space-y-4" aria-busy={isSubmitting}>
        {formativeCheck.checkKind === "multiple_choice" && formativeCheck.options?.length ? (
          <div className="space-y-2 pt-1" role="radiogroup" aria-label={tFormative("answerOptions")}>
            {formativeCheck.options.map((option, index) => {
              const isSelected = selectedOptionId === option.id;
              return (
                <div
                  key={option.id}
                  data-formative-option
                  onClick={(event) => {
                    if (isEvaluated || isSubmitting || reveal || isFormativeOptionInteractiveTarget(event.target as Element, event.currentTarget)) return;
                    setSelectedOptionId(option.id); setAnswering();
                  }}
                  className={cn(
                    "w-full text-left rounded-lg border p-3 transition-colors flex items-start gap-3 text-body-sm text-foreground",
                    isSelected ? "border-primary bg-primary/10" : "border-border/70 hover:border-primary/40 hover:bg-muted/40",
                  )}
                >
                  <button id={`${optionIdPrefix}-${index}-letter`} type="button" role="radio" aria-checked={isSelected} aria-labelledby={`${optionIdPrefix}-${index}-letter ${optionIdPrefix}-${index}`} disabled={isEvaluated || isSubmitting || Boolean(reveal)} onClick={() => { setSelectedOptionId(option.id); setAnswering(); }} className="-m-2 flex size-10 shrink-0 items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    <span className={cn("flex size-6 items-center justify-center rounded-md font-mono text-body-sm font-bold", isSelected ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{optionLetters[index] ?? String(index + 1)}</span>
                  </button>
                  <div id={`${optionIdPrefix}-${index}`} className="min-w-0 flex-1 pt-0.5 leading-snug"><ArticleMarkdownScope id={`option:${option.id}`}><InteractiveDocumentArticleLocation optionId={option.id}><MarkdownRenderer content={option.text} density="compact" /></InteractiveDocumentArticleLocation></ArticleMarkdownScope></div>
                </div>
              );
            })}
          </div>
        ) : null}

        {formativeCheck.checkKind === "short_answer" ? (
          <div className="space-y-2">
            <label htmlFor={`formative-text-${locator.blockId}`} className="text-body-sm font-semibold text-foreground">{tFormative("shortAnswer")}</label>
            <Textarea
              id={`formative-text-${locator.blockId}`}
              value={textValue}
              maxLength={2000}
              disabled={isEvaluated || isSubmitting || Boolean(reveal)}
              onChange={(event) => { setTextValue(event.target.value); setAnswering(); }}
              placeholder={tFormative("shortPlaceholder")}
              className="min-h-20"
            />
          </div>
        ) : null}

        {formativeCheck.checkKind === "numeric_answer" ? (
          <div className="space-y-2">
            <label htmlFor={`formative-numeric-${locator.blockId}`} className="text-body-sm font-semibold text-foreground">{tFormative("numericAnswer")}</label>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                id={`formative-numeric-${locator.blockId}`}
                value={numericValue}
                maxLength={200}
                disabled={isEvaluated || isSubmitting || Boolean(reveal)}
                onChange={(event) => { setNumericValue(event.target.value); setAnswering(); }}
                inputMode="decimal"
                placeholder={tFormative("numericPlaceholder")}
                className="min-w-[140px] flex-1"
              />
              {formativeCheck.unit ? <span className="text-body-sm text-muted-foreground">{formativeCheck.unit}</span> : null}
            </div>
          </div>
        ) : null}

        {formativeCheck.checkKind === "conceptual_explanation" ? (
          <div className="space-y-2">
            <label htmlFor={`formative-conceptual-${locator.blockId}`} className="text-body-sm font-semibold text-foreground">{tFormative("yourExplanation")}</label>
            <Textarea
              id={`formative-conceptual-${locator.blockId}`}
              value={conceptualValue}
              maxLength={6000}
              disabled={isEvaluated || isSubmitting || Boolean(reveal)}
              onChange={(event) => { setConceptualValue(event.target.value); setAnswering(); }}
              placeholder={tFormative("explanationPlaceholder")}
              className="min-h-28"
            />
          </div>
        ) : null}

      {result ? (
        <div role="status" aria-live="polite" className={cn("space-y-2 rounded-lg border p-3.5 text-body-sm", verdictClasses[result.verdict])}>
          <p className="font-semibold">{tFormative("result", { verdict: tFormative(result.verdict) })}</p>
          <p className="leading-relaxed">{result.feedback}</p>
          {criteriaSummary ? <p className="text-body-xs">{criteriaSummary}</p> : null}
        </div>
      ) : null}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {!isLegacy && !isEvaluated ? (
            <Button
              type="submit"
              size="sm"
              disabled={isSubmitting || isEvaluated || !getLearnerResponse()}
              className={cn(
                "gap-1.5 text-body-sm transition-all",
                !getLearnerResponse() && !isEvaluated
                  ? "bg-muted text-muted-foreground hover:bg-muted hover:text-muted-foreground opacity-60 cursor-not-allowed border border-border/70"
                  : "bg-primary text-primary-foreground",
              )}
            >
              <span className="grid grid-cols-1">
                <span className={cn("col-start-1 row-start-1 inline-flex items-center gap-1.5 transition-opacity duration-[160ms] ease-[var(--ease-out)]", isSubmitting ? "opacity-0" : "opacity-100")}>
                  <CheckCircle2 className="size-3.5" aria-hidden />{tFormative("checkAnswer")}
                </span>
                <span aria-hidden={!isSubmitting} className={cn("col-start-1 row-start-1 inline-flex items-center gap-1.5 transition-opacity duration-[160ms] ease-[var(--ease-out)]", isSubmitting ? "opacity-100" : "opacity-0")}>
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />{tFormative("checking")}
                </span>
              </span>
            </Button>
          ) : null}

          {isLegacy || result?.revealAllowed ? (
            <Button type="button" variant="outline" size="sm" disabled={isRevealing} onClick={() => void revealAnswer()} className="gap-1.5 text-body-sm" aria-expanded={Boolean(reveal)}>
              <span className="grid grid-cols-1">
                <span aria-hidden={Boolean(reveal) || isRevealing} className={cn("col-start-1 row-start-1 inline-flex items-center gap-1.5 transition-opacity duration-[160ms] ease-[var(--ease-out)]", !reveal && !isRevealing ? "opacity-100" : "opacity-0")}>
                  <ChevronDown className="size-3.5" aria-hidden />{tFormative("revealSolution")}
                </span>
                <span aria-hidden={!isRevealing} className={cn("col-start-1 row-start-1 inline-flex items-center gap-1.5 transition-opacity duration-[160ms] ease-[var(--ease-out)]", isRevealing ? "opacity-100" : "opacity-0")}>
                  <Loader2 className="size-3.5 animate-spin" aria-hidden />{tFormative("openingSolution")}
                </span>
                <span aria-hidden={!reveal} className={cn("col-start-1 row-start-1 inline-flex items-center gap-1.5 transition-opacity duration-[160ms] ease-[var(--ease-out)]", reveal ? "opacity-100" : "opacity-0")}>
                  <ChevronUp className="size-3.5" aria-hidden />{tFormative("hideSolution")}
                </span>
              </span>
            </Button>
          ) : null}

          {result?.canRetry ? (
            <Button type="button" variant="ghost" size="sm" disabled={isRevealing} onClick={retry} className="gap-1.5 text-body-sm">
              <RotateCcw className="size-3.5" />
              {tFormative("retry")}
            </Button>
          ) : null}
        </div>
      </form>

      {error ? <p role="alert" className="rounded-lg border border-status-error/40 bg-status-error/10 px-3 py-2 text-body-sm text-status-error">{error}</p> : null}



      {result && hints.length > 0 && hintIndex < hints.length ? (
        <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3.5">
          {hintIndex > 0 ? <p className="text-body-sm text-foreground">{hints[hintIndex - 1]}</p> : null}
          <Button type="button" variant="outline" size="sm" onClick={() => setHintIndex((current) => Math.min(current + 1, hints.length))} className="gap-1.5 text-body-sm">
            <BookOpenCheck className="size-3.5" />
            {hintIndex === 0 ? tFormative("showHint") : tFormative("nextHint")}
          </Button>
        </div>
      ) : result && hintIndex > 0 && hints.length > 0 ? (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-3.5 text-body-sm text-foreground">
          <p>{hints[hintIndex - 1]}</p>
        </div>
      ) : null}

      {reveal ? <ProductFormativeReveal reveal={reveal} /> : null}
      </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export interface ProductLearningTimeBadgeProps {
  timeEstimate: PublicLearningTimeEstimate;
  className?: string;
}

export function ProductLearningTimeBadge({
  timeEstimate,
  className,
}: ProductLearningTimeBadgeProps) {
  const tTime = useTranslations("learning.studyTime");
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-2 text-body-xs",
        className,
      )}
      aria-label={tTime("section")}
    >
      <div className="flex items-center gap-1 font-semibold text-foreground">
        <Clock className="size-3.5 text-primary" />
        <span>{tTime("total", { count: timeEstimate.totalMinutes })}</span>
      </div>
      <span className="text-border">·</span>
      <div className="flex items-center gap-1 text-muted-foreground">
        <span>{tTime("reading", { count: timeEstimate.readingMinutes })}</span>
      </div>
      {timeEstimate.examplesMinutes > 0 ? (
        <>
          <span className="text-border">·</span>
          <div className="flex items-center gap-1 text-muted-foreground">
            <BookOpen className="size-3" />
            <span>{tTime("examples", { count: timeEstimate.examplesMinutes })}</span>
          </div>
        </>
      ) : null}
      {timeEstimate.practiceMinutes > 0 ? (
        <>
          <span className="text-border">·</span>
          <div className="flex items-center gap-1 text-muted-foreground">
            <Brain className="size-3" />
            <span>{tTime("practice", { count: timeEstimate.practiceMinutes })}</span>
          </div>
        </>
      ) : null}
    </div>
  );
}
