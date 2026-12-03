"use client";

import { memo, useMemo } from "react";
import { StaticCodeBoundary } from "@/components/coding/article-coding";
import { AssessmentUiRenderer } from "@/components/course/assessment-ui-sdk";
import { parseAiResponseUiSpec } from "@/lib/ai-ui/schema";
import { useAppLocale } from "@/lib/i18n/client";
import type { Locale } from "@/lib/i18n/locale";
import type { AssessmentUiBlock, AssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import type { CanvasSpec } from "@/lib/zyra/canvas";
import { cn } from "@/lib/utils";

export interface AiMessageRendererProps {
  content: string;
  uiSpec?: unknown;
  canvasSpec?: CanvasSpec | null;
  courseId?: string;
  opsLocale?: Locale;
  className?: string;
}

/** All AI answers share the quiz/solution renderer, including legacy plain text. */
export const AiMessageRenderer = memo(function AiMessageRenderer({ content, uiSpec, canvasSpec, courseId, opsLocale, className }: AiMessageRendererProps) {
  const { locale } = useAppLocale();
  const safeUi = useMemo(() => parseAiResponseUiSpec(uiSpec), [uiSpec]);
  const spec = useMemo<AssessmentUiSpec>(() => {
    const blocks: AssessmentUiBlock[] = [];
    if (safeUi) blocks.push(...safeUi.blocks);
    if (canvasSpec) {
      let id = "ai-answer-canvas";
      while (blocks.some((block) => block.id === id)) id += "-legacy";
      blocks.push({ id, type: "interactive_visual", kind: "canvas", spec: canvasSpec });
    }
    return { version: 1, layout: "compact", blocks };
  }, [safeUi, canvasSpec]);
  return <div data-ai-ui-root="" className={cn("min-w-0 max-w-full", className)}>
    <StaticCodeBoundary>
      <AssessmentUiRenderer spec={spec} leadingMarkdown={content.trim() ? (opsLocale ? content.trim() : content) : undefined} courseId={courseId} chartDataLocale={opsLocale ?? locale} />
    </StaticCodeBoundary>
  </div>;
});
