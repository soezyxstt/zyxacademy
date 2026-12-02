"use client";

import dynamic from "next/dynamic";
import { ChevronDown } from "lucide-react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { useAppLocale } from "@/lib/i18n/client";
import type { LearningUiVisualSpec } from "@/lib/materials/visual-contract";
import { scientificValueToMathText } from "@/lib/math/scientific-format";
import { MathText } from "@/components/course/math-text";
import { cn } from "@/lib/utils";

const SharedLearningUi = dynamic(
  () => import("@/components/course/assessment-ui-sdk/assessment-ui-renderer").then(module => module.AssessmentUiRenderer),
  { ssr: false },
);

/** Article, Diktat web preview, quiz and explanations share the same interactive views. */
export function ProductLearningUiVisual({ spec, className }: { spec: LearningUiVisualSpec; className?: string }) {
  const { locale } = useAppLocale();
  return (
    <figure id={spec.id} aria-label={spec.label} data-learning-ui-visual className={cn("min-w-0 space-y-3", className)}>
      <figcaption className="font-heading text-body-base font-semibold"><MathText>{spec.label}</MathText></figcaption>
      <SharedLearningUi spec={spec.ui} enclosingVisualTitle={spec.label} />
      <Collapsible className="border-y border-border/60">
        <CollapsibleTrigger className="group flex w-full items-center justify-between gap-2 py-2 text-left text-body-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {locale === "en" ? "Visual summary" : "Ringkasan visual"}
          <ChevronDown aria-hidden className="size-4 shrink-0 transition-transform group-data-open:rotate-180 motion-reduce:transition-none" />
        </CollapsibleTrigger>
        <CollapsiblePanel hiddenUntilFound>
          <div data-visual-fallback className="space-y-2 pb-3 text-body-sm">
            <MathText as="p">{spec.staticFallback.summary}</MathText>
            {spec.staticFallback.type === "text" ? <MathText as="p">{spec.staticFallback.content}</MathText> : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead><tr>{spec.staticFallback.headers.map((header, index) => <th key={index} className="border-b border-border px-2 py-1 font-semibold"><MathText>{header}</MathText></th>)}</tr></thead>
                  <tbody>{spec.staticFallback.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column} className="border-b border-border px-2 py-1"><MathText>{scientificValueToMathText(cell)}</MathText></td>)}</tr>)}</tbody>
                </table>
              </div>
            )}
          </div>
        </CollapsiblePanel>
      </Collapsible>
    </figure>
  );
}
