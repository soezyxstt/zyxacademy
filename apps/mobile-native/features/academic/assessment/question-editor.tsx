import { useState, type ReactNode } from "react";
import { View } from "react-native";
import {
  commaList, questionValidationError,
  type BankQuestionInput, type Difficulty, type QuestionEnglish, type QuestionInput, type TryoutQuestionInput,
} from "../../../../../packages/native-parity/academic/assessment";
import { Action, Field, Ink, layout } from "../courses/ui";
import { AssessmentNotice, ChoiceCheck, FlagField, SectionRow, SelectField } from "./ui";
import { useAcademicCopy, useAcademicLocale } from "../locale";
import { assessmentValidationMessage, useAssessmentLabels } from "./copy";

type SharedProps = { busy: boolean; cancel(): void; feedback?: ReactNode };
type QuestionEditorProps = SharedProps & (
  | { bank: true; initial?: BankQuestionInput; save(input: BankQuestionInput): void }
  | { bank: false; initial?: TryoutQuestionInput; order: number; save(input: TryoutQuestionInput): void }
);

export function QuestionEditor(props: QuestionEditorProps) {
  const { questionTypes, difficulties } = useAssessmentLabels();
  const localize = useAcademicCopy();
  const locale = useAcademicLocale();
  const { initial, bank, busy, cancel, feedback } = props;
  const [fields, setFields] = useState<QuestionInput>(initial ?? {
    prompt: "", type: "multiple_choice", options: ["", "", "", ""], correctIndices: [], acceptableAnswers: [],
  });
  const [difficulty, setDifficulty] = useState(props.bank ? props.initial?.difficulty ?? "medium" : "medium");
  const [explanation, setExplanation] = useState(initial?.explanation ?? "");
  const [tags, setTags] = useState(props.bank ? props.initial?.tags.join(", ") ?? "" : "");
  const [order, setOrder] = useState(props.bank ? "" : String(props.initial?.order ?? props.order));
  const [acceptsFile, setAcceptsFile] = useState(props.bank ? false : props.initial?.acceptsFile ?? false);
  const [accepted, setAccepted] = useState(initial?.acceptableAnswers.join(", ") ?? "");
  const [validation, setValidation] = useState("");
  const [showEnglish, setShowEnglish] = useState(Boolean(initial?.english));
  const [english, setEnglish] = useState<QuestionEnglish | null | undefined>(initial?.english);
  const [englishChanged, setEnglishChanged] = useState(false);
  const choice = fields.type === "multiple_choice" || fields.type === "multiple_choices";
  const visibleOptions = fields.options.length ? fields.options : ["", "", "", ""];

  function updateEnglish(patch: Partial<QuestionEnglish>) {
    setEnglishChanged(true);
    setEnglish((current) => ({ ...current, ...patch }));
  }

  function save() {
    const promptEn = english?.prompt?.trim();
    const explanationEn = english?.explanation?.trim();
    const optionsEn = choice && english?.options
      ? fields.options.map((_, index) => english.options?.[index]?.trim() || null)
      : undefined;
    const translated = promptEn || explanationEn || optionsEn?.some(Boolean) ? {
      ...(promptEn ? { prompt: promptEn } : {}),
      ...(explanationEn ? { explanation: explanationEn } : {}),
      ...(optionsEn?.some(Boolean) ? { options: optionsEn } : {}),
    } : null;
    const input: QuestionInput = {
      ...fields,
      prompt: fields.prompt.trim(),
      options: choice ? fields.options : [],
      correctIndices: choice ? fields.correctIndices : [],
      acceptableAnswers: fields.type === "short_answer" ? commaList(accepted) : [],
      english: englishChanged ? translated : undefined,
    };
    const issue = questionValidationError(input);
    setValidation(issue ? assessmentValidationMessage(issue, locale) : "");
    if (issue) return;
    if (props.bank) props.save({ ...input, explanation: explanation.trim(), difficulty, tags: commaList(tags) });
    else props.save({ ...input, order: Number(order), acceptsFile: fields.type === "essay" && acceptsFile,
      ...(explanation || initial?.explanation ? { explanation: explanation.trim() } : {}) });
  }

  return (
    <View style={layout.group}>
      <Field label={localize("Pertanyaan", "Question")} value={fields.prompt} editable={!busy} onChangeText={(prompt) => setFields({ ...fields, prompt })} multiline testID="academic-question-prompt" />
      <SelectField label={localize("Jenis soal", "Question type")} value={fields.type} options={questionTypes} disabled={busy}
        change={(type) => setFields({ ...fields, type, correctIndices: [] })} />
      {choice ? <>
        {visibleOptions.map((option, index) => (
          <SectionRow key={index}>
            <Field label={localize(`Opsi ${index + 1}`, `Option ${index + 1}`)} value={option} editable={!busy} onChangeText={(value) => {
              const options = fields.options.length ? [...fields.options] : ["", "", "", ""];
              options[index] = value;
              setFields({ ...fields, options });
            }} />
            <ChoiceCheck label={localize(`Opsi ${index + 1} benar`, `Option ${index + 1} is correct`)} checked={fields.correctIndices.includes(index)} disabled={busy} change={() => {
              const marked = fields.correctIndices.includes(index);
              const correctIndices = marked ? fields.correctIndices.filter((item) => item !== index)
                : fields.type === "multiple_choice" ? [index] : [...fields.correctIndices, index];
              setFields({ ...fields, correctIndices });
            }} />
          </SectionRow>
        ))}
        <View style={layout.row}><Action label={localize("Tambah opsi", "Add option")} disabled={busy} onPress={() => setFields({
          ...fields, options: [...(fields.options.length ? fields.options : ["", "", "", ""]), ""],
        })} /></View>
      </> : null}
      {fields.type === "short_answer" ? <Field label={localize("Jawaban yang diterima, pisahkan dengan koma", "Accepted answers, separated by commas")} value={accepted} editable={!busy} onChangeText={setAccepted} /> : null}
      {showEnglish ? <>
        <Field label={localize("Pertanyaan (bahasa Inggris)", "Question (English)")} value={english?.prompt ?? ""}
          editable={!busy} multiline maxLength={32000} onChangeText={(prompt) => updateEnglish({ prompt })} />
        {choice ? visibleOptions.map((_, index) => (
          <Field key={index} label={localize(`Opsi ${index + 1} (bahasa Inggris)`, `Option ${index + 1} (English)`)}
            value={english?.options?.[index] ?? ""} editable={!busy} maxLength={8000}
            onChangeText={(value) => updateEnglish({ options: visibleOptions.map((__, position) => position === index ? value : english?.options?.[position] ?? null) })} />
        )) : null}
        <Field label={localize("Pembahasan (bahasa Inggris)", "Explanation (English)")} value={english?.explanation ?? ""}
          editable={!busy} multiline maxLength={64000} onChangeText={(value) => updateEnglish({ explanation: value })} />
      </> : <Action label={localize("Tambah terjemahan bahasa Inggris", "Add English translation")} disabled={busy}
        onPress={() => setShowEnglish(true)} />}
      {bank ? <>
        <SelectField<Difficulty> label={localize("Tingkat kesulitan", "Difficulty")} value={difficulty} options={difficulties} disabled={busy} change={setDifficulty} />
        <Field label={localize("Tag, pisahkan dengan koma", "Tags, separated by commas")} value={tags} editable={!busy} onChangeText={setTags} />
      </> : <>
        <Field label={localize("Urutan soal", "Question order")} value={order} onChangeText={setOrder} keyboardType="number-pad" />
        {fields.type === "essay" ? <FlagField label={localize("Izinkan lampiran", "Allow attachments")} value={acceptsFile} change={setAcceptsFile} /> : null}
      </>}
      <Field label={localize("Pembahasan", "Explanation")} value={explanation} editable={!busy} onChangeText={setExplanation} multiline />
      {validation ? <AssessmentNotice error message={validation} /> : null}
      {feedback}
      <View style={layout.row}>
        <Action label={localize("Simpan soal", "Save question")} variation="default" disabled={busy} onPress={save} testID="academic-question-save" />
        <Action label={localize("Batal", "Cancel")} variation="ghost" disabled={busy} onPress={cancel} />
      </View>
    </View>
  );
}

export function QuestionContent({ question }: { question: QuestionInput & { explanation?: string; sourceEventName?: string } }) {
  const { questionTypes } = useAssessmentLabels();
  const localize = useAcademicCopy();
  const english = useAcademicLocale() === "en" ? question.english : null;
  const explanation = english?.explanation ?? question.explanation;
  return (
    <View style={layout.compact}>
      <Ink kind="strong">{english?.prompt ?? question.prompt}</Ink>
      <Ink kind="meta" tone="muted">{questionTypes[question.type]}{question.sourceEventName ? ` · ${question.sourceEventName}` : ""}</Ink>
      {question.options.map((option, index) => <Ink key={index}>{english?.options?.[index] ?? option}{question.correctIndices.includes(index) ? localize(" · Benar", " · Correct") : ""}</Ink>)}
      {question.acceptableAnswers.length ? <Ink>{localize("Jawaban diterima: ", "Accepted answers: ")}{question.acceptableAnswers.join(", ")}</Ink> : null}
      {explanation ? <Ink>{explanation}</Ink> : null}
    </View>
  );
}
