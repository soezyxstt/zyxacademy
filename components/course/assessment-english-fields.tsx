"use client";

import { useId } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { QuestionEnglish } from "@/lib/asesmen/english";

export function AssessmentEnglishTitleField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  const t = useTranslations("adminEval.assessmentEnglish");
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{t("title")}</Label>
      <Input id={id} value={value} maxLength={255} onChange={(event) => onChange(event.target.value)} />
    </div>
  );
}

export function assessmentEnglishForSave(value: QuestionEnglish, optionCount: number): QuestionEnglish | null {
  const prompt = value.prompt?.trim();
  const explanation = value.explanation?.trim();
  const options = Array.from({ length: optionCount }, (_, index) => value.options?.[index]?.trim() || null);
  return prompt || explanation || options.some(Boolean)
    ? { prompt: prompt || undefined, explanation: explanation || undefined, options: options.some(Boolean) ? options : undefined }
    : null;
}

export function assessmentEnglishForEdit(value: QuestionEnglish, previous: QuestionEnglish | null | undefined, optionCount: number) {
  const english = assessmentEnglishForSave(value, optionCount);
  const original = assessmentEnglishForSave(previous ?? {}, optionCount);
  return JSON.stringify(english) === JSON.stringify(original) ? undefined : english;
}

type QuestionEnglishFieldsProps = {
  value: QuestionEnglish;
  optionCount: number;
  onChange: (value: QuestionEnglish) => void;
};

export function AssessmentQuestionEnglishFields(props: QuestionEnglishFieldsProps) {
  const t = useTranslations("adminEval.assessmentEnglish");
  return (
    <Collapsible className="border-t border-border pt-3">
      <CollapsibleTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="group gap-2">
          {t("heading")}
          <ChevronDown className="size-4 group-data-[state=open]:rotate-180" aria-hidden />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2">
        <AssessmentQuestionEnglishInputs {...props} />
      </CollapsibleContent>
    </Collapsible>
  );
}

export function AssessmentQuestionEnglishInputs({ value, optionCount, onChange, source }: QuestionEnglishFieldsProps & {
  source?: { prompt: string; options: string[]; explanation: string };
}) {
  const id = useId();
  const t = useTranslations("adminEval.assessmentEnglish");
  return (
    <div className="grid gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-prompt`}>{t("prompt")}</Label>
        {source?.prompt ? <MarkdownRenderer content={source.prompt} density="compact" className="text-muted-foreground" /> : null}
        <Textarea id={`${id}-prompt`} value={value.prompt ?? ""} rows={3} maxLength={32_000}
          onChange={(event) => onChange({ ...value, prompt: event.target.value })} />
      </div>
      {Array.from({ length: optionCount }, (_, index) => (
        <div key={index} className="grid gap-1.5">
          <Label htmlFor={`${id}-option-${index}`}>{t("option", { letter: String.fromCharCode(65 + index) })}</Label>
          {source?.options[index] ? <MarkdownRenderer content={source.options[index]} density="compact" className="text-muted-foreground" /> : null}
          <Input id={`${id}-option-${index}`} value={value.options?.[index] ?? ""} maxLength={8_000}
            onChange={(event) => {
              const options = Array.from({ length: optionCount }, (_, position) => value.options?.[position] ?? null);
              options[index] = event.target.value;
              onChange({ ...value, options });
            }} />
        </div>
      ))}
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-explanation`}>{t("explanation")}</Label>
        {source?.explanation ? <MarkdownRenderer content={source.explanation} density="compact" className="text-muted-foreground" /> : null}
        <Textarea id={`${id}-explanation`} value={value.explanation ?? ""} rows={3} maxLength={64_000}
          onChange={(event) => onChange({ ...value, explanation: event.target.value })} />
      </div>
    </div>
  );
}
