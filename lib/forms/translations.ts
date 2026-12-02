import { z } from "zod";
import type { Locale } from "@/lib/i18n/locale";
import type { FormQuestion } from "./validation";

const text = (max: number) => z.string().trim().min(1).max(max).optional();
const labels = z.record(z.string().min(1).max(2000), z.string().trim().min(1).max(2000))
  .refine(value => Object.keys(value).length <= 100).optional();
const questionTranslationSchema = z.object({
  title: text(2000),
  description: text(10000),
  options: labels,
  gridRows: labels,
  gridColumns: labels,
  otherOptionLabel: text(200),
  scaleLowLabel: text(200),
  scaleHighLabel: text(200),
}).strict();

export const formTranslationsSchema = z.object({
  en: z.object({
    title: text(500),
    description: text(10000),
    closedMessage: text(2000),
    customSuccessMessage: text(2000),
    questions: z.record(z.string().regex(/^(0|[1-9]\d{0,2})$/), questionTranslationSchema)
      .refine(value => Object.keys(value).length <= 200).optional(),
  }).strict(),
}).strict().nullable().optional();

export type FormTranslations = NonNullable<z.infer<typeof formTranslationsSchema>>;
export type FormQuestionTranslation = z.infer<typeof questionTranslationSchema>;
type LocalizedFormQuestion = FormQuestion & {
  optionLabels?: Record<string, string>;
  gridRowLabels?: Record<string, string>;
  gridColumnLabels?: Record<string, string>;
};

export function formTranslationsMatch(value: FormTranslations | null | undefined, questions: FormQuestion[]): boolean {
  return Object.entries(value?.en.questions ?? {}).every(([index, translation]) => {
    const question = questions[Number(index)];
    return question && (["options", "gridRows", "gridColumns"] as const).every(field => {
      const originals = question[field];
      return Object.keys(translation[field] ?? {}).every(key => Array.isArray(originals) && originals.includes(key));
    });
  });
}

export function withFormTranslations(
  incoming: FormTranslations | null | undefined,
  previous: FormTranslations | null | undefined,
  keepQuestionTranslations: boolean,
) {
  if (incoming !== undefined) return incoming;
  if (!previous || keepQuestionTranslations) return previous;
  const { questions: _questions, ...en } = previous.en;
  return Object.keys(en).length ? { en } : null;
}

export function formTranslationDraft(english: FormTranslations["en"], questions: FormQuestion[]): FormTranslations | null {
  const en: FormTranslations["en"] = {
    title: english.title?.trim() || undefined,
    description: english.description?.trim() || undefined,
    closedMessage: english.closedMessage?.trim() || undefined,
    customSuccessMessage: english.customSuccessMessage?.trim() || undefined,
  };
  const localizedQuestions: NonNullable<FormTranslations["en"]["questions"]> = {};
  for (const [index, draft] of Object.entries(english.questions ?? {})) {
    const question = questions[Number(index)];
    if (!question) continue;
    const translated: FormQuestionTranslation = {
      title: draft.title?.trim() || undefined,
      description: draft.description?.trim() || undefined,
      otherOptionLabel: question.otherOption?.enabled ? draft.otherOptionLabel?.trim() || undefined : undefined,
      scaleLowLabel: question.type === "SCALE" ? draft.scaleLowLabel?.trim() || undefined : undefined,
      scaleHighLabel: question.type === "SCALE" ? draft.scaleHighLabel?.trim() || undefined : undefined,
    };
    for (const key of ["options", "gridRows", "gridColumns"] as const) {
      const items = Object.entries(draft[key] ?? {}).flatMap(([original, label]) =>
        question[key]?.includes(original) && label.trim() ? [[original, label.trim()]] : [],
      );
      if (items.length) translated[key] = Object.fromEntries(items);
    }
    if (Object.values(translated).some(Boolean)) localizedQuestions[index] = translated;
  }
  if (Object.keys(localizedQuestions).length) en.questions = localizedQuestions;
  return Object.values(en).some(Boolean) ? { en } : null;
}

export function remapFormQuestionTranslations(english: FormTranslations["en"], previousIndices: number[]): FormTranslations["en"] {
  if (!english.questions) return english;
  const questions = Object.fromEntries(previousIndices.flatMap((oldIndex, newIndex) => {
    const translation = english.questions?.[oldIndex];
    return translation ? [[newIndex, translation]] : [];
  }));
  return { ...english, questions };
}

type FormPresentation = {
  title: string;
  description?: string | null;
  questions: FormQuestion[];
  settings?: { closedMessage?: string; customSuccessMessage?: string } | null;
  translations?: FormTranslations | null;
};

export function presentPublicForm<T extends FormPresentation>(row: T, locale: Locale) {
  const { translations, ...original } = row;
  const english = locale === "en" ? translations?.en : undefined;
  return {
    ...original,
    title: english?.title || original.title,
    description: english?.description || original.description,
    settings: english?.closedMessage || english?.customSuccessMessage ? {
      ...original.settings,
      ...(english.closedMessage ? { closedMessage: english.closedMessage } : {}),
      ...(english.customSuccessMessage ? { customSuccessMessage: english.customSuccessMessage } : {}),
    } : original.settings,
    questions: original.questions.map<LocalizedFormQuestion>((question, index) => {
      const label = english?.questions?.[index];
      if (!label) return question;
      return {
        ...question,
        title: label.title || question.title,
        description: label.description || question.description,
        scaleLowLabel: label.scaleLowLabel || question.scaleLowLabel,
        scaleHighLabel: label.scaleHighLabel || question.scaleHighLabel,
        otherOption: question.otherOption ? { ...question.otherOption, label: label.otherOptionLabel || question.otherOption.label } : undefined,
        optionLabels: label.options,
        gridRowLabels: label.gridRows,
        gridColumnLabels: label.gridColumns,
      };
    }),
  };
}
