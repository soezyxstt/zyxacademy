"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@ui-sdk/react/button";
import { Textarea } from "@ui-sdk/react/textarea";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { ChevronDown, Loader2, RotateCcw, Send, Square, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { AiMessageRenderer } from "@/components/course/ai-message-renderer";
import { MathText } from "@/components/course/math-text";
import { useStudentExperience } from "@/components/student-experience-provider";
import { pythonReply } from "@/lib/coding/python-reply";
import type { PlaygroundBridge } from "@/components/coding/playground-bridge";
import { useAppLocale, useTranslations } from "@/lib/i18n/client";
import { consumeZyraStream, type ZyraSource } from "@/lib/zyra/stream-consumer";
import { CanvasSpecSchema, type CanvasSpec } from "@/lib/zyra/canvas";
import type { AssessmentUiSpec } from "@/lib/assessment-ui-sdk";
import type { codingHelpRequestSchema } from "@/lib/coding/http-contracts";
import type { z } from "zod";

type CodingContext = z.infer<typeof codingHelpRequestSchema>;
type CodeCapture = ReturnType<PlaygroundBridge["capture"]>;
export type InlineZyraRequest = { id: string; question: string; intent?: CodingContext["intent"]; quote?: InlineZyraQuote };
export type InlineZyraQuote = {
  snippet: string;
  chapterTitle?: string;
  sectionTitle?: string;
  surroundingText?: string;
  blockType?: string;
  intent?: string;
};
export type InlineZyraPreset = { id: string; label: string; question: string; intent?: CodingContext["intent"]; icon?: ReactNode; disabled?: boolean };
type Turn = {
  id: string;
  question: string;
  answer: string;
  uiSpec?: AssessmentUiSpec | null;
  canvasSpec?: CanvasSpec | null;
  sources: ZyraSource[];
  sourceKey: string;
  quote?: InlineZyraQuote;
  codeStatus?: string;
  pendingCode?: { code: string; apply: CodeCapture["apply"] };
};
type RequestSnapshot = {
  turn: Turn;
  applyCode?: CodeCapture["apply"];
  body: {
    courseId: string;
    question: string;
    sessionId: string | null;
    requestId: string;
    inlineConversationId: string;
    pathname: string | null;
    responseLanguage: "id" | "en";
    selectionContext?: InlineZyraQuote;
    codingContext?: CodingContext;
  };
};

export interface InlineZyraConversationProps {
  courseId: string;
  /** Includes the account and source version; changing it drops private conversation state. */
  scopeKey: string;
  quote?: InlineZyraQuote;
  codingContext?: CodingContext;
  initialRequest?: InlineZyraRequest | null;
  presets?: readonly InlineZyraPreset[];
  disabled?: boolean;
  onClose?: () => void;
  captureCode?: () => CodeCapture | null;
}

export function InlineZyraConversation(props: InlineZyraConversationProps) {
  return <InlineZyraConversationContent key={JSON.stringify([props.courseId, props.scopeKey])} {...props} />;
}

function InlineZyraConversationContent({ courseId, quote, codingContext, initialRequest, presets = [], disabled = false, onClose, captureCode }: InlineZyraConversationProps) {
  const t = useTranslations("studentCourse.inlineZyra");
  const { locale } = useAppLocale();
  const pathname = usePathname();
  const experience = useStudentExperience();
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [historyWarning, setHistoryWarning] = useState(false);
  const [retry, setRetry] = useState<RequestSnapshot | null>(null);
  const [mode, setMode] = useState("tutor");
  const active = useRef<AbortController | null>(null);
  const sessionId = useRef<string | null>(null);
  const conversationId = useRef<string | null>(null);
  const startedRequest = useRef<string | null>(null);
  const sourceKey = JSON.stringify(codingContext ?? quote ?? null);
  const latest = useRef({ courseId, codingContext, quote, sourceKey, pathname, locale, disabled, captureCode });
  latest.current = { courseId, codingContext, quote, sourceKey, pathname, locale, disabled, captureCode };

  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);

  const run = useCallback(async (snapshot: RequestSnapshot) => {
    if (active.current || latest.current.disabled) return;
    const controller = new AbortController();
    active.current = controller;
    const current = () => active.current === controller && !controller.signal.aborted;
    setOpen(true); setBusy(true); setError(""); setRetry(null); setStatus(""); setHistoryWarning(false);
    setTurns(previous => [...previous.filter(turn => turn.id !== snapshot.turn.id), snapshot.turn]);
    let answer = "";
    let canvasSpec: CanvasSpec | null = null;
    let uiSpec: AssessmentUiSpec | null = null;
    let sources: ZyraSource[] = [];
    let complete = false;
    let persisted = false;
    let failed = false;
    let retryable = true;
    const update = (patch: Partial<Turn>) => {
      if (current()) setTurns(previous => previous.map(turn => turn.id === snapshot.turn.id ? { ...turn, ...patch } : turn));
    };
    try {
      if (experience.mode === "demo") {
        update({ answer: t("demoAnswer") });
        return;
      }
      const response = await fetch("/api/zyra/chat", {
        method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify(snapshot.body),
      });
      if (!response.ok || !response.body) {
        // Do not expose raw service errors or internal enum codes in the reader.
        throw new Error(response.status === 401 ? t("signIn") : response.status === 403 ? t("accessDenied") : response.status === 429 ? t("limit") : t("failed"));
      }
      for await (const part of consumeZyraStream(response.body, controller.signal)) {
        if (!current()) break;
        switch (part.type) {
          case "text-delta": answer += part.textDelta; update({ answer: snapshot.applyCode ? pythonReply(answer).explanation : answer }); break;
          case "chunk": answer += part.text; update({ answer: snapshot.applyCode ? pythonReply(answer).explanation : answer }); break;
          case "text-replace": answer = part.text; update({ answer: snapshot.applyCode ? pythonReply(answer).explanation : answer }); break;
          case "data-session": sessionId.current = part.sessionId; snapshot.body.sessionId = part.sessionId; break;
          case "data-canvas": {
            const parsed = CanvasSpecSchema.safeParse(part.canvasSpec);
            if (parsed.success) { canvasSpec = parsed.data; update({ canvasSpec }); }
            break;
          }
          case "data-ui": uiSpec = part.uiSpec; update({ uiSpec }); break;
          case "data-sources": sources = part.sources; update({ sources }); break;
          case "data-work-step": setStatus(part.data.status === "running" ? part.data.label : ""); break;
          case "data-history": persisted = part.saved; if (!part.saved && !failed) setHistoryWarning(true); break;
          case "data-error": failed = true; retryable = part.data.retryable !== false; setError(t(part.data.code === "limit" ? "limit" : retryable ? "failed" : "contextChanged")); break;
          case "done": complete = true; break;
        }
      }
      if (!current()) return;
      if ((!complete && !persisted) || failed) {
        if (!failed) setError(t("interrupted"));
        setRetry(retryable ? snapshot : null);
        return;
      }
      if (snapshot.applyCode) {
        const result = pythonReply(answer);
        const applied = result.code ? snapshot.applyCode(result.code) : "invalid";
        update({ answer: result.explanation, codeStatus: t(applied === "applied" ? "codeApplied" : applied === "changed" ? "codeChanged" : applied === "inactive" ? "codeInactive" : "codeInvalid"),
          pendingCode: applied === "changed" && result.code ? { code: result.code, apply: snapshot.applyCode } : undefined });
      }
    } catch (cause) {
      if (current()) {
        setError(cause instanceof Error && [t("signIn"), t("accessDenied"), t("limit")].includes(cause.message) ? cause.message : t("failed"));
        setRetry(snapshot);
      }
    } finally {
      if (current()) { setBusy(false); setStatus(""); active.current = null; }
    }
  }, [experience.mode, t]);

  const ask = useCallback((request: InlineZyraRequest) => {
    if (active.current || latest.current.disabled || !request.question.trim()) return;
    const source = latest.current;
    const generation = request.intent === "generate" && source.codingContext?.kind === "playground" ? source.captureCode?.() : undefined;
    if (request.intent === "generate" && !generation) { setError(t("codeInactive")); return; }
    const coding = generation ? { ...generation.context, intent: "generate" as const } : source.codingContext ? { ...source.codingContext, intent: request.intent ?? source.codingContext.intent } as CodingContext : undefined;
    const turn: Turn = { id: request.id, question: request.question.trim().slice(0, 4000), answer: "", sources: [], sourceKey: source.sourceKey, quote: request.quote ?? source.quote };
    conversationId.current ??= crypto.randomUUID();
    void run({ turn, applyCode: generation?.apply, body: {
      courseId: source.courseId, question: turn.question, sessionId: sessionId.current,
      requestId: request.id, inlineConversationId: conversationId.current, pathname: source.pathname, responseLanguage: source.locale,
      selectionContext: turn.quote, codingContext: coding,
    } });
    setQuestion("");
  }, [run, t]);

  useEffect(() => {
    if (!initialRequest || startedRequest.current === initialRequest.id || disabled || busy) return;
    // Scheduling avoids issuing a duplicate paid request during StrictMode replay.
    const timer = setTimeout(() => {
      if (startedRequest.current === initialRequest.id || active.current) return;
      startedRequest.current = initialRequest.id;
      ask(initialRequest);
    }, 0);
    return () => clearTimeout(timer);
  }, [initialRequest, ask, disabled, busy]);

  const stop = () => {
    active.current?.abort(); active.current = null;
    setBusy(false); setStatus(t("stopped"));
  };
  const submit = () => { if (question.trim()) ask({ id: crypto.randomUUID(), question, intent: codingContext?.kind === "playground" ? mode === "python" ? "review" : "hint" : undefined }); };

  return <section data-inline-zyra="" aria-label={t("region")} className="min-w-0 max-w-full border-y border-border py-3">
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="flex min-w-0 items-center gap-2">
        <CollapsibleTrigger className="group flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left font-heading text-body-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring">
          <ChevronDown className="size-4 shrink-0 transition-transform group-data-[state=closed]:-rotate-90 motion-reduce:transition-none" aria-hidden />
          Zyra
          {turns.length > 0 && !open ? <span className="truncate font-sans text-body-xs font-normal text-muted-foreground">{turns.at(-1)?.question}</span> : null}
        </CollapsibleTrigger>
        {onClose ? <Button aria-label={t("close")} title={t("close")} className={buttonVariants({ variant: "ghost", size: "icon-lg" })} onClick={onClose}><X className="size-4" aria-hidden /></Button> : null}
      </div>
      <CollapsiblePanel keepMounted className="min-w-0 space-y-3 pt-2">
        {quote ? <blockquote className="border-l-2 border-primary/50 pl-3 text-body-sm text-muted-foreground"><MathText>{quote.snippet}</MathText></blockquote> : null}
        <div className="min-w-0 space-y-5" aria-live="off">
          {turns.map(turn => <div key={turn.id} data-inline-zyra-turn={turn.id} className="min-w-0 space-y-2">
            {turn.quote && turn.quote.snippet !== quote?.snippet ? <blockquote className="border-l-2 border-primary/50 pl-3 text-body-sm text-muted-foreground"><MathText>{turn.quote.snippet}</MathText></blockquote> : null}
            <p className="break-words text-body-sm font-semibold"><MathText>{turn.question}</MathText></p>
            <AiMessageRenderer content={turn.answer} uiSpec={turn.uiSpec} canvasSpec={turn.canvasSpec} courseId={courseId} />
            {turn.codeStatus ? <p role="status" className="text-body-xs text-muted-foreground">{turn.codeStatus}</p> : null}
            {turn.pendingCode ? <div className="space-y-2"><Collapsible>
              <CollapsibleTrigger className="min-h-9 text-body-xs font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">{t("reviewCode")}</CollapsibleTrigger>
              <CollapsiblePanel><pre className="max-h-72 overflow-auto rounded-md bg-muted p-3 text-code"><code>{turn.pendingCode.code}</code></pre></CollapsiblePanel>
            </Collapsible><Button className={buttonVariants({ variant: "outline", size: "sm" })} disabled={busy || disabled} onClick={() => {
              const result = turn.pendingCode!.apply(turn.pendingCode!.code, true);
              setTurns(previous => previous.map(item => item.id === turn.id ? { ...item, pendingCode: undefined, codeStatus: t(result === "applied" ? "codeApplied" : "codeInactive") } : item));
            }}>{t("applyCode")}</Button></div> : null}
            {turn.sources.length ? <nav aria-label={t("sources")} className="flex flex-wrap gap-x-3 gap-y-1">
              {turn.sources.filter(source => /^\/courses\//.test(source.href)).map((source, index) => <a key={`${source.id}-${index}`} href={source.href} className="text-body-xs text-primary underline underline-offset-4">{source.label || t("source")}</a>)}
            </nav> : null}
          </div>)}
        </div>
        {turns.length > 0 && turns.at(-1)?.sourceKey !== sourceKey ? <p role="status" className="text-body-xs text-muted-foreground">{t("sourceChanged")}</p> : null}
        {busy ? <p role="status" className="flex items-center gap-2 text-body-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />{status || t("loading")}</p> : status ? <p role="status" className="text-body-xs text-muted-foreground">{status}</p> : null}
        {error ? <div role="alert" className="flex flex-wrap items-center gap-2 text-body-sm text-destructive"><span>{error}</span>{retry ? <Button className={buttonVariants({ variant: "outline", size: "sm" })} disabled={busy || disabled} onClick={() => run(retry)}><RotateCcw className="size-3.5" aria-hidden />{t("retry")}</Button> : null}</div> : null}
        {historyWarning ? <p role="status" className="text-body-xs text-muted-foreground">{t("historyWarning")}</p> : null}
        {presets.length ? <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("presets")}>
          {presets.map(preset => <Button key={preset.id} className={buttonVariants({ variant: "ghost", size: "sm", className: "min-h-9 whitespace-normal" })} disabled={busy || disabled || preset.disabled} onClick={() => ask({ id: crypto.randomUUID(), question: preset.question, intent: preset.intent })}>{preset.icon}{preset.label}</Button>)}
        </div> : null}
        {captureCode ? <div className="flex flex-wrap items-center justify-between gap-2">
          <SegmentedControl aria-label={t("mode")} value={mode} onValueChange={value => { if (value === "tutor" || value === "python") setMode(value); }} disabled={busy || disabled} className="inline-flex rounded-lg bg-muted p-0.5">
            <SegmentedControlItem value="tutor" className="rounded-md px-3 py-1.5 text-body-xs data-checked:bg-background data-checked:shadow-2xs focus-visible:outline-2 focus-visible:outline-ring">Tutor</SegmentedControlItem>
            <SegmentedControlItem value="python" className="rounded-md px-3 py-1.5 text-body-xs data-checked:bg-background data-checked:shadow-2xs focus-visible:outline-2 focus-visible:outline-ring">Python</SegmentedControlItem>
          </SegmentedControl>
          {mode === "python" ? <Button className={buttonVariants({ variant: "outline", size: "sm" })} disabled={busy || disabled || !question.trim()} onClick={() => ask({ id: crypto.randomUUID(), question, intent: "generate" })}>{t("generateCode")}</Button> : null}
        </div> : null}
        <form onSubmit={event => { event.preventDefault(); submit(); }} className="flex min-w-0 items-end gap-2 rounded-lg border border-border bg-background p-2 focus-within:border-ring">
          <Textarea aria-label={t("question")} placeholder={t("placeholder")} rows={1} autoResize submitShortcut="enter" value={question} onValueChange={setQuestion} maxLength={4000} disabled={disabled} className="min-h-8 max-h-40 min-w-0 flex-1 resize-none bg-transparent px-1 py-1 text-body-sm outline-none" />
          {busy ? <Button aria-label={t("stop")} title={t("stop")} className={buttonVariants({ variant: "outline", size: "icon-lg" })} onClick={stop}><Square className="size-4" aria-hidden /></Button> : <Button type="submit" aria-label={t("send")} title={t("send")} disabled={disabled || !question.trim()} className={buttonVariants({ size: "icon-lg" })}><Send className="size-4" aria-hidden /></Button>}
        </form>
      </CollapsiblePanel>
    </Collapsible>
  </section>;
}
