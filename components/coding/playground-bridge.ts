import type { z } from "zod";
import type { codingHelpRequestSchema } from "@/lib/coding/http-contracts";
import type { ZyraQuotedContext } from "@/components/course/tutor-drawer";

type PlaygroundContext = Extract<z.infer<typeof codingHelpRequestSchema>, { kind: "playground" }>;
type ApplyResult = "applied" | "changed" | "inactive" | "invalid";

export type PlaygroundBridge = {
  courseId: string;
  /** Account, course and draft identity for inline capture. Legacy callers may omit it. */
  scopeKey?: string;
  capture: () => { context: PlaygroundContext; apply: (code: string, force?: boolean) => ApplyResult };
  openInline?: (question?: string, quotedContext?: ZyraQuotedContext | null) => boolean;
};

let current: PlaygroundBridge | null = null;
const listeners = new Set<() => void>();

export function getPlaygroundBridge() { return current; }
export function openPlaygroundInline(courseId: string | null, question?: string, quotedContext?: ZyraQuotedContext | null) {
  if (!courseId || current?.courseId !== courseId) return false;
  return current.openInline?.(question, quotedContext) ?? false;
}
export function subscribePlaygroundBridge(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function registerPlaygroundBridge(courseId: string, getContext: () => PlaygroundContext, getRevision: () => number, setCode: (code: string) => void, openInline?: PlaygroundBridge["openInline"], scopeKey?: string) {
  const bridge: PlaygroundBridge = {
    courseId,
    ...(scopeKey ? { scopeKey } : {}),
    ...(openInline ? { openInline: (question?: string, quotedContext?: ZyraQuotedContext | null) => current === bridge && openInline(question, quotedContext) } : {}),
    capture() {
      const context = getContext(), revision = getRevision();
      return {
        context,
        apply(code, force = false) {
          if (current !== bridge) return "inactive";
          if (code.length > 64_000 || !code.trim()) return "invalid";
          if (!force && (revision !== getRevision() || context.code !== getContext().code)) return "changed";
          setCode(code);
          return "applied";
        },
      };
    },
  };
  current = bridge;
  listeners.forEach((listener) => listener());
  return () => {
    if (current !== bridge) return;
    current = null;
    listeners.forEach((listener) => listener());
  };
}
