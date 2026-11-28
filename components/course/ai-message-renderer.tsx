"use client";

import { useMemo } from "react";
import { StaticCodeBoundary } from "@/components/coding/article-coding";
import { AssessmentUiRenderer } from "@/components/course/assessment-ui-sdk";
import { parseSafeLearningUiSpec } from "@/lib/assessment-ui-sdk/validated-spec";
import type { AssessmentUiBlock, AssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import type { CanvasSpec } from "@/lib/zyra/canvas";
import { cn } from "@/lib/utils";

export interface AiMessageRendererProps {
  content: string;
  uiSpec?: unknown;
  canvasSpec?: CanvasSpec | null;
  courseId?: string;
  className?: string;
}

/** All AI answers share the quiz/solution renderer, including legacy plain text. */
export function AiMessageRenderer({ content, uiSpec, canvasSpec, courseId, className }: AiMessageRendererProps) {
  const safeUi = useMemo(() => parseSafeLearningUiSpec(uiSpec), [uiSpec]);
  const spec = useMemo<AssessmentUiSpec>(() => {
    const blocks: AssessmentUiBlock[] = [];
    if (content.trim()) blocks.push({ id: "ai-answer-text", type: "markdown", content });
    if (safeUi) blocks.push(...safeUi.blocks);
    if (canvasSpec) blocks.push({ id: "ai-answer-canvas", type: "interactive_visual", kind: "canvas", spec: canvasSpec });
    return { version: 1, layout: "compact", blocks };
  }, [content, safeUi, canvasSpec]);
  return <div data-ai-ui-root="" className={cn("min-w-0 max-w-full", className)}>
    <StaticCodeBoundary><AssessmentUiRenderer spec={spec} courseId={courseId} /></StaticCodeBoundary>
  </div>;
}
