import { useState, type ReactNode } from "react";
import { View } from "react-native";
import {
  commaList, initialQuizScheduleMode, quizAvailability, quizValidationError,
  type BankQuestion, type QuizInput, type QuizScheduleMode, type QuizSelection, type QuizStatus,
} from "../../../../../packages/native-parity/academic/assessment";
import { addVisibleQuizQuestions, emptyQuizQuestionFilters, filterQuizQuestions, removeVisibleQuizQuestions, unchangedOrEligibleSelection,
  type PickerQuestion, type QuizQuestionFilters,
} from "../../../../../packages/native-parity/academic/assessment/quiz-picker";
import { Action, CourseDialog, Field, Ink, Picker, SearchBox, Tabs, layout } from "../courses/ui";
import { AssessmentNotice, ChoiceCheck, ConfirmAction, FlagField, Pagination, SectionRow, SelectField } from "./ui";
import { type AcademicCopy, useAcademicCopy, useAcademicLocale } from "../locale";
import { assessmentValidationMessage, useAssessmentLabels } from "./copy";

const tabs = (localize: AcademicCopy) => [
  { id: "configuration", label: localize("Pengaturan", "Settings") },
  { id: "questions", label: localize("Soal", "Question") },
] as const;

type Settings = QuizInput["settings"];
const flags = (localize: AcademicCopy) => ({
  canGoBack: localize("Izinkan kembali ke soal sebelumnya", "Allow returning to earlier questions"),
  requireAllAnswered: localize("Wajib menjawab semua soal", "Require answers to all questions"),
  shuffleQuestions: localize("Acak urutan soal", "Shuffle question order"),
  shuffleOptions: localize("Acak opsi jawaban", "Shuffle answer options"),
  showScoreImmediate: localize("Tampilkan nilai setelah dikumpulkan", "Show score after submission"),
} as const satisfies Partial<Record<keyof Settings, string>>);

export interface QuizEditorProps {
  initialValue: QuizInput;
  role: "tutor" | "admin";
  bank: readonly BankQuestion[];
  courseControl?: ReactNode;
  isSaving?: boolean;
  feedback?: ReactNode;
  onSave(input: QuizInput): void;
  onCancel(): void;
}

export function QuizEditor({ initialValue, role, bank, courseControl, isSaving, feedback, onSave, onCancel }: QuizEditorProps) {
  const localize = useAcademicCopy();
  const locale = useAcademicLocale();
  const { quizCategories } = useAssessmentLabels();
  const { simulation: _simulation, ...tutorCategories } = quizCategories;
  const [input, setInput] = useState(initialValue);
  const [scheduleMode, setScheduleMode] = useState(() => initialQuizScheduleMode(initialValue));
  const [activeTab, setTab] = useState<(ReturnType<typeof tabs>)[number]["id"]>("configuration");
  const [validation, setValidation] = useState("");
  const [discard, setDiscard] = useState(false);
  const [duration, setDuration] = useState(initialValue.timeLimitSeconds === null ? "" : String(initialValue.timeLimitSeconds / 60));
  const [attempts, setAttempts] = useState(initialValue.maxAttempts === null ? "" : String(initialValue.maxAttempts));
  const [passingScore, setPassingScore] = useState(initialValue.settings.passingScore === null ? "" : String(initialValue.settings.passingScore));
  const initialTags = initialValue.selection.mode === "distribution" ? initialValue.selection.tags.join(", ") : "";
  const [tags, setTags] = useState(initialTags);

  function update<K extends keyof QuizInput>(key: K, value: QuizInput[K]) {
    setInput((current) => ({ ...current, [key]: value }));
  }

  function setting<K extends keyof Settings>(key: K, value: Settings[K]) {
    setInput((current) => ({ ...current, settings: { ...current.settings, [key]: value } }));
  }

  function serialise(status: QuizStatus): QuizInput {
    const mode = role === "admin" ? scheduleMode : input.manualStatus === "scheduled" ? "scheduled" : "manual";
    return {
      ...input,
      title: input.title.trim(),
      ...(input.titleEn === undefined ? {} : { titleEn: input.titleEn?.trim() || null }),
      status,
      ...quizAvailability(input, mode),
      timeLimitSeconds: duration.trim() ? Number(duration) * 60 : null,
      maxAttempts: attempts.trim() ? Number(attempts) : null,
      selection: input.selection.mode === "specific" ? input.selection : { ...input.selection, tags: commaList(tags) },
      settings: { ...input.settings, passingScore: passingScore.trim() ? Number(passingScore) : null },
    };
  }

  function submit(status: QuizStatus) {
    const next = serialise(status);
    const eligible = next.selection.mode !== "specific" || unchangedOrEligibleSelection(next.selection.questionIds, existingIds, bank);
    const issue = quizValidationError(next, bank);
    setValidation(issue ? assessmentValidationMessage(issue, locale) : eligible ? "" : localize("Lepas soal yang sudah tidak dapat dipilih sebelum mengubah susunan kuis.", "Remove questions that can no longer be selected before changing the quiz."));
    if (!issue && eligible) onSave(next);
  }

  function cancel() {
    if (JSON.stringify(serialise(initialValue.status)) !== JSON.stringify(initialValue)) setDiscard(true);
    else onCancel();
  }

  const existingIds = initialValue.selection.mode === "specific" ? initialValue.selection.questionIds : [];
  const disabledIds = bank.flatMap((question) => question.quizSelectable === false && !existingIds.includes(question.id) ? [question.id] : []);
  const scheduled = role === "admin" ? scheduleMode === "scheduled" : input.manualStatus === "scheduled";

  function changeScheduleMode(mode: QuizScheduleMode) {
    setScheduleMode(mode);
    if (mode === "manual") setInput(current => ({ ...current, ...quizAvailability(current, mode) }));
  }

  return (
    <View style={layout.group}>
      <Tabs<(ReturnType<typeof tabs>)[number]["id"]> options={tabs(localize)} selected={activeTab} onSelect={setTab} testID="academic-quiz-editor-tab" />
      {activeTab === "configuration" ? (
        <View style={layout.group}>
          {courseControl}
          <Field label={localize("Judul kuis", "Quiz title")} value={input.title} onChangeText={(value) => update("title", value)} testID="academic-quiz-title" />
          <Field label={localize("Judul kuis (bahasa Inggris)", "Quiz title (English)")} value={input.titleEn ?? ""}
            onChangeText={(value) => update("titleEn", value)} maxLength={255} testID="academic-quiz-title-en" />
          <SelectField label={localize("Kategori", "Category")} options={role === "admin" ? quizCategories : tutorCategories}
            value={input.category} change={(value) => update("category", value)} />
          <SelectField label={localize("Akses", "Access")} options={{ free: localize("Gratis", "Free"), paid: localize("Berbayar", "Paid") }}
            value={input.visibility} change={(value) => update("visibility", value)} />
          {role === "admin" ? <SelectField label={localize("Mode akses", "Access mode")} options={{ manual: "Manual", scheduled: localize("Terjadwal", "Scheduled") }}
            value={scheduleMode} change={changeScheduleMode} /> : null}
          <SelectField label={localize("Ketersediaan", "availability")} options={role === "admin"
            ? scheduled ? { open: localize("Paksa buka", "Force open"), closed: localize("Paksa tutup", "Force closed"), scheduled: localize("Ikuti jadwal", "Follow schedule") } : { open: localize("Terbuka", "Open"), closed: localize("Tertutup", "Closed") }
            : { open: localize("Terbuka", "Open"), closed: localize("Tertutup", "Closed"), scheduled: localize("Terjadwal", "Scheduled") }}
            value={input.manualStatus} change={(value) => update("manualStatus", value)} />
          {scheduled ? <ScheduleFields openAt={input.openAt} closeAt={input.closeAt}
            setOpen={(value) => update("openAt", value)} setClose={(value) => update("closeAt", value)} /> : null}
          <Field label={localize("Durasi dalam menit", "Duration in minutes")} value={duration} onChangeText={setDuration} keyboardType="decimal-pad" placeholder={localize("Tanpa batas", "No limit")} />
          <Field label={localize("Batas percobaan", "Attempt limit")} value={attempts} onChangeText={setAttempts} keyboardType="number-pad" placeholder={localize("Tanpa batas", "No limit")} />
          <SelectField label={localize("Tampilkan pembahasan", "Show explanations")} options={{ immediate: localize("Setelah dikumpulkan", "After submission"), after_close: localize("Setelah kuis ditutup", "After the quiz closes"), never: localize("Jangan tampilkan", "Hide") }}
            value={input.settings.explanationRelease} change={(value) => setting("explanationRelease", value)} />
          <Field label={localize("Nilai lulus", "Passing score")} value={passingScore} onChangeText={setPassingScore} keyboardType="decimal-pad" placeholder={localize("Tanpa nilai lulus", "No passing score")} />
          {(Object.keys(flags(localize)) as Array<keyof ReturnType<typeof flags>>).map((key) => (
            <FlagField key={key} label={flags(localize)[key]} value={input.settings[key]} change={(value) => setting(key, value)} />
          ))}
          {role === "admin" ? <>
            <FlagField label={localize("Timer per soal", "Timer per question")} value={input.settings.perQuestionTimerEnabled} change={(value) => setting("perQuestionTimerEnabled", value)} />
            {input.settings.perQuestionTimerEnabled ? (
              <Field label={localize("Timer bawaan dalam detik", "Default timer in seconds")} keyboardType="number-pad"
                value={String(input.settings.defaultQuestionTimerSeconds || "")}
                onChangeText={(value) => setting("defaultQuestionTimerSeconds", Number(value))} />
            ) : null}
          </> : null}
        </View>
      ) : (
        <View style={layout.group}>
          {role === "admin" ? (
            <SelectField label={localize("Pemilihan soal", "Question selection")} value={input.selection.mode}
              options={{ specific: localize("Pilih soal", "Choose questions"), distribution: localize("Atur distribusi", "Set distribution") }}
              change={(value) => update("selection", value === "specific"
                ? { mode: "specific", questionIds: [] }
                : { mode: "distribution", count: 10, difficulty: { easy: 3, medium: 5, hard: 2 }, tags: commaList(tags) })}
            />
          ) : null}
          {input.selection.mode === "specific" ? (
            <QuestionPicker
              bank={bank} ids={input.selection.questionIds} disabledIds={disabledIds} quizAuthoring={role === "admin"} disabled={isSaving}
              change={(questionIds) => update("selection", { mode: "specific", questionIds })}
              timers={role === "admin" && input.settings.perQuestionTimerEnabled ? input.settings.perQuestionTimers : undefined}
              setTimer={(id, seconds) => {
                const timers = { ...input.settings.perQuestionTimers };
                if (seconds === "") delete timers[id];
                else timers[id] = Number(seconds);
                setting("perQuestionTimers", timers);
              }}
            />
          ) : (
            <DistributionEditor selection={input.selection} change={(value) => update("selection", value)} tags={tags} setTags={setTags} />
          )}
        </View>
      )}
      {validation ? <AssessmentNotice message={validation} error /> : null}
      {feedback}
      <View style={layout.row}>
        <Action label={initialValue.status === "draft" ? localize("Simpan draf", "Save draft") : localize("Simpan perubahan", "Save changes")} variation="default"
          onPress={() => submit(initialValue.status)} disabled={isSaving} testID="academic-quiz-save" />
        {initialValue.status === "draft" ? <Action label={localize("Terbitkan", "Publish")} onPress={() => submit("published")} disabled={isSaving} testID="academic-quiz-publish" /> : null}
        <Action label={localize("Batal", "Cancel")} onPress={cancel} disabled={isSaving} variation="ghost" testID="academic-quiz-cancel" />
      </View>
      {discard ? <ConfirmAction title={localize("Batalkan perubahan", "Discard changes")} message={localize("Perubahan yang belum disimpan akan hilang.", "Unsaved changes will be lost.")}
        confirmLabel={localize("Buang perubahan", "Discard changes")} confirmTestID="academic-quiz-confirm-cancel"
        cancel={() => setDiscard(false)} confirm={onCancel} /> : null}
    </View>
  );
}

export function ScheduleFields({ openAt, closeAt, setOpen, setClose, disabled }: {
  openAt: string | null; closeAt: string | null; setOpen(value: string): void; setClose(value: string): void; disabled?: boolean;
}) {
  const localize = useAcademicCopy();
  const placeholder = "2026-11-30T09:00+07:00";
  return <View style={layout.group}>
    <Field label={localize("Waktu buka dan zona waktu", "Opening time and time zone")} autoCapitalize="none" autoCorrect={false} placeholder={placeholder} value={openAt ?? ""} editable={!disabled} onChangeText={setOpen} />
    <Field label={localize("Waktu tutup dan zona waktu", "Closing time and time zone")} autoCapitalize="none" autoCorrect={false} placeholder={placeholder} value={closeAt ?? ""} editable={!disabled} onChangeText={setClose} />
  </View>;
}

function DistributionEditor({ selection, change, tags, setTags }: {
  selection: Extract<QuizSelection, { mode: "distribution" }>;
  change(selection: QuizSelection): void;
  tags: string;
  setTags(value: string): void;
}) {
  const { difficulties } = useAssessmentLabels();
  const localize = useAcademicCopy();
  return <View style={layout.group}>
    <Field label={localize("Jumlah soal", "Questions")} keyboardType="number-pad" value={String(selection.count || "")}
      onChangeText={(value) => change({ ...selection, count: Number(value) })} />
    {(Object.keys(difficulties) as Array<keyof typeof difficulties>).map((key) => (
      <Field key={key} label={difficulties[key]} keyboardType="number-pad" value={String(selection.difficulty[key])}
        onChangeText={(value) => change({ ...selection, difficulty: { ...selection.difficulty, [key]: Number(value) } })} />
    ))}
    <Field label={localize("Tag soal, pisahkan dengan koma", "Question tags, separated by commas")} value={tags} onChangeText={setTags} />
  </View>;
}

export function QuestionPicker({ bank, ids, change, timers, setTimer, disabledIds = [], quizAuthoring = false, disabled = false }: {
  bank: readonly PickerQuestion[];
  ids: readonly string[];
  change(ids: string[]): void;
  timers?: Readonly<Record<string, number>>;
  setTimer?(id: string, seconds: string): void;
  disabledIds?: readonly string[];
  quizAuthoring?: boolean;
  disabled?: boolean;
}) {
  const { questionTypes, difficulties } = useAssessmentLabels();
  const localize = useAcademicCopy();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [orderPage, setOrderPage] = useState(0);
  const [filters, setFilters] = useState(emptyQuizQuestionFilters);
  const [menu, setMenu] = useState<"filters" | "bulk" | null>(null);
  const filterCount = Object.values(filters).filter(Boolean).length;
  const results = filterQuizQuestions({ bank, ids, disabledIds, search: query, filters });
  const size = 10;
  const shown = Math.min(page, Math.max(0, Math.ceil(results.length / size) - 1));
  const shownOrder = Math.min(orderPage, Math.max(0, Math.ceil(ids.length / size) - 1));
  const byId = new Map(bank.map(question => [question.id, question]));
  const selected = new Set(ids);

  function move(index: number, target: number) {
    const updated = [...ids];
    [updated[index], updated[target]] = [updated[target], updated[index]];
    change(updated);
    setOrderPage(Math.floor(target / size));
  }

  function applyFilters(next: QuizQuestionFilters) {
    setFilters(next);
    setPage(0);
  }

  function bulk(next: string[]) {
    change(next);
    setMenu(null);
  }

  return (
    <View style={layout.group}>
      <SearchBox label={localize("Cari soal", "Search questions")} value={query} onChange={(value) => { setQuery(value); setPage(0); }} />
      {quizAuthoring ? <View style={layout.row}>
        <Action label={filterCount ? localize(`Filter soal (${filterCount})`, `Filter questions (${filterCount})`) : localize("Filter soal", "Filter questions")} onPress={() => setMenu("filters")}
          disabled={disabled} testID="academic-quiz-picker-filter" />
        <Action label={localize("Pilihan massal", "Bulk selection")} onPress={() => setMenu("bulk")} disabled={disabled} testID="academic-quiz-picker-bulk" />
      </View> : null}
      <Ink kind="meta" tone="muted">{ids.length} {localize("soal dipilih", "questions selected")}</Ink>
      {results.slice(shown * size, (shown + 1) * size).map((question) => {
        const checked = selected.has(question.id);
        return <SectionRow key={question.id}>
          <ChoiceCheck label={question.prompt} checked={checked} disabled={disabled || (quizAuthoring && question.quizSelectable === false && !checked)}
            testID={`academic-picker-${question.id}`}
            change={() => change(checked ? ids.filter((id) => id !== question.id) : [...ids, question.id])} />
          <Ink kind="meta" tone="muted">{questionTypes[question.type]} · {difficulties[question.difficulty]}</Ink>
        </SectionRow>;
      })}
      {!results.length ? <AssessmentNotice message={query || filterCount ? localize("Soal yang cocok tidak ditemukan.", "No questions match your filters.") : localize("Tidak ada soal yang dapat dipilih.", "No questions are available to select.")} /> : null}
      <Pagination page={shown} count={results.length} size={size} change={setPage} />
      {ids.length ? <Ink kind="heading">{localize("Urutan soal", "Question order")}</Ink> : null}
      {ids.slice(shownOrder * size, (shownOrder + 1) * size).map((id, offset) => {
        const index = shownOrder * size + offset;
        return <SectionRow key={id}>
          <Ink>{index + 1}. {byId.get(id)?.prompt ?? localize("Soal tidak tersedia", "Question unavailable")}</Ink>
          <View style={layout.row}>
            <Action label={localize("Naik", "up")} onPress={() => move(index, index - 1)} disabled={disabled || index === 0} />
            <Action label={localize("Turun", "down")} onPress={() => move(index, index + 1)} disabled={disabled || index + 1 === ids.length} />
            {!byId.has(id) ? <Action label={localize("Lepas soal", "Remove question")} disabled={disabled} onPress={() => change(ids.filter(value => value !== id))} /> : null}
          </View>
          {timers && setTimer ? <Field label={localize(`Timer soal ${index + 1} dalam detik`, `Time limit for question ${index + 1}, in seconds`)} value={timers[id]?.toString() ?? ""} disabled={disabled}
            placeholder={localize("Pakai timer bawaan", "Use default timer")} keyboardType="number-pad" onChangeText={(value) => setTimer(id, value)} /> : null}
        </SectionRow>;
      })}
      <Pagination page={shownOrder} count={ids.length} size={size} change={setOrderPage} />
      {menu === "filters" ? <QuizPickerFilters filters={filters} bank={bank} close={() => setMenu(null)} change={applyFilters} /> : null}
      {menu === "bulk" ? <CourseDialog title={localize("Pilihan massal", "Bulk selection")} onClose={() => setMenu(null)}>
        <Action label={localize("Pilih semua hasil filter", "Select all matching questions")} variation="default" testID="academic-quiz-picker-select-all"
          disabled={!results.some(question => question.quizSelectable !== false && !selected.has(question.id))}
          onPress={() => bulk(addVisibleQuizQuestions(ids, results))} />
        <Action label={localize("Lepas pilihan hasil filter", "Deselect filtered questions")} disabled={!results.some(question => selected.has(question.id))}
          onPress={() => bulk(removeVisibleQuizQuestions(ids, results))} />
        <Action label={localize("Kosongkan semua pilihan", "Clear selection")} disabled={!ids.length} onPress={() => bulk([])} />
      </CourseDialog> : null}
    </View>
  );
}

function QuizPickerFilters({ filters, bank, change, close }: {
  filters: QuizQuestionFilters; bank: readonly PickerQuestion[]; change(next: QuizQuestionFilters): void; close(): void;
}) {
  const { questionTypes, difficulties } = useAssessmentLabels();
  const localize = useAcademicCopy();
  const [draft, setDraft] = useState(filters);
  const tags = [...new Set(bank.flatMap(question => question.tags).filter(Boolean))].sort((a, b) => a.localeCompare(b, "id"));
  return <CourseDialog title={localize("Filter soal", "Filter questions")} onClose={close}>
    <SelectField label={localize("Kesulitan", "Difficulty")} options={{ "": localize("Semua tingkat", "All levels"), ...difficulties }}
      value={draft.difficulty} change={difficulty => setDraft({ ...draft, difficulty })} />
    <SelectField label={localize("Jenis soal", "Question type")} options={{ "": localize("Semua jenis", "All types"), ...questionTypes }}
      value={draft.type} change={type => setDraft({ ...draft, type })} />
    <SelectField label={localize("Asal soal", "Question origin")} options={{ "": localize("Semua asal", "All origins"), zyx_original: localize("Zyx asli", "Zyx original"), itb_example: localize("Contoh ITB", "ITB example"), historical_reference: localize("Referensi historis", "Historical reference") }}
      value={draft.origin} change={origin => setDraft({ ...draft, origin })} />
    <Picker label={localize("Topik soal", "Question topic")} selected={draft.tag} options={[{ id: "", label: localize("Semua topik", "All topics") }, ...tags.map(tag => ({ id: tag, label: tag }))]}
      onSelect={tag => setDraft({ ...draft, tag })} />
    <SelectField label={localize("Status soal", "Question status")} options={{ "": localize("Semua status", "All statuses"), published: localize("Terbit", "Published"), generated: localize("Draf", "Draft"), flagged: localize("Ditandai", "Bookmarked") }}
      value={draft.status} change={status => setDraft({ ...draft, status })} />
    <ChoiceCheck label={localize("Hanya soal yang dipilih", "Selected questions only")} checked={draft.selectedOnly} change={() => setDraft({ ...draft, selectedOnly: !draft.selectedOnly })} />
    <View style={layout.row}>
      <Action label={localize("Atur ulang", "Reset")} variation="ghost" onPress={() => setDraft(emptyQuizQuestionFilters)} />
      <Action label={localize("Terapkan", "Apply")} variation="default" onPress={() => { change(draft); close(); }} />
    </View>
  </CourseDialog>;
}
