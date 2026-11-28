"use client";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { useRouter } from "next/navigation";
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
import { PythonEditor } from "./python-editor";
import { CodingHelp } from "./coding-help";
import { registerPlaygroundBridge, type PlaygroundBridge } from "./playground-bridge";
import { useCodingDraft } from "./use-coding-draft";
import { createBrowserPythonRuntime, preloadPythonAssets } from "@/lib/coding/browser-runtime";
import { createRemotePythonRuntime } from "@/lib/coding/remote-runtime";
import { warmRemotePython } from "@/lib/coding/remote-warm";
import { executePython } from "@/lib/coding/runtime";
import { selectPythonRuntime } from "@/lib/coding/runtime-selection";
import { writePlaygroundHandoff } from "@/lib/coding/playground-handoff";
import { type CodingProblemPublic, type ExecutionResult } from "@/lib/coding/contracts";
import type { publicCodingFeedback } from "@/lib/coding/evaluation";
import type { z } from "zod";
import type { codingSurfaceSchema } from "@/lib/coding/http-contracts";

type Feedback = ReturnType<typeof publicCodingFeedback>;
const verdictLabels = { correct: "Semua kasus uji lolos", partial: "Sebagian kasus uji belum lolos", incorrect: "Jawaban belum sesuai", ungradable: "Pemeriksaan belum tersedia. Coba Submit lagi." };
const statusLabels: Record<ExecutionResult["status"], string> = { completed: "Eksekusi selesai", syntax_error: "Periksa penulisan kode", runtime_error: "Terjadi error saat menjalankan kode", timeout: "Eksekusi melewati batas waktu", stopped: "Eksekusi dihentikan", unavailable: "Python belum tersedia. Coba lagi." };
const clampSplit = (value: number) => Math.min(75, Math.max(25, value));
const useRemoteTerminal = ["https://staging.zyxacademy.com", "https://www.zyxacademy.com", "https://zyxacademy.com"].includes(process.env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "") ?? "");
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
  const [inlineRequest, setInlineRequest] = useState<InlineZyraRequest | null>(null);
  const helpRef = useRef<HTMLDivElement>(null);
  const inlineFocusFrame = useRef<number | null>(null);
  useEffect(() => () => {
    if (inlineFocusFrame.current !== null) cancelAnimationFrame(inlineFocusFrame.current);
  }, []);
  const openInlineHelp: NonNullable<PlaygroundBridge["openInline"]> = (question, quote) => {
    const host = helpRef.current;
    const conversation = host?.querySelector<HTMLElement>("[data-inline-zyra]");
    if (!host?.isConnected || !conversation) return false;
    if (question?.trim()) {
      setInlineRequest({ id: crypto.randomUUID(), question, intent: "review", ...(quote?.snippet ? { quote: {
        snippet: quote.snippet.slice(0, 3000), chapterTitle: quote.title,
        sectionTitle: quote.sectionTitle, surroundingText: quote.surroundingText,
        blockType: quote.blockType, intent: quote.intent,
      } } : {}) });
    }
    // The first expanded-state trigger belongs to the outer inline disclosure.
    const trigger = conversation.querySelector<HTMLButtonElement>("button[aria-expanded]");
    if (trigger?.getAttribute("aria-expanded") === "false") trigger.click();
    if (inlineFocusFrame.current !== null) cancelAnimationFrame(inlineFocusFrame.current);
    inlineFocusFrame.current = requestAnimationFrame(() => {
      inlineFocusFrame.current = null;
      if (helpRef.current !== host || !host.isConnected) return;
      host.scrollIntoView({ block: "nearest", behavior: prefersAppReducedMotion() ? "auto" : "smooth" });
      conversation.querySelector<HTMLTextAreaElement>("textarea")?.focus({ preventScroll: true });
    });
    return true;
  };
  const explainSelection = (snippet: string) => {
    openInlineHelp("Jelaskan bagian kode Python ini.", { snippet: snippet.slice(0, 3000), blockType: "code", intent: "step_by_step" });
  };
  const experience = useStudentExperience();
  const isDemo = experience.mode === "demo";
  const { localOnly, remote: useRemote } = selectPythonRuntime({ demo: isDemo, browserOnly, remoteAvailable: useRemoteTerminal });
  const session = account;
  const router = useRouter();
  const owner = learnerId ?? session?.user?.id;
  const draft = useCodingDraft({ courseId, localOnly, draftKey: isDemo ? `demo:${experience.baseline.find(row => row.courseId === courseId)?.revision}:${draftKey}` : draftKey, learnerId: owner, initialCode: problem?.starterCode ?? initialCode, initialStdin });
  const [phase, setPhase] = useState<"idle" | "loading" | "running">("idle");
  const [executedInput, setExecutedInput] = useState<string | null>(null);
  const [execution, setExecution] = useState<ExecutionResult | null>(null), [executedCode, setExecutedCode] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false), [feedback, setFeedback] = useState<Feedback | null>(null), [submittedCode, setSubmittedCode] = useState<string | null>(null);
  const [attemptId, setAttemptId] = useState<string | undefined>(), [ordinal, setOrdinal] = useState(0), [error, setError] = useState("");
  const [history, setHistory] = useState<Array<{ id: string; ordinal: number; code: string; feedback: Feedback | null }>>([]);
  const active = useRef<AbortController | null>(null), submitAbort = useRef<AbortController | null>(null);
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
    handle.setPointerCapture(event.pointerId);
    const move = (moveEvent: PointerEvent) => { const box = host.getBoundingClientRect(); setSplit(clampSplit(((moveEvent.clientX - box.left) / box.width) * 100)); };
    const stop = () => { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", stop); handle.removeEventListener("pointercancel", stop); };
    handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", stop); handle.addEventListener("pointercancel", stop);
  }
  useEffect(() => {
    if (!interactive) return;
    if (useRemote) return owner ? warmRemotePython(courseId) : undefined;
    return preloadPythonAssets();
  }, [interactive, owner, courseId, useRemote]);
  const surfaceKey = surface ? JSON.stringify(surface) : "";
  useEffect(() => () => { active.current?.abort(); submitAbort.current?.abort(); }, []);
  useEffect(() => {
    if (localOnly || !problem || !owner) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function refresh() {
      try {
        const response = await fetch(`/api/coding/submissions?${new URLSearchParams({ courseId, problemId: problem!.problemId, version: String(problem!.version), ...(surfaceKey ? { surface: surfaceKey } : {}) })}`, { signal: abort.signal });
        if (!response.ok) return;
        const body = await response.json();
        setHistory(body.attempts);
        if (body.attempts.some((attempt: { status?: string }) => attempt.status === "pending")) timer = setTimeout(refresh, 2000);
      } catch { /* History does not block execution. */ }
    }
    void refresh();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [courseId, problem, owner, surfaceKey, localOnly]);
  async function run() {
    if (phase !== "idle" || submitting) return;
    const controller = new AbortController(); active.current = controller;
    const code = draft.code; setExecutedCode(code); setExecutedInput(draft.stdin); setExecution(null); setError("");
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
    if (localOnly || !problem || !surface || submitting || disabled) return;
    const controller = new AbortController(); submitAbort.current = controller;
    setSubmitting(true); setError("");
    const code = draft.code, stdin = draft.stdin;
    if (!pending.current || pending.current.code !== code || pending.current.stdin !== stdin) pending.current = { code, stdin, id: crypto.randomUUID() };
    setSubmittedCode(code);
    try {
      const response = await fetch("/api/coding/submissions", { method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ courseId, surface, submission: { requestId: pending.current.id, problem: { problemId: problem.problemId, version: problem.version }, code, stdin } }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Percobaan belum dapat diperiksa.");
      if (response.status === 202) { setError("Percobaan masih diperiksa. Tekan Submit lagi untuk melihat hasilnya."); return; }
      setFeedback(body.feedback); setAttemptId(body.attemptId); setOrdinal(body.ordinal);
      setHistory((items) => [{ id: body.attemptId, ordinal: body.ordinal, code, feedback: body.feedback }, ...items.filter((item) => item.id !== body.attemptId)].slice(0, 20));
      if (body.feedback?.verdict !== "ungradable") pending.current = null;
    } catch (error) { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Percobaan belum dapat diperiksa."); }
    finally { if (!controller.signal.aborted) setSubmitting(false); }
  }
  function handoff() {
    const key = crypto.randomUUID();
    try {
      writePlaygroundHandoff(sessionStorage, key, { learnerId: owner ?? "", courseId, code: draft.code, stdin: draft.stdin, backHref: location.pathname + location.search });
      router.push(`/courses/${encodeURIComponent(courseId)}/playground?handoff=${key}`);
    } catch { setError("Kode belum dapat dibuka di Playground. Salin kode terlebih dahulu."); }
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
    }, () => codeRevision.current, (code) => bridgeState.current.setEditorCode(code), (question, quote) => bridgeState.current.openInlineHelp(question, quote));
  }, [interactive, playgroundLink, allowHelp, disabled, problem, surface, courseId, draftKey, owner]);
  const resetInteractive = () => {
    setEditorCode(initialCode);
    draft.setStdin("");
    setExecution(null);
    setExecutedCode(null);
    setTerminalOutput("");
    setTerminalHistory([]);
    setWaitingInput(false);
  };
  if (interactive) return <section className="@container/python w-full min-w-0 max-w-full space-y-(--related-gap) pb-[calc(4.75rem+env(safe-area-inset-bottom))] md:pb-0" aria-label="Playground Python">
    {/* Mobile segmented Code | Output switcher */}
    <div className="md:hidden">
      <ToggleGroup value={[mobilePane]} deselectable={false} onValueChange={(value) => { const next = value[0]; if (next !== "code" && next !== "output") return; setMobilePane(next); if (next === "output") setTerminalOpen(true); }} aria-label="Tampilan Playground" className="flex border-b border-border">
        <Toggle value="code" className="min-h-11 flex-1 border-b-2 border-transparent text-body-sm font-medium data-pressed:border-primary data-pressed:text-primary focus-visible:outline-2 focus-visible:outline-ring">Kode</Toggle>
        <Toggle value="output" className="min-h-11 flex-1 border-b-2 border-transparent text-body-sm font-medium data-pressed:border-primary data-pressed:text-primary focus-visible:outline-2 focus-visible:outline-ring">Output</Toggle>
      </ToggleGroup>
    </div>
    <div ref={splitHost} style={{ "--split": `${split}%` } as CSSProperties} className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background @min-[640px]/python:flex-row">
      <div className={cn("min-w-0 flex-col", mobilePane === "code" ? "flex" : "hidden md:flex", terminalOpen ? "@min-[640px]/python:w-(--split) @min-[640px]/python:shrink-0" : "flex-1")}>
        <div className="flex h-10 items-center justify-between gap-2 border-b border-border px-3">
          <div className="flex w-0 min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
            <h2 className="shrink-0 font-mono text-body-xs font-semibold">main.py</h2>
            {draft.saved && !draft.conflicted ? <span role="status" className="truncate text-body-xs text-muted-foreground">{draft.saved}</span> : null}
          </div>
          <div className="hidden shrink-0 items-center gap-1 md:flex">
            <Tooltip><TooltipTrigger className={buttonVariants({ size: "icon-sm", variant: "ghost" })} aria-label="Reset" disabled={phase !== "idle"} onClick={resetInteractive}><RotateCcw className="size-3.5" /></TooltipTrigger><TooltipContent className="z-50 rounded-md border border-border bg-popover px-2 py-1 text-body-xs text-popover-foreground shadow-sm">Reset</TooltipContent></Tooltip>
            {playgroundLink && !browserOnly ? <Tooltip><TooltipTrigger className={buttonVariants({ size: "icon-sm", variant: "ghost" })} aria-label="Playground" onClick={handoff}><ExternalLink className="size-3.5" /></TooltipTrigger><TooltipContent className="z-50 rounded-md border border-border bg-popover px-2 py-1 text-body-xs text-popover-foreground shadow-sm">Playground</TooltipContent></Tooltip> : null}
            <Button size="icon-sm" variant="ghost" aria-label={terminalOpen ? "Tutup terminal" : "Buka terminal"} aria-expanded={terminalOpen} aria-controls={inputId + "-terminal"} onClick={() => setTerminalOpen((open) => !open)}>{terminalOpen ? <PanelRightClose className="size-4" /> : <PanelRightOpen className="size-4" />}</Button>
            {phase === "idle" ? <Button size="sm" className="min-w-[84px] bg-brand-secondary text-body-sm text-white hover:bg-brand-secondary/90 hover:shadow-none" onClick={run} disabled={draft.code.length > 64000}><Play className="size-3.5 fill-current" />Jalankan</Button> : <Button size="sm" className="min-w-[84px] text-body-sm" variant="outline" onClick={() => active.current?.abort()}><Square className="size-3.5 fill-current" />Stop</Button>}
          </div>
        </div>
        <PythonEditor value={draft.code} onChange={setEditorCode} onExplainSelection={allowHelp ? explainSelection : undefined} fillAvailableHeight={!playgroundLink} className="flex-1 rounded-none border-0 focus-within:ring-1 focus-within:ring-inset focus-within:ring-ring" />
      </div>
      {terminalOpen ? <div role="separator" tabIndex={0} aria-orientation="vertical" aria-label="Ubah lebar panel" aria-valuemin={25} aria-valuemax={75} aria-valuenow={Math.round(split)} onPointerDown={dragSplit} onDoubleClick={() => setSplit(50)} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); setSplit((value) => clampSplit(value + (event.key === "ArrowLeft" ? -5 : 5))); } }} className="relative hidden w-px shrink-0 cursor-col-resize touch-none bg-border transition-colors after:absolute after:inset-y-0 after:-inset-x-1.5 after:content-[''] hover:bg-ring focus-visible:bg-ring focus-visible:outline-none @min-[640px]/python:block" /> : null}
      <div ref={terminalRef} id={inputId + "-terminal"} className={cn("min-w-0 flex-1 flex-col border-t border-border @min-[640px]/python:border-t-0", mobilePane === "output" ? "flex" : "hidden", terminalOpen ? "md:flex" : "md:hidden")}>
        <div className="flex h-10 items-center border-b border-border px-3"><h2 className="font-heading text-body-xs font-semibold">Terminal</h2></div>
        <div className="min-h-[220px] flex-1 bg-muted/30 p-3 font-mono text-code text-foreground">
          <div className="max-h-80 overflow-auto whitespace-pre-wrap break-words"><pre aria-live="polite" className="inline whitespace-pre-wrap break-words">{terminalOutput}</pre>{waitingInput ? <form className="inline" onSubmit={(event) => { event.preventDefault(); const value = terminalInput; sendInput.current?.(value); if (!useRemote) { sendInput.current = null; setWaitingInput(false); } setTerminalOutput((output) => (output + value + "\n").slice(0, 8000)); setTerminalHistory((history) => [...history, value]); setTerminalInput(""); }}><Input autoFocus aria-label="Input terminal" value={terminalInput} maxLength={Math.max(0, 8000 - terminalHistory.join("\n").length - (terminalHistory.length ? 1 : 0))} onChange={(event) => setTerminalInput(event.target.value)} autoComplete="off" autoCapitalize="off" spellCheck={false} style={{ width: `${Math.max(1, Array.from(terminalInput).length + 1)}ch` }} className="inline h-auto w-auto max-w-full min-w-0 rounded-none border-0 bg-transparent p-0 font-mono text-code shadow-none outline-none caret-foreground align-baseline focus-visible:border-transparent focus-visible:outline-none focus-visible:ring-0 focus-visible:ring-offset-0" /></form> : null}</div>
          {phase === "loading" ? <p role="status" className="flex items-center gap-1.5 font-sans text-body-xs text-foreground/80"><Loader2 className="size-3.5 animate-spin" aria-hidden="true" />Menyiapkan Python...</p> : null}
          {execution ? <p role="status" className={cn("mt-3 flex items-start gap-1.5 border-t border-border pt-2 font-sans text-body-xs", execution.status === "completed" ? "text-foreground/80" : "text-destructive")}>{execution.status === "completed" ? <CheckCircle2 className="mt-px size-3.5 shrink-0 text-status-success" aria-hidden="true" /> : <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden="true" />}<span>{statusLabels[execution.status]}{execution.stderr && !terminalOutput.includes(execution.stderr) && execution.stderr.replace(/[.!]+$/, "") !== statusLabels[execution.status].replace(/[.!]+$/, "") ? `: ${execution.stderr}` : ""}</span></p> : null}
        </div>
      </div>
    </div>
    {/* Mobile sticky Run / Reset bar */}
    <div data-playground-mobile-bar="" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" className="min-h-11 shrink-0 px-4 text-body-sm" disabled={phase !== "idle"} onClick={resetInteractive}>
          <RotateCcw className="size-4" aria-hidden />
          Reset
        </Button>
        {playgroundLink && !browserOnly ? (
          <Button type="button" variant="outline" size="icon-lg" aria-label="Playground" onClick={handoff} className="min-h-11 min-w-11 shrink-0">
            <ExternalLink className="size-4" aria-hidden />
          </Button>
        ) : null}
        {phase === "idle" ? (
          <Button type="button" className="min-h-11 flex-1 bg-brand-secondary text-body-sm font-semibold text-white hover:bg-brand-secondary/90 hover:shadow-none" onClick={run} disabled={draft.code.length > 64000}>
            <Play className="size-4 fill-current" aria-hidden />
            Jalankan
          </Button>
        ) : (
          <Button type="button" variant="outline" className="min-h-11 flex-1 text-body-sm font-semibold" onClick={() => active.current?.abort()}>
            <Square className="size-4 fill-current" aria-hidden />
            Stop
          </Button>
        )}
      </div>
    </div>
    {draft.conflicted ? <div role="status" className="flex flex-wrap items-center gap-2 text-body-sm"><span>Kode di browser berbeda dari kode tersimpan. Simpan kode ini untuk mengganti kode tersimpan.</span><Button size="sm" className="text-body-sm" variant="outline" onClick={draft.keepLocal}>Simpan kode ini</Button></div> : null}
    {allowHelp ? <div ref={helpRef} className="scroll-mt-16"><CodingHelp courseId={courseId} context={help} disabled={submitting || disabled} scopeKey={JSON.stringify([owner, courseId, draftKey])} initialRequest={inlineRequest} /></div> : null}
  </section>;
  return <section className="min-w-0 max-w-full space-y-4" aria-label={problem ? `Latihan Python: ${problem.title}` : "Playground Python"}>
    {problem ? <div className="space-y-2"><h3 className="font-heading text-body-base font-bold">{problem.title}</h3><MarkdownRenderer content={problem.prompt} />{problem.publicTests.length ? <Collapsible className="text-body-sm"><CollapsibleTrigger className="group inline-flex cursor-pointer items-center gap-1.5 font-medium hover:text-foreground"><ChevronDown className="size-3.5 shrink-0 transition-transform duration-200 -rotate-90 group-data-[state=open]:rotate-0 motion-reduce:transition-none" aria-hidden="true" />Contoh input dan output</CollapsibleTrigger><CollapsibleContent><div className="mt-2 space-y-2">{problem.publicTests.map((test) => <div key={test.id} className="grid grid-cols-2 gap-2"><pre className="overflow-x-auto rounded-md bg-muted p-2"><span className="block text-body-xs text-muted-foreground">Input</span>{test.stdin}</pre><pre className="overflow-x-auto rounded-md bg-muted p-2"><span className="block text-body-xs text-muted-foreground">Output</span>{test.expectedStdout}</pre></div>)}</div></CollapsibleContent></Collapsible> : null}</div> : null}
    <PythonEditor value={draft.code} onChange={draft.setCode} onExplainSelection={allowHelp ? explainSelection : undefined} />
    <div className="space-y-1.5"><label htmlFor={inputId} className="text-body-sm font-semibold">Input program</label><Textarea id={inputId} value={draft.stdin} onValueChange={draft.setStdin} maxLength={8000} rows={2} className="flex min-h-20 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 font-mono text-code text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50" placeholder="Satu nilai per baris untuk input()" /></div>
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" className="text-body-sm" onClick={run} disabled={phase !== "idle" || submitting || draft.code.length > 64000}><Play className="size-4" />Jalankan</Button>
      {phase !== "idle" ? <Button size="sm" className="text-body-sm" variant="outline" onClick={() => active.current?.abort()}><Square className="size-4" />Stop</Button> : null}
      {problem && surface ? <Button size="sm" className="text-body-sm" onClick={submit} disabled={submitting || phase !== "idle" || disabled || draft.code.length > 64000}>{submitting ? "Memeriksa..." : "Submit"}</Button> : null}
      <Button size="sm" className="text-body-sm" variant="outline" disabled={phase !== "idle" || submitting} onClick={() => { draft.setCode(problem?.starterCode ?? initialCode); draft.setStdin(""); }}><RotateCcw className="size-4" />Reset</Button>
      {playgroundLink ? <Button size="sm" className="text-body-sm" variant="ghost" onClick={handoff}><ExternalLink className="size-4" />Playground</Button> : null}
      {draft.conflicted ? <div role="status" className="flex flex-wrap items-center gap-2 text-body-sm"><span>Kode di browser berbeda dari kode tersimpan. Simpan kode ini untuk mengganti kode tersimpan.</span><Button size="sm" className="text-body-sm" variant="outline" onClick={draft.keepLocal}>Simpan kode ini</Button></div> : null}
      {draft.saved && !draft.conflicted ? <span role="status" className="text-body-xs text-muted-foreground">{draft.saved}</span> : null}
    </div>
    {phase !== "idle" ? <p role="status" className="text-body-sm text-muted-foreground">{phase === "loading" ? "Menyiapkan Python..." : "Menjalankan kode..."}</p> : null}
    {execution ? <div className="space-y-2 border-t border-border pt-3" aria-label="Hasil eksekusi"><p role="status" className="text-body-sm font-semibold">{statusLabels[execution.status]}</p>{(executedCode !== draft.code || executedInput !== draft.stdin) ? <p className="text-body-xs text-muted-foreground">Hasil ini berasal dari kode atau input sebelum perubahan terakhir.</p> : null}{execution.stdout || execution.status === "completed" ? <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 font-mono text-code">{execution.stdout || "Tidak ada output. Gunakan print() untuk menampilkan hasil."}</pre> : null}{execution.stderr ? <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words text-body-sm text-destructive">{execution.stderr}</pre> : null}{execution.truncated ? <p className="text-body-xs text-muted-foreground">Output dipotong karena melewati batas ukuran.</p> : null}</div> : null}
    {feedback ? <div role="status" className="space-y-2 border-t border-border pt-3 text-body-sm"><p className="font-semibold">{verdictLabels[feedback.verdict]}</p><p>Percobaan {ordinal}. {feedback.passed} dari {feedback.total} kasus uji lolos.</p>{submittedCode !== draft.code ? <p className="text-body-xs text-muted-foreground">Pemeriksaan ini merujuk pada kode sebelum perubahan terakhir.</p> : null}{feedback.publicCases.filter((test) => !test.passed).map((test) => <div key={test.testId}><p>Kasus {test.testId}: {statusLabels[test.execution.status]}</p><pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted p-2">{test.execution.stderr || test.execution.stdout || "Tidak ada output"}</pre></div>)}</div> : null}
    {error ? <p role="alert" className="text-body-sm text-destructive">{error}</p> : null}
    {history.length ? <Collapsible className="text-body-sm"><CollapsibleTrigger className="group inline-flex cursor-pointer items-center gap-1.5 font-medium hover:text-foreground"><ChevronDown className="size-3.5 shrink-0 transition-transform duration-200 -rotate-90 group-data-[state=open]:rotate-0 motion-reduce:transition-none" aria-hidden="true" />Riwayat percobaan</CollapsibleTrigger><CollapsibleContent><ol className="mt-2 divide-y divide-border">{history.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>Percobaan {item.ordinal}: {item.feedback ? verdictLabels[item.feedback.verdict] : "Masih diperiksa"}</span><Button size="sm" className="text-body-sm" variant="outline" disabled={submitting || phase !== "idle"} onClick={() => draft.setCode(item.code)}>Gunakan kode</Button></li>)}</ol></CollapsibleContent></Collapsible> : null}
    {allowHelp ? <div ref={helpRef} className="scroll-mt-16"><CodingHelp courseId={courseId} context={help} disabled={submitting || disabled} scopeKey={JSON.stringify([owner, courseId, draftKey])} initialRequest={inlineRequest} /></div> : null}
  </section>;
}
