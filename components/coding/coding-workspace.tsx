"use client";
import { useTranslations } from "@/lib/i18n/client";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isQueryAccountCurrent } from "@/lib/query/client";
import { ApiError, ApiResponseError, requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";
import { Play, Square, RotateCcw, ExternalLink, Loader2, CheckCircle2, AlertCircle, PanelRightClose, PanelRightOpen, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui-sdk/button";
import { Collapsible, CollapsiblePanel as CollapsibleContent, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Textarea } from "@ui-sdk/react/textarea";
import { Input } from "@ui-sdk/react/input";
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { buttonVariants } from "@/components/ui/button";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { StudentAccountBoundary, type StudentAccountState } from "@/components/student-account-boundary";
import { useStudentExperience } from "@/components/student-experience-provider";
import { prefersAppReducedMotion } from "@/components/appearance-preferences";
import type { InlineZyraRequest } from "@/components/course/inline-zyra-conversation";
import { registerPlaygroundBridge, type PlaygroundBridge } from "./playground-bridge";

const PythonEditor = dynamic(
  () => import("./python-editor").then((module) => module.PythonEditor),
  { ssr: false },
);
const CodingHelp = dynamic(
  () => import("./coding-help").then((module) => module.CodingHelp),
  { ssr: false },
);
import { useCodingDraft } from "./use-coding-draft";
import { StaticCodeBoundary } from "./article-coding";
import { createBrowserPythonRuntime, preloadPythonAssets } from "@/lib/coding/browser-runtime";
import { createRemotePythonRuntime } from "@/lib/coding/remote-runtime";
import { warmRemotePython } from "@/lib/coding/remote-warm";
import { executePython } from "@/lib/coding/runtime";
import { selectPythonRuntime } from "@/lib/coding/runtime-selection";
import { writePlaygroundHandoff } from "@/lib/coding/playground-handoff";
import { codingLocatorSchema, executionResultSchema, type CodingProblemPublic, type ExecutionResult } from "@/lib/coding/contracts";
import type { publicCodingFeedback } from "@/lib/coding/evaluation";
import { z } from "zod";
import type { codingSurfaceSchema } from "@/lib/coding/http-contracts";

type Feedback = ReturnType<typeof publicCodingFeedback>;
const publicCodingFeedbackSchema = z.object({
  problem: codingLocatorSchema,
  authority: z.enum(["browser_practice", "trusted_server"]),
  verdict: z.enum(["correct", "partial", "incorrect", "ungradable"]),
  passed: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  publicCases: z.array(z.object({
    testId: z.string(),
    passed: z.boolean(),
    execution: executionResultSchema,
  })),
});
const codingHistoryItemSchema = z.object({
  id: z.string(),
  ordinal: z.number().int().nonnegative(),
  status: z.string().optional(),
  code: z.string(),
  feedback: publicCodingFeedbackSchema.nullable(),
});
const codingHistoryResponseSchema = z.object({
  attempts: z.array(codingHistoryItemSchema),
});
const codingSubmissionResponseSchema = z.object({
  attemptId: z.string().min(1),
  ordinal: z.number().int().nonnegative(),
  feedback: publicCodingFeedbackSchema.nullable(),
});
type CodingHistoryResponse = z.infer<typeof codingHistoryResponseSchema>;
const runtimeDiagnosticLabels: Record<ExecutionResult["status"], string> = { completed: "Eksekusi selesai", syntax_error: "Periksa penulisan kode", runtime_error: "Terjadi error saat menjalankan kode", timeout: "Eksekusi melewati batas waktu", stopped: "Eksekusi dihentikan", unavailable: "Python belum tersedia. Coba lagi." };
const clampSplit = (value: number) => Math.min(75, Math.max(25, value));
const useRemoteTerminal = ["https://staging.zyxacademy.com", "https://app-staging.zyxacademy.com", "https://www.zyxacademy.com", "https://app.zyxacademy.com", "https://zyxacademy.com"].includes(process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ?? "");
const subscribeHydration = () => () => {};

export function CodingWorkspace(props: Omit<Parameters<typeof CodingWorkspaceContent>[0], "account">) {
  const experience = useStudentExperience();
  const hydrated = useSyncExternalStore(subscribeHydration, () => true, () => false);
  if (!hydrated) return null;
  return <StudentAccountBoundary>{({ data, isPending }) => {
    if (experience.mode !== "demo" && (isPending || (props.learnerId && props.learnerId !== data?.user.id))) return null;
    return <CodingWorkspaceContent
      key={JSON.stringify([experience.mode, data?.user.id ?? "preview", props.courseId, props.draftKey, props.problem?.problemId, props.problem?.version])}
      {...props} account={data}
    />;
  }}</StudentAccountBoundary>;
}
function CodingWorkspaceContent({ account, courseId, draftKey, initialCode = "", initialStdin = "", problem, surface, allowHelp = true, learnerId, playgroundLink = false, disabled = false, interactive = false, browserOnly = false }: {
  account: StudentAccountState["data"]; courseId: string; draftKey: string; initialCode?: string; initialStdin?: string; problem?: CodingProblemPublic;
  surface?: z.infer<typeof codingSurfaceSchema>; allowHelp?: boolean; learnerId?: string;
  playgroundLink?: boolean; disabled?: boolean; interactive?: boolean; browserOnly?: boolean;
}) {
  const copy = useTranslations("ui.coding");
  function executionDetail(result: ExecutionResult) {
    const detail = result.stderr.replace(/[.!]+$/, "");
    if (detail === runtimeDiagnosticLabels[result.status].replace(/[.!]+$/, "")) return "";
    if (result.status === "unavailable") {
      if (detail === "Browser ini belum mendukung input interaktif") return copy("diagnostics.interactiveUnsupported");
      if (detail === "Python belum dapat dimuat. Coba lagi") return copy("diagnostics.loadFailed");
      if (detail === "Hasil eksekusi tidak tersedia") return copy("diagnostics.resultUnavailable");
    }
    return result.stderr;
  }

  const [inlineRequest, setInlineRequest] = useState<InlineZyraRequest | null>(null);
  const helpRef = useRef<HTMLDivElement>(null);
  const openInlineHelp: NonNullable<PlaygroundBridge["openInline"]> = (question, quote) => {
    const host = helpRef.current;
    const conversation = host?.querySelector<HTMLElement>("[data-inline-zyra]");
    if (!host?.isConnected || !conversation) return false;
    setInlineRequest({ id: crypto.randomUUID(), ...(question?.trim() ? { question } : {}), ...(quote?.snippet ? { quote: {
        snippet: quote.snippet.slice(0, 3000), chapterTitle: quote.title,
        sectionTitle: quote.sectionTitle, surroundingText: quote.surroundingText,
        blockType: quote.blockType, intent: quote.intent,
      } } : {}) });
    return true;
  };
  useEffect(() => {
    if (!inlineRequest) return;
    const frame = requestAnimationFrame(() => {
      helpRef.current?.scrollIntoView({ block: "nearest", behavior: prefersAppReducedMotion() ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [inlineRequest]);
  const explainSelection = (snippet: string) => {
    openInlineHelp(copy("explainSnippet"), { snippet: snippet.slice(0, 3000), blockType: "code", intent: "step_by_step" });
  };
  const experience = useStudentExperience();
  const isDemo = experience.mode === "demo";
  const { localOnly, remote: useRemote } = selectPythonRuntime({ demo: isDemo, browserOnly, remoteAvailable: useRemoteTerminal });
  const session = account;
  const router = useRouter();
  const owner = learnerId ?? session?.user?.id;
  const helpScopeKey = JSON.stringify([owner, courseId, draftKey]);
  const draft = useCodingDraft({ courseId, localOnly, draftKey: isDemo ? `demo:${experience.baseline.find(row => row.courseId === courseId)?.revision}:${draftKey}` : draftKey, learnerId: owner, initialCode: problem?.starterCode ?? initialCode, initialStdin });
  const [phase, setPhase] = useState<"idle" | "loading" | "running">("idle");
  const [executedInput, setExecutedInput] = useState<string | null>(null);
  const [execution, setExecution] = useState<ExecutionResult | null>(null), [executedCode, setExecutedCode] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false), [feedback, setFeedback] = useState<Feedback | null>(null), [submittedCode, setSubmittedCode] = useState<string | null>(null);
  const [attemptId, setAttemptId] = useState<string | undefined>(), [ordinal, setOrdinal] = useState(0), [error, setError] = useState<"submitFailed" | "submitPending" | "handoffFailed" | null>(null);
  const queryClient = useQueryClient();
  const surfaceKey = surface ? JSON.stringify(surface) : "";
  const historyQueryKey = problem
    ? ([...queryKeys.coding.history(courseId, problem.problemId, surfaceKey, owner), problem.version] as const)
    : queryKeys.coding.history(courseId, "", surfaceKey, owner);
  const historyQuery = useQuery({
    queryKey: historyQueryKey,
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({
        courseId,
        problemId: problem!.problemId,
        version: String(problem!.version),
        ...(surfaceKey ? { surface: surfaceKey } : {}),
      });
      return requestJson(`/api/coding/submissions?${params}`, codingHistoryResponseSchema, { signal });
    },
    enabled: !localOnly && Boolean(problem && owner),
    refetchInterval: (query) =>
      query.state.data?.attempts.some((attempt) => attempt.status === "pending") ? 2000 : false,
    refetchIntervalInBackground: false,
  });
  const history = historyQuery.data?.attempts ?? [];
  const submissionMutation = useMutation({
    mutationKey: [...queryKeys.coding.submissions(courseId, problem?.problemId ?? "", owner), "submit"],
    mutationFn: async (input: {
      signal: AbortSignal;
      courseId: string;
      surface: z.infer<typeof codingSurfaceSchema>;
      requestId: string;
      problem: Pick<CodingProblemPublic, "problemId" | "version">;
      code: string;
      stdin: string;
    }) => {
      const response = await fetch("/api/coding/submissions", {
        method: "POST",
        signal: input.signal,
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          courseId: input.courseId,
          surface: input.surface,
          submission: {
            requestId: input.requestId,
            problem: input.problem,
            code: input.code,
            stdin: input.stdin,
          },
        }),
      });
      if (!response.ok) {
        const errorBody: unknown = await response.json().catch(() => null);
        const message =
          errorBody && typeof errorBody === "object" && "error" in errorBody && typeof errorBody.error === "string"
            ? errorBody.error
            : `Request failed (${response.status})`;
        throw new ApiError(response.status, message);
      }
      let rawBody: unknown;
      try {
        rawBody = await response.json();
      } catch (cause) {
        throw new ApiResponseError("The server returned invalid JSON", { cause });
      }
      const parsed = codingSubmissionResponseSchema.safeParse(rawBody);
      if (!parsed.success) {
        throw new ApiResponseError("The server returned an invalid response", { cause: parsed.error });
      }
      return { status: response.status, body: parsed.data };
    },
    onSuccess: (result, variables) => {
      if (owner && !isQueryAccountCurrent(queryClient, owner)) return;
      if (result.status !== 202) {
        queryClient.setQueryData<CodingHistoryResponse>(historyQueryKey, (previous) => {
          const items = previous?.attempts ?? [];
          const nextItem = {
            id: result.body.attemptId,
            ordinal: result.body.ordinal,
            status: result.body.feedback?.verdict === "ungradable" ? "failed" : "completed",
            code: variables.code,
            feedback: result.body.feedback,
          };
          return {
            attempts: [nextItem, ...items.filter((item) => item.id !== result.body.attemptId)].slice(0, 20),
          };
        });
      }
      void queryClient.invalidateQueries({ queryKey: historyQueryKey });
    },
    gcTime: 0,
    retry: false,
    networkMode: "always",
  });
  const active = useRef<AbortController | null>(null), submitAbort = useRef<AbortController | null>(null);
  const submittingRef = useRef(false);
  const pending = useRef<{ code: string; stdin: string; id: string } | null>(null);
  const inputId = useId();
  const [terminalOutput, setTerminalOutput] = useState("");
  const [terminalInput, setTerminalInput] = useState("");
  const [terminalHistory, setTerminalHistory] = useState<string[]>([]);
  const [waitingInput, setWaitingInput] = useState(false);
  const sendInput = useRef<((value: string) => void) | null>(null);
  const observedCode = useRef(draft.code), codeRevision = useRef(0);
  useEffect(() => {
    if (observedCode.current !== draft.code) {
      observedCode.current = draft.code;
      codeRevision.current++;
    }
  }, [draft.code]);
  function setEditorCode(code: string) {
    if (observedCode.current !== code) { observedCode.current = code; codeRevision.current++; }
    draft.setCode(code);
  }
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [mobilePane, setMobilePane] = useState<"code" | "output">("code");
  const terminalRef = useRef<HTMLDivElement>(null);
  const [split, setSplit] = useState(50);
  const splitHost = useRef<HTMLDivElement>(null);
  function dragSplit(event: ReactPointerEvent<HTMLDivElement>) {
    const handle = event.currentTarget, host = splitHost.current;
    if (!host || event.button !== 0) return;
    event.preventDefault();
    const pointerId = event.pointerId;
    try { handle.setPointerCapture(pointerId); } catch { /* Pointer capture is best effort. */ }
    const box = host.getBoundingClientRect();
    let latestSplit = clampSplit(((event.clientX - box.left) / Math.max(1, box.width)) * 100);
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointerId) return;
      const currentBox = host.getBoundingClientRect();
      latestSplit = clampSplit(((moveEvent.clientX - currentBox.left) / Math.max(1, currentBox.width)) * 100);
      host.style.setProperty("--split", `${latestSplit}%`);
    };
    const stop = (stopEvent: PointerEvent) => { if (stopEvent.pointerId !== pointerId) return; handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", stop); handle.removeEventListener("pointercancel", stop); setSplit(latestSplit); };
    handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", stop); handle.addEventListener("pointercancel", stop);
  }
  useEffect(() => {
    if (!interactive) return;
    if (useRemote) return owner ? warmRemotePython(courseId) : undefined;
    return preloadPythonAssets();
  }, [interactive, owner, courseId, useRemote]);
  useEffect(() => () => { active.current?.abort(); submitAbort.current?.abort(); }, []);
  async function run() {
    if (phase !== "idle" || submitting) return;
    const controller = new AbortController(); active.current = controller;
    const code = draft.code; setExecutedCode(code); setExecutedInput(draft.stdin); setExecution(null); setError(null);
    setTerminalOutput(""); setTerminalInput(""); setTerminalHistory([]); setWaitingInput(false);
    if (interactive) { setTerminalOpen(true); setMobilePane("output"); requestAnimationFrame(() => terminalRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" })); }
    const callbacks = interactive ? {
      output: (text: string) => setTerminalOutput((value) => (value + text).slice(0, 8000)),
      input: (send: (value: string) => void) => { sendInput.current = send; setWaitingInput(true); },
    } : undefined;
    const runtime = callbacks && useRemote ? createRemotePythonRuntime(courseId, setPhase, callbacks) : createBrowserPythonRuntime(setPhase, callbacks);
    try { setExecution(await executePython(runtime, { code, stdin: draft.stdin, limits: problem?.limits ?? { timeoutMs: 5000, maxOutputChars: 8000 }, signal: controller.signal })); }
    finally { sendInput.current = null; setWaitingInput(false); setPhase("idle"); }
  }
  async function submit() {
    if (localOnly || !problem || !surface || submitting || submittingRef.current || disabled) return;
    submittingRef.current = true;
    const controller = new AbortController(); submitAbort.current = controller;
    setSubmitting(true); setError(null);
    const code = draft.code, stdin = draft.stdin;
    if (!pending.current || pending.current.code !== code || pending.current.stdin !== stdin) pending.current = { code, stdin, id: crypto.randomUUID() };
    setSubmittedCode(code);
    try {
      const { status, body } = await submissionMutation.mutateAsync({
        signal: controller.signal,
        courseId,
        surface,
        requestId: pending.current.id,
        problem: { problemId: problem.problemId, version: problem.version },
        code,
        stdin,
      });
      if (controller.signal.aborted) return;
      if (status === 202) { setError("submitPending"); return; }
      setFeedback(body.feedback); setAttemptId(body.attemptId); setOrdinal(body.ordinal);
      if (body.feedback?.verdict !== "ungradable") pending.current = null;
    } catch { if (!controller.signal.aborted) setError("submitFailed"); }
    finally { submittingRef.current = false; if (!controller.signal.aborted) setSubmitting(false); }
  }
  function handoff() {
    const key = crypto.randomUUID();
    try {
      writePlaygroundHandoff(sessionStorage, key, { learnerId: owner ?? "", courseId, code: draft.code, stdin: draft.stdin, backHref: location.pathname + location.search });
      router.push(`/courses/${encodeURIComponent(courseId)}/playground?handoff=${key}`);
    } catch { setError("handoffFailed"); }
  }
  const help = problem && surface ? { kind: "exercise" as const, problem: { problemId: problem.problemId, version: problem.version }, code: draft.code, stdin: draft.stdin, intent: "hint" as const, surface, ...(attemptId ? { attemptId } : {}), ...(executedCode === draft.code && executedInput === draft.stdin && execution ? { execution } : {}) } : { kind: "playground" as const, code: draft.code, stdin: interactive ? terminalHistory.join("\n") : draft.stdin, execution: executedCode === draft.code && (interactive || executedInput === draft.stdin) ? execution : null, intent: "review" as const };
  const bridgeState = useRef({ help, setEditorCode, openInlineHelp });
  useEffect(() => {
    bridgeState.current = { help, setEditorCode, openInlineHelp };
  });
  useEffect(() => {
    if (!interactive || playgroundLink || !allowHelp || disabled || problem || surface) return;
    return registerPlaygroundBridge(courseId, () => {
      const context = bridgeState.current.help as Extract<typeof help, { kind: "playground" }>;
      return context.code === observedCode.current ? context : { ...context, code: observedCode.current, execution: null };
    }, () => codeRevision.current, (code) => bridgeState.current.setEditorCode(code), (question, quote) => bridgeState.current.openInlineHelp(question, quote), helpScopeKey);
  }, [interactive, playgroundLink, allowHelp, disabled, problem, surface, courseId, draftKey, owner, helpScopeKey]);
  const resetInteractive = () => {
    setEditorCode(initialCode);
    draft.setStdin("");
    setExecution(null);
    setExecutedCode(null);
    setTerminalOutput("");
    setTerminalHistory([]);
    setWaitingInput(false);
  };
  const stderr = execution ? executionDetail(execution) : "";
  if (interactive) return <section className="@container/python w-full min-w-0 max-w-full space-y-(--related-gap) pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:pb-0" aria-label={copy("title")}>
    {/* Mobile segmented Code | Output switcher */}
    <div className="md:hidden">
      <ToggleGroup value={[mobilePane]} deselectable={false} onValueChange={(value) => { const next = value[0]; if (next !== "code" && next !== "output") return; setMobilePane(next); if (next === "output") setTerminalOpen(true); }} aria-label={copy("view")} className="flex border-b border-border">
        <Toggle value="code" className="min-h-11 flex-1 border-b-2 border-transparent text-body-sm font-medium data-pressed:border-primary data-pressed:text-primary focus-visible:outline-2 focus-visible:outline-ring">{copy("code")}</Toggle>
        <Toggle value="output" className="min-h-11 flex-1 border-b-2 border-transparent text-body-sm font-medium data-pressed:border-primary data-pressed:text-primary focus-visible:outline-2 focus-visible:outline-ring">{copy("output")}</Toggle>
      </ToggleGroup>
    </div>
    <div ref={splitHost} style={{ "--split": `${split}%` } as CSSProperties} className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background @min-[640px]/python:flex-row">
      <div className={cn("min-w-0 flex-col", mobilePane === "code" ? "flex" : "hidden md:flex", terminalOpen ? "@min-[640px]/python:w-(--split) @min-[640px]/python:shrink-0" : "flex-1")}>
        <div className="flex h-10 items-center justify-between gap-2 border-b border-border px-3">
          <div className="flex w-0 min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
            <h2 className="shrink-0 font-mono text-body-xs font-semibold">main.py</h2>
            {draft.saved && !draft.conflicted ? <span role="status" className="truncate text-body-xs text-muted-foreground">{copy(draft.saved)}</span> : null}
          </div>
          <div className="hidden shrink-0 items-center gap-1 md:flex">
            <Tooltip><TooltipTrigger className={buttonVariants({ size: "icon-sm", variant: "ghost" })} aria-label={copy("reset")} disabled={phase !== "idle"} onClick={resetInteractive}><RotateCcw className="size-3.5" /></TooltipTrigger><TooltipContent className="z-50 rounded-md border border-border bg-popover px-2 py-1 text-body-xs text-popover-foreground shadow-sm">{copy("reset")}</TooltipContent></Tooltip>
            {playgroundLink && !browserOnly ? <Tooltip><TooltipTrigger className={buttonVariants({ size: "icon-sm", variant: "ghost" })} aria-label={copy("openPlayground")} onClick={handoff}><ExternalLink className="size-3.5" /></TooltipTrigger><TooltipContent className="z-50 rounded-md border border-border bg-popover px-2 py-1 text-body-xs text-popover-foreground shadow-sm">{copy("openPlayground")}</TooltipContent></Tooltip> : null}
            <Button size="icon-sm" variant="ghost" aria-label={copy(terminalOpen ? "closeTerminal" : "openTerminal")} aria-expanded={terminalOpen} aria-controls={inputId + "-terminal"} onClick={() => setTerminalOpen((open) => !open)}>{terminalOpen ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}</Button>
            {phase === "idle" ? <Button size="sm" className="min-w-[84px] bg-brand-secondary text-body-sm text-white hover:bg-brand-secondary/90 hover:shadow-none" onClick={run} disabled={draft.code.length > 64000}><Play className="size-3.5 fill-current" />{copy("run")}</Button> : <Button size="sm" className="min-w-[84px] text-body-sm" variant="outline" onClick={() => active.current?.abort()}><Square className="size-3.5 fill-current" />{copy("stop")}</Button>}
          </div>
        </div>
        <PythonEditor value={draft.code} onChange={setEditorCode} onExplainSelection={allowHelp ? explainSelection : undefined} fillAvailableHeight={!playgroundLink} className="flex-1 rounded-none border-0 focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring" />
      </div>
      {terminalOpen ? <div role="separator" tabIndex={0} aria-orientation="vertical" aria-label={copy("resize")} aria-valuemin={25} aria-valuemax={75} aria-valuenow={Math.round(split)} onPointerDown={dragSplit} onDoubleClick={() => setSplit(50)} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); setSplit((value) => clampSplit(value + (event.key === "ArrowLeft" ? -5 : 5))); } }} className="relative hidden w-px shrink-0 cursor-col-resize touch-none bg-border transition-colors after:absolute after:inset-y-0 after:-inset-x-4 after:content-[''] hover:bg-ring focus-visible:bg-ring focus-visible:outline-none @min-[640px]/python:block" /> : null}
      <div ref={terminalRef} id={inputId + "-terminal"} className={cn("min-w-0 flex-1 flex-col border-t border-border @min-[640px]/python:border-t-0", mobilePane === "output" ? "flex" : "hidden", terminalOpen ? "md:flex" : "md:hidden")}>
        <div className="flex h-10 items-center border-b border-border px-3"><h2 className="font-heading text-body-xs font-semibold">{copy("terminal")}</h2></div>
        <div className="min-h-[220px] flex-1 bg-muted/30 p-3 font-mono text-code text-foreground">
          {waitingInput ? <p role="status" className="mb-2 font-sans text-body-xs text-muted-foreground">{copy("terminalInputHelp")}</p> : null}
          <div className="max-h-80 overflow-auto whitespace-pre-wrap break-words"><pre aria-live="polite" className="inline whitespace-pre-wrap break-words">{terminalOutput}</pre>{waitingInput ? <form className="inline" onSubmit={(event) => { event.preventDefault(); const value = terminalInput; sendInput.current?.(value); if (!useRemote) { sendInput.current = null; setWaitingInput(false); } setTerminalOutput((output) => (output + value + "\n").slice(0, 8000)); setTerminalHistory((history) => [...history, value]); setTerminalInput(""); }}><Input autoFocus aria-label={copy("terminalInput")} value={terminalInput} maxLength={Math.max(0, 8000 - terminalHistory.join("\n").length - (terminalHistory.length ? 1 : 0))} onChange={(event) => setTerminalInput(event.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} style={{ width: `${Math.max(1, Array.from(terminalInput).length + 1)}ch` }} className="inline h-auto w-auto max-w-full min-w-0 rounded-none border-0 bg-transparent p-0 font-mono text-code shadow-none outline-none caret-foreground align-baseline focus-visible:border-transparent focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0" /></form> : null}</div>
          {phase === "loading" ? <p role="status" className="flex items-center gap-1.5 font-sans text-body-xs text-foreground/80"><Loader2 className="size-3.5 animate-spin" aria-hidden="true" />{copy("starting")}</p> : null}
          {execution ? <p role="status" className={cn("mt-3 flex items-start gap-1.5 border-t border-border pt-2 font-sans text-body-xs", execution.status === "completed" ? "text-foreground/80" : "text-destructive")}>{execution.status === "completed" ? <CheckCircle2 className="mt-px size-3.5 shrink-0 text-status-success" aria-hidden="true" /> : <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden="true" />}<span>{copy(`status.${execution.status}`)}{stderr && !terminalOutput.includes(execution.stderr) ? `: ${stderr}` : ""}</span></p> : null}
        </div>
      </div>
    </div>
    {/* Mobile sticky Run / Reset bar */}
    <div data-playground-mobile-bar="" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" className="min-h-11 shrink-0 px-4 text-body-sm" disabled={phase !== "idle"} onClick={resetInteractive}>
          <RotateCcw className="size-4" aria-hidden />
          {copy("reset")}
        </Button>
        {playgroundLink && !browserOnly ? (
          <Button type="button" variant="outline" size="icon-lg" aria-label={copy("openPlayground")} onClick={handoff} className="min-h-11 min-w-11 shrink-0">
            <ExternalLink className="size-4" aria-hidden />
          </Button>
        ) : null}
        {phase === "idle" ? (
          <Button type="button" className="min-h-11 flex-1 bg-brand-secondary text-body-sm font-semibold text-white hover:bg-brand-secondary/90 hover:shadow-none" onClick={run} disabled={draft.code.length > 64000}>
            <Play className="size-4 fill-current" aria-hidden />
            {copy("run")}
          </Button>
        ) : (
          <Button type="button" variant="outline" className="min-h-11 flex-1 text-body-sm font-semibold" onClick={() => active.current?.abort()}>
            <Square className="size-4 fill-current" aria-hidden />
            {copy("stop")}
          </Button>
        )}
      </div>
    </div>
    {draft.conflicted ? <div role="status" className="flex flex-wrap items-center gap-2 text-body-sm"><span>{copy("draftConflict")}</span><Button size="sm" className="text-body-sm" variant="outline" onClick={draft.keepLocal}>{copy("keepLocal")}</Button></div> : null}
    {error ? <p role="alert" className="text-body-sm text-destructive">{copy(error)}</p> : null}
    {allowHelp ? <div ref={helpRef} className="scroll-mt-16"><CodingHelp courseId={courseId} context={help} disabled={submitting || disabled} scopeKey={helpScopeKey} initialRequest={inlineRequest} /></div> : null}
  </section>;
  return <section className="min-w-0 max-w-full space-y-4" aria-label={problem ? copy("exercise", { title: problem.title }) : copy("title")}>
    {problem ? <div className="space-y-2">
      <h3 className="font-heading text-body-base font-bold">{problem.title}</h3>
      <StaticCodeBoundary><MarkdownRenderer content={problem.prompt} /></StaticCodeBoundary>
      <div>
        <h4 className="text-body-sm font-semibold">{copy("objectives")}</h4>
        <ul className="list-disc ps-5 text-body-sm">{problem.learningObjectives.map((objective, index) => <li key={index} className="text-body-sm">{objective}</li>)}</ul>
      </div>
      {problem.publicTests.length ? <Collapsible className="text-body-sm"><CollapsibleTrigger className="group inline-flex cursor-pointer items-center gap-1.5 font-medium hover:text-foreground"><ChevronDown className="size-3.5 shrink-0 transition-transform duration-200 -rotate-90 group-data-[state=open]:rotate-0 motion-reduce:transition-none" aria-hidden="true" />{copy("examples")}</CollapsibleTrigger><CollapsibleContent><div className="mt-2 space-y-2">{problem.publicTests.map((test) => <div key={test.id} className="grid grid-cols-2 gap-2"><pre className="overflow-x-auto rounded-md bg-muted p-2"><span className="block text-body-xs text-muted-foreground">{copy("input")}</span>{test.stdin}</pre><pre className="overflow-x-auto rounded-md bg-muted p-2"><span className="block text-body-xs text-muted-foreground">{copy("output")}</span>{test.expectedStdout}</pre></div>)}</div></CollapsibleContent></Collapsible> : null}
    </div> : null}
    <PythonEditor value={draft.code} onChange={draft.setCode} onExplainSelection={allowHelp ? explainSelection : undefined} />
    <div className="space-y-1.5"><label htmlFor={inputId} className="text-body-sm font-semibold">{copy("programInput")}</label><Textarea id={inputId} value={draft.stdin} onValueChange={draft.setStdin} maxLength={8000} rows={2} className="flex min-h-20 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 font-mono text-code text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50" placeholder={copy("inputPlaceholder")} /></div>
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" className="text-body-sm" onClick={run} disabled={phase !== "idle" || submitting || draft.code.length > 64000}><Play className="size-4" />{copy("run")}</Button>
      {phase !== "idle" ? <Button size="sm" className="text-body-sm" variant="outline" onClick={() => active.current?.abort()}><Square className="size-4" />{copy("stop")}</Button> : null}
      {problem && surface ? <Button size="sm" className="text-body-sm" onClick={submit} disabled={submitting || phase !== "idle" || disabled || draft.code.length > 64000}>{copy(submitting ? "checking" : "submit")}</Button> : null}
      <Button size="sm" className="text-body-sm" variant="outline" disabled={phase !== "idle" || submitting} onClick={() => { draft.setCode(problem?.starterCode ?? initialCode); draft.setStdin(""); }}><RotateCcw className="size-4" />{copy("reset")}</Button>
      {playgroundLink ? <Button size="sm" className="text-body-sm" variant="ghost" onClick={handoff}><ExternalLink className="size-4" />{copy("openPlayground")}</Button> : null}
      {draft.conflicted ? <div role="status" className="flex flex-wrap items-center gap-2 text-body-sm"><span>{copy("draftConflict")}</span><Button size="sm" className="text-body-sm" variant="outline" onClick={draft.keepLocal}>{copy("keepLocal")}</Button></div> : null}
      {draft.saved && !draft.conflicted ? <span role="status" className="text-body-xs text-muted-foreground">{copy(draft.saved)}</span> : null}
    </div>
    {phase !== "idle" ? <p role="status" className="text-body-sm text-muted-foreground">{copy(phase === "loading" ? "starting" : "running")}</p> : null}
    {execution ? <div className="space-y-2 border-t border-border pt-3" aria-label={copy("execution")}><p role="status" className="text-body-sm font-semibold">{copy(`status.${execution.status}`)}</p>{(executedCode !== draft.code || executedInput !== draft.stdin) ? <p className="text-body-xs text-muted-foreground">{copy("oldOutput")}</p> : null}{execution.stdout || execution.status === "completed" ? <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 font-mono text-code">{execution.stdout || copy("noOutputHint")}</pre> : null}{stderr ? <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-body-sm text-destructive">{stderr}</pre> : null}{execution.truncated ? <p className="text-body-xs text-muted-foreground">{copy("outputTruncated")}</p> : null}</div> : null}
    {feedback ? <div role="status" className="space-y-2 border-t border-border pt-3 text-body-sm">
      <p className="font-semibold">{copy(`verdict.${feedback.verdict}`)}</p>
      {feedback.verdict !== "ungradable" ? <p>{copy("attemptResult", { attempt: ordinal, passed: feedback.passed, total: feedback.total })}</p> : null}
      {problem?.publicTests.length && (feedback.verdict === "partial" || feedback.verdict === "incorrect") ? <p>{copy("compareExampleOutput")}</p> : null}
      {feedback.verdict === "ungradable" && !disabled ? <p>{copy("gradingRetry")}</p> : null}
      {submittedCode !== draft.code ? <p className="text-body-xs text-muted-foreground">{copy("oldFeedback")}</p> : null}
      {feedback.publicCases.filter((test) => !test.passed).map((test) => <div key={test.testId}><p>{copy("caseResult", { id: test.testId, status: copy(`status.${test.execution.status}`) })}</p><pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2">{executionDetail(test.execution) || test.execution.stdout || copy("noOutput")}</pre></div>)}
    </div> : null}
    {error ? <p role="alert" className="text-body-sm text-destructive">{copy(error)}</p> : null}
    {history.length ? <Collapsible className="text-body-sm"><CollapsibleTrigger className="group inline-flex cursor-pointer items-center gap-1.5 font-medium hover:text-foreground"><ChevronDown className="size-3.5 shrink-0 transition-transform duration-200 -rotate-90 group-data-[state=open]:rotate-0 motion-reduce:transition-none" aria-hidden="true" />{copy("history")}</CollapsibleTrigger><CollapsibleContent><ol className="mt-2 divide-y divide-border">{history.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>{copy("attempt", { attempt: item.ordinal, status: item.feedback ? copy(`verdict.${item.feedback.verdict}`) : copy("pending") })}</span><Button size="sm" className="text-body-sm" variant="outline" disabled={submitting || phase !== "idle"} onClick={() => draft.setCode(item.code)}>{copy("useCode")}</Button></li>)}</ol></CollapsibleContent></Collapsible> : null}
    {allowHelp ? <div ref={helpRef} className="scroll-mt-16"><CodingHelp courseId={courseId} context={help} disabled={submitting || disabled} scopeKey={helpScopeKey} initialRequest={inlineRequest} /></div> : null}
  </section>;
}
