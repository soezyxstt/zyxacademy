"use client";

import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { FormQuestionTranslation, FormTranslations } from "@/lib/forms/translations";
import type { ExtendedQuestionInput } from "./question-card";

type English = FormTranslations["en"];
type TextKey = "title" | "description" | "closedMessage" | "customSuccessMessage";
type LabelKey = "options" | "gridRows" | "gridColumns";

export function FormTranslationFields({ english, questions, index, onIndex, onChange }: {
  english: English;
  questions: ExtendedQuestionInput[];
  index: number;
  onIndex: (index: number) => void;
  onChange: (next: English) => void;
}) {
  const t = useTranslations("adminForms.translation");
  const question = questions[index];
  const current = english.questions?.[index] ?? {};
  const updateQuestion = (patch: FormQuestionTranslation) =>
    onChange({ ...english, questions: { ...english.questions, [index]: { ...current, ...patch } } });

  function formField(key: TextKey) {
    const Control = key === "title" ? Input : Textarea;
    return (
      <Label key={key} className="flex flex-col items-stretch gap-2">
        {t(key)}
        <Control value={english[key] ?? ""} lang="en" onChange={event => onChange({ ...english, [key]: event.target.value })} />
      </Label>
    );
  }
  function questionField(key: "title" | "description" | "otherOptionLabel" | "scaleLowLabel" | "scaleHighLabel") {
    const Control = key === "description" ? Textarea : Input;
    return (
      <Label key={key} className="flex flex-col items-stretch gap-2">
        {t(key === "title" ? "prompt" : key === "description" ? "promptDescription" : key)}
        <Control value={current[key] ?? ""} lang="en" onChange={event => updateQuestion({ [key]: event.target.value })} />
      </Label>
    );
  }
  function choiceFields(key: LabelKey) {
    const values = question?.[key];
    if (!values?.length) return null;
    return (
      <fieldset key={key} className="space-y-3">
        <legend className="text-body-sm font-semibold">{t(key)}</legend>
        {[...new Set(values)].filter(Boolean).map(value => (
          <Label key={value} className="grid gap-2 sm:grid-cols-2">
            <span className="break-anywhere" lang="id">{value}</span>
            <Input
              lang="en"
              value={Object.hasOwn(current[key] ?? {}, value) ? current[key]?.[value] ?? "" : ""}
              onChange={event => updateQuestion({ [key]: { ...current[key], [value]: event.target.value } })}
            />
          </Label>
        ))}
      </fieldset>
    );
  }
  return (
    <div className="space-y-4">
      <p className="text-body-xs text-muted-foreground">{t("fallback")}</p>
      {(["title", "description", "closedMessage", "customSuccessMessage"] as const).map(formField)}
      <div className="space-y-3 border-t border-border pt-4">
        <Select value={String(index)} onValueChange={value => onIndex(Number(value))}>
          <SelectTrigger aria-label={t("prompt")} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {questions.map((item, itemIndex) => (
              <SelectItem key={itemIndex} value={String(itemIndex)}>
                {t("promptNumber", { number: itemIndex + 1, title: item.title || t("prompt") })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {questionField("title")}
        {questionField("description")}
        {(["options", "gridRows", "gridColumns"] as const).map(choiceFields)}
        {question?.otherOption?.enabled && questionField("otherOptionLabel")}
        {question?.type === "SCALE" && ["scaleLowLabel", "scaleHighLabel"].map(key =>
          questionField(key === "scaleLowLabel" ? "scaleLowLabel" : "scaleHighLabel"),
        )}
      </div>
    </div>
  );
}
