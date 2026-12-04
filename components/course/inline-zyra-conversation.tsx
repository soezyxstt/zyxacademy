"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@ui-sdk/react/button";
import { Textarea } from "@ui-sdk/react/textarea";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { ChevronDown, Loader2, RotateCcw, ArrowUp, Square, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { AiMessageRenderer } from "@/components/course/ai-message-renderer";
import { MathText } from "@/components/course/math-text";
import { useStudentExperience } from "@/components/student-experience-provider";
import { pythonReply } from "@/lib/coding/python-reply";
import { resolveInlineCodingIntent } from "@/lib/coding/inline-intent";
import { cn } from "@/lib/utils";
import type { PlaygroundBridge } from "@/components/coding/playground-bridge";
import { useAppLocale, useTranslations } from "@/lib/i18n/client";
import { consumeZyraStream, type ZyraSource } from "@/lib/zyra/stream-consumer";
import { CanvasSpecSchema, type CanvasSpec } from "@/lib/zyra/canvas";
import type { AssessmentUiSpec } from "@/lib/assessment-ui-sdk";
import type { AiRetryDisposition } from "@/lib/ai/retry-disposition";
import type { codingHelpRequestSchema } from "@/lib/coding/http-contracts";
import type { z } from "zod";

export function createInlineUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

type CodingContext = z.infer<typeof codingHelpRequestSchema>;
type CodeCapture = ReturnType<PlaygroundBridge["capture"]>;
/** No question opens the local composer without starting a paid request. */
export type InlineZyraRequest = { id: string; question?: string; intent?: CodingContext["intent"]; quote?: InlineZyraQuote };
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
  pendingCode?: { code: string; apply: CodeCapture["apply"]; replacing?: boolean };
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
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  onClose?: () => void;
  captureCode?: () => CodeCapture | null;
}

export function InlineZyraConversation(props: InlineZyraConversationProps) {
  return <InlineZyraConversationContent key={JSON.stringify([props.courseId, props.scopeKey])} {...props} />;
}

function InlineZyraConversationContent({ courseId, quote, codingContext, initialRequest, presets = [], disabled = false, open: controlledOpen, defaultOpen = true, onOpenChange, onClose, captureCode }: InlineZyraConversationProps) {
  const t = useTranslations("studentCourse.inlineZyra");
  const { locale } = useAppLocale();
  const pathname = usePathname();
  const experience = useStudentExperience();
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const open = controlledOpen ?? localOpen;
  const setOpen = useCallback((value: boolean) => { setLocalOpen(value); onOpenChange?.(value); }, [onOpenChange]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [historyWarning, setHistoryWarning] = useState(false);
  const [retry, setRetry] = useState<RequestSnapshot | null>(null);
  const [retryDisposition, setRetryDisposition] = useState<AiRetryDisposition>();
  const composer = useRef<HTMLTextAreaElement>(null);
  const focusFrame = useRef<number | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const active = useRef<AbortController | null>(null);
  const sessionId = useRef<string | null>(null);
  const conversationId = useRef<string | null>(null);
  const startedRequest = useRef<string | null>(null);
  const latestRequestId = useRef(initialRequest?.id);
  latestRequestId.current = initialRequest?.id;
  const sourceKey = JSON.stringify(codingContext ? { ...codingContext, intent: undefined } : quote ? { ...quote, intent: undefined } : null);
  const latest = useRef({ courseId, codingContext, quote, sourceKey, pathname, locale, disabled, captureCode });
  latest.current = { courseId, codingContext, quote, sourceKey, pathname, locale, disabled, captureCode };

  useEffect(() => () => {
    active.current?.abort(); active.current = null;
    if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
  }, []);

  const focusComposer = useCallback(() => {
    if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
    focusFrame.current = requestAnimationFrame(() => {
      focusFrame.current = null;
      composer.current?.scrollIntoView({ block: "nearest" });
      composer.current?.focus({ preventScroll: true });
    });
  }, []);

  const stop = useCallback(() => {
    // Dismiss a queued selection too, so closing cannot start another request.
    if (latestRequestId.current) startedRequest.current = latestRequestId.current;
    if (focusFrame.current !== null) { cancelAnimationFrame(focusFrame.current); focusFrame.current = null; }
    if (!active.current) return;
    active.current.abort(); active.current = null;
    setBusy(false); setStatus(t("stopped"));
  }, [t]);

  useEffect(() => { if (!open && active.current) stop(); }, [open, stop]);

  const changeOpen = (value: boolean) => {
    if (!value) { close(); return; }
    setOpen(true);
    focusComposer();
  };

  const close = () => {
    stop(); setOpen(false);
    if (onClose) onClose();
    else trigger.current?.focus({ preventScroll: true });
  };

  const run = useCallback(async (snapshot: RequestSnapshot) => {
    if (active.current || latest.current.disabled) return;
    const controller = new AbortController();
    active.current = controller;
    const current = () => active.current === controller && !controller.signal.aborted;
    setOpen(true); setBusy(true); setError(""); setRetry(null); setRetryDisposition(undefined); setStatus(""); setHistoryWarning(false);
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
        if ([400, 401, 403, 429].includes(response.status)) retryable = false;
        throw new Error(response.status === 401 ? t("signIn") : response.status === 403 ? t("accessDenied") : response.status === 429 ? t("limit") : response.status === 400 ? t("failedFinal") : t("failed"));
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
          case "data-error": {
            failed = true;
            const disposition = part.data.retryDisposition;
            retryable = part.data.retryable !== false && (!disposition || disposition === "same_request" || disposition === "new_request");
            setRetryDisposition(disposition);
            setError(t(part.data.code === "limit" ? "limit"
              : part.data.code === "context_changed" ? "contextChanged"
              : disposition === "same_request" ? "pending"
              : disposition === "new_request" ? "failedNew"
              : disposition === "unavailable" ? "unavailable"
              : disposition === "uncertain" ? "uncertain"
              : retryable ? "failed" : "failedFinal"));
            break;
          }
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
        // An automatically chosen generation path never writes to the editor.
        update({ answer: result.explanation, codeStatus: result.code ? undefined : t("codeInvalid"),
          pendingCode: result.code ? { code: result.code, apply: snapshot.applyCode } : undefined });
      }
    } catch (cause) {
      if (current()) {
        setError(cause instanceof Error && [t("signIn"), t("accessDenied"), t("limit"), t("failedFinal")].includes(cause.message) ? cause.message : t("failed"));
        setRetry(retryable ? snapshot : null);
      }
    } finally {
      if (current()) { setBusy(false); setStatus(""); active.current = null; }
    }
  }, [experience.mode, setOpen, t]);

  const ask = useCallback((request: InlineZyraRequest) => {
    if (active.current || latest.current.disabled || !request.question?.trim()) return;
    const source = latest.current;
    const capture = source.codingContext?.kind === "playground" ? source.captureCode?.() : undefined;
    const context = capture?.context ?? source.codingContext;
    const intent = resolveInlineCodingIntent({ context, question: request.question, intent: request.intent });
    const coding = context && intent ? { ...context, intent } as CodingContext : undefined;
    const turnQuote = request.quote ?? source.quote;
    const turn: Turn = { id: request.id, question: request.question.trim().slice(0, 4000), answer: "", sources: [],
      sourceKey: JSON.stringify(context ? { ...context, intent: undefined } : turnQuote ? { ...turnQuote, intent: undefined } : null), quote: turnQuote };
    conversationId.current ??= createInlineUuid();
    void run({ turn, applyCode: intent === "generate" ? capture?.apply : undefined, body: {
      courseId: source.courseId, question: turn.question, sessionId: sessionId.current,
      requestId: request.id, inlineConversationId: conversationId.current, pathname: source.pathname, responseLanguage: source.locale,
      selectionContext: turn.quote, codingContext: coding,
    } });
    setQuestion("");
  }, [run]);

  useEffect(() => {
    if (!initialRequest || controlledOpen === false || startedRequest.current === initialRequest.id || disabled || (initialRequest.question && busy)) return;
    // Scheduling avoids issuing a duplicate paid request during StrictMode replay.
    const timer = setTimeout(() => {
      if (startedRequest.current === initialRequest.id || (initialRequest.question && active.current)) return;
      startedRequest.current = initialRequest.id;
      setOpen(true);
      if (initialRequest.question?.trim()) ask(initialRequest);
      else focusComposer();
    }, 0);
    return () => clearTimeout(timer);
  }, [initialRequest, controlledOpen, ask, disabled, busy, focusComposer, setOpen]);

  const submit = () => { if (question.trim()) ask({ id: createInlineUuid(), question }); };

  return <section data-inline-zyra="" aria-label={t("region")} className={cn("min-w-0 max-w-full", open && "border-l-2 border-primary/50 bg-muted/20 py-2 pl-3 pr-2 sm:pl-4 sm:pr-3")}>
    <Collapsible open={open} onOpenChange={changeOpen}>
      <div className="flex min-w-0 items-center gap-2">
        <CollapsibleTrigger ref={trigger} data-inline-zyra-toggle="" aria-label={open ? t("collapse") : t("open")} disabled={disabled && !open}
          className="group inline-flex min-h-9 min-w-0 items-center gap-1.5 rounded-sm text-left text-body-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring">
          <ChevronDown className={cn("size-3.5 shrink-0 transition-transform motion-reduce:transition-none", !open && "-rotate-90")} aria-hidden />
          {open ? "Zyra" : t("open")}
        </CollapsibleTrigger>
        {open ? <Button aria-label={t("close")} title={t("close")} className={buttonVariants({ variant: "ghost", size: "icon-lg", className: "ml-auto text-muted-foreground" })} onClick={close}><X className="size-4" aria-hidden /></Button> : null}
      </div>
      <CollapsiblePanel keepMounted className="min-w-0 space-y-3 pt-1">
        <div className="min-w-0 space-y-5" aria-live="off">
          {turns.map((turn, index) => <div key={turn.id} data-inline-zyra-turn={turn.id} className="min-w-0 space-y-2">
            {turn.quote && turn.quote.snippet !== turns[index - 1]?.quote?.snippet ? <blockquote className="break-words border-l-2 border-border pl-2.5 text-body-sm text-muted-foreground"><MathText>{turn.quote.snippet}</MathText></blockquote> : null}
            <p className="break-words text-body-sm font-semibold"><MathText>{turn.question}</MathText></p>
            <AiMessageRenderer content={turn.answer} uiSpec={turn.uiSpec} canvasSpec={turn.canvasSpec} courseId={courseId} />
            {turn.codeStatus ? <p role="status" className="text-body-xs text-muted-foreground">{turn.codeStatus}</p> : null}
            {turn.pendingCode ? <div className="space-y-2"><Collapsible>
              <CollapsibleTrigger className="min-h-9 text-body-xs font-semibold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">{t("reviewCode")}</CollapsibleTrigger>
              <CollapsiblePanel><pre className="max-h-72 overflow-auto rounded-md bg-muted p-3 text-code"><code>{turn.pendingCode.code}</code></pre></CollapsiblePanel>
            </Collapsible><Button className={buttonVariants({ variant: "outline", size: "sm", className: "scroll-mb-24 md:scroll-mb-4" })} disabled={busy || disabled} onClick={() => {
              const proposal = turn.pendingCode!;
              const result = proposal.apply(proposal.code);
              // If the editor moved, the next explicit click checks a fresh
              // snapshot again instead of blindly forcing an overwrite.
              const fresh = result === "changed" ? latest.current.captureCode?.() : undefined;
              const appliedContext = result === "applied" ? latest.current.captureCode?.()?.context : undefined;
              setTurns(previous => previous.map(item => item.id === turn.id ? { ...item,
                pendingCode: fresh ? { code: proposal.code, apply: fresh.apply, replacing: true } : undefined,
                ...(appliedContext ? { sourceKey: JSON.stringify({ ...appliedContext, intent: undefined }) } : {}),
                codeStatus: t(result === "applied" ? "codeApplied" : fresh ? "codeChanged" : result === "invalid" ? "codeInvalid" : "codeInactive"),
              } : item));
            }}>{t(turn.pendingCode.replacing ? "replaceCode" : "applyCode")}</Button></div> : null}
            {turn.sources.length ? <nav aria-label={t("sources")} className="flex flex-wrap gap-x-3 gap-y-1">
              {turn.sources.filter(source => /^\/courses\//.test(source.href)).map((source, index) => <a key={`${source.id}-${index}`} href={source.href} className="text-body-xs text-primary underline underline-offset-4">{source.label || t("source")}</a>)}
            </nav> : null}
          </div>)}
        </div>
        {turns.length > 0 && turns.at(-1)?.sourceKey !== sourceKey ? <p role="status" className="text-body-xs text-muted-foreground">{t("sourceChanged")}</p> : null}
        {busy ? <p role="status" className="flex items-center gap-2 text-body-xs text-muted-foreground"><Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />{status || t("loading")}</p> : status ? <p role="status" className="text-body-xs text-muted-foreground">{status}</p> : null}
        {error ? <div role="alert" className="flex flex-wrap items-center gap-2 text-body-sm text-destructive"><span>{error}</span>{retry ? <Button className={buttonVariants({ variant: "outline", size: "sm" })} disabled={busy || disabled} onClick={() => run(retryDisposition === "new_request"
          ? { ...retry, body: { ...retry.body, requestId: createInlineUuid() } }
          : retry)}><RotateCcw className="size-3.5" aria-hidden />{t(retryDisposition === "new_request" ? "sendAgain" : retryDisposition === "same_request" ? "checkAgain" : "retry")}</Button> : null}</div> : null}
        {historyWarning ? <p role="status" className="text-body-xs text-muted-foreground">{t("historyWarning")}</p> : null}
        {quote && turns.at(-1)?.quote?.snippet !== quote.snippet ? <blockquote className="break-words border-l-2 border-border pl-2.5 text-body-sm text-muted-foreground"><MathText>{quote.snippet}</MathText></blockquote> : null}
        {!turns.length && presets.length ? <div className="flex flex-wrap gap-x-3 gap-y-0.5" role="group" aria-label={t("presets")}>
          {presets.map(preset => <Button key={preset.id} className={buttonVariants({ variant: "ghost", size: "sm", className: "min-h-9 whitespace-normal px-0 text-primary hover:bg-transparent hover:underline" })} disabled={busy || disabled || preset.disabled} onClick={() => ask({ id: createInlineUuid(), question: preset.question, intent: preset.intent })}>{preset.icon}{preset.label}</Button>)}
        </div> : null}
        <form onSubmit={event => { event.preventDefault(); submit(); }} className="flex min-w-0 items-end gap-2 border-t border-border/70 pt-2">
          <Textarea ref={composer} aria-label={t("question")} placeholder={t("placeholder")} rows={1} autoResize submitShortcut="enter" value={question} onValueChange={setQuestion} maxLength={4000} disabled={disabled}
            onKeyDown={event => { if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); event.stopPropagation(); close(); } }}
            className="min-h-10 max-h-40 min-w-0 flex-1 scroll-mb-24 resize-none rounded-sm bg-transparent px-1 py-2 text-body-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:scroll-mb-4" />
          {busy ? <Button aria-label={t("stop")} title={t("stop")} className={buttonVariants({ variant: "ghost", size: "icon-lg" })} onClick={stop}><Square className="size-4" aria-hidden /></Button> : <Button type="submit" aria-label={t("send")} title={t("send")} disabled={disabled || !question.trim()} className={buttonVariants({ variant: "ghost", size: "icon-lg", className: "text-primary" })}><ArrowUp className="size-4" aria-hidden /></Button>}
        </form>
      </CollapsiblePanel>
    </Collapsible>
  </section>;
}
