import type { FormQuestionTranslation, FormTranslations } from "../../../../../lib/forms/translations";
import type { FormQuestion } from "../../../../../packages/native-parity/operations/management-contract";
import { Choices, Copy, Field, Section, useManagement } from "./ui";

type English = FormTranslations["en"];

export function FormTranslationFields({ english, questions, index, onIndex, onChange }: {
  english: English;
  questions: FormQuestion[];
  index: number;
  onIndex: (index: number) => void;
  onChange: (next: English) => void;
}) {
  const isEnglish = useManagement().locale === "en";
  const question = questions[index];
  const localized = english.questions?.[index] ?? {};
  const updateQuestion = (change: FormQuestionTranslation) =>
    onChange({ ...english, questions: { ...english.questions, [index]: { ...localized, ...change } } });

  const formFields = [
    ["title", "Form title", "Judul formulir"],
    ["description", "Form description", "Deskripsi formulir"],
    ["closedMessage", "Message when closed", "Pesan saat ditutup"],
    ["customSuccessMessage", "Submission confirmation", "Konfirmasi pengiriman"],
  ] as const;
  const questionFields = [
    ["title", "Question or section title", "Judul pertanyaan atau bagian"],
    ["description", "Description", "Deskripsi"],
    ...(question?.otherOption?.enabled ? [["otherOptionLabel", "Other option label", "Label pilihan lainnya"] as const] : []),
    ...(question?.type === "SCALE" ? [
      ["scaleLowLabel", "Low end of scale", "Label skala terendah"] as const,
      ["scaleHighLabel", "High end of scale", "Label skala tertinggi"] as const,
    ] : []),
  ] as const;
  const optionFields = [
    ["options", "Option labels", "Label pilihan"], ["gridRows", "Grid row labels", "Label baris kisi"],
    ["gridColumns", "Grid column labels", "Label kolom kisi"],
  ] as const;

  return <Section>
    <Copy muted>{isEnglish ? "Empty English fields use the original text." : "Kolom bahasa Inggris yang kosong memakai teks asli."}</Copy>
    {formFields.map(([key, en, id]) => <Field key={key} label={isEnglish ? en : id} multiline={key !== "title"}
      value={english[key] ?? ""} onChangeText={value => onChange({ ...english, [key]: value })} />)}
    <Choices current={String(index)} values={questions.map((item, at) => [String(at), `${at + 1}. ${item.title}`] as const)}
      onChange={value => onIndex(Number(value))} />
    {questionFields.map(([key, en, id]) => <Field key={key} label={isEnglish ? en : id} multiline={key === "description"}
      value={localized[key] ?? ""} onChangeText={value => updateQuestion({ [key]: value })} />)}
    {optionFields.map(([key, en, id]) => {
      const values = question?.[key];
      if (!values?.length) return null;
      return <Section key={key} title={isEnglish ? en : id}>
        {[...new Set(values)].filter(Boolean).map(original => (
          <Field key={original} label={original}
            value={Object.hasOwn(localized[key] ?? {}, original) ? localized[key]?.[original] ?? "" : ""}
            onChangeText={text => updateQuestion({ [key]: { ...localized[key], [original]: text } })} />
        ))}
      </Section>;
    })}
  </Section>;
}
