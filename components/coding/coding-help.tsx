"use client";

import { Bug, GitBranch, Lightbulb, ListTree, MessageSquareText } from "lucide-react";
import { InlineZyraConversation, type InlineZyraRequest } from "@/components/course/inline-zyra-conversation";
import { useAppLocale } from "@/lib/i18n/client";
import { useSyncExternalStore } from "react";
import { getPlaygroundBridge, subscribePlaygroundBridge } from "./playground-bridge";
import type { z } from "zod";
import type { codingHelpRequestSchema } from "@/lib/coding/http-contracts";

export function CodingHelp({ courseId, context, disabled = false, problemDescription = "", scopeKey, initialRequest }: {
  courseId: string;
  context: z.infer<typeof codingHelpRequestSchema>;
  disabled?: boolean;
  problemDescription?: string;
  scopeKey?: string;
  initialRequest?: InlineZyraRequest | null;
}) {
  const { locale } = useAppLocale();
  const en = locale === "en";
  const bridge = useSyncExternalStore(subscribePlaygroundBridge, getPlaygroundBridge, () => null);
  const prompt = (message: string) => problemDescription ? `${problemDescription}\n\n${message}` : message;
  const hasError = ["syntax_error", "runtime_error", "timeout"].includes(context.execution?.status ?? "");
  const actions = [
    { id: "review", intent: "review" as const, label: en ? "Explain code" : "Jelaskan kode", icon: <MessageSquareText className="size-3.5" aria-hidden />, question: prompt(en ? "Explain my Python code step by step." : "Jelaskan logika kode Python saya langkah demi langkah.") },
    { id: "hint", intent: "hint" as const, label: en ? "Hint" : "Petunjuk", icon: <Lightbulb className="size-3.5" aria-hidden />, question: prompt(en ? "Give me the next hint without revealing the full solution." : "Beri petunjuk berikutnya tanpa langsung memberikan seluruh solusi.") },
    { id: "decompose", intent: "decompose" as const, label: en ? "Break down" : "Pecah masalah", icon: <ListTree className="size-3.5" aria-hidden />, question: prompt(en ? "Break this problem into small steps in simple words." : "Bantu pecah masalah ini menjadi langkah kecil dengan bahasa sederhana.") },
    { id: "flowchart", intent: "flowchart" as const, label: en ? "Flowchart" : "Diagram alur", icon: <GitBranch className="size-3.5" aria-hidden />, question: prompt(en ? "Draw a flowchart. State whether it represents my code or a proposed solution." : "Buat diagram alur. Jelaskan apakah diagram menunjukkan kode saya atau rencana solusi.") },
    { id: "explain_error", intent: "explain_error" as const, label: en ? "Explain error" : "Jelaskan error", disabled: !hasError, icon: <Bug className="size-3.5" aria-hidden />, question: prompt(en ? "Explain the error from my code and execution result. Separate evidence from guesses, then give one small next step." : "Jelaskan penyebab error dari kode dan hasil Run saya. Bedakan bukti dari dugaan, lalu beri satu langkah perbaikan kecil.") },
  ];
  return <InlineZyraConversation
    courseId={courseId}
    scopeKey={scopeKey ?? (context.kind === "exercise" ? JSON.stringify([context.surface, context.problem]) : "playground")}
    codingContext={context}
    quote={initialRequest?.quote}
    initialRequest={initialRequest}
    defaultOpen={false}
    presets={context.kind === "exercise" ? actions.filter(action => action.id === "hint" || action.id === "decompose" || (action.id === "explain_error" && hasError)) : actions.filter(action => action.id === "review" || action.id === "flowchart" || (action.id === "explain_error" && hasError))}
    disabled={disabled}
    captureCode={context.kind === "playground" && scopeKey && bridge?.courseId === courseId && bridge.scopeKey === scopeKey
      ? () => getPlaygroundBridge() === bridge ? bridge.capture() : null
      : undefined}
  />;
}
