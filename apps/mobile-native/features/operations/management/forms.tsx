import { formCategoryLabels, formQuestionLabels } from "./form-labels";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useProtectedInteraction } from "../../../routing/protected-interaction";
import { View } from "react-native";
import { formAttachmentUrl } from "../../../../../lib/forms/attachment";
import { FormSheets } from "./form-sheets";
import { FormImagePreview } from "./form-image-preview";
import { FormAttachment } from "./form-attachment";
import { useFormPreviewFiles } from "./form-preview-files";
import { createStandardFormQuestions } from "../../../../../lib/forms/standard-template";
import { buildFormSteps, formFileSizeLimitMb, formQuestionNumbers, isEmptyFormAnswer } from "../../../../../lib/forms/presentation";
import { formTranslationDraft, presentPublicForm, remapFormQuestionTranslations } from "../../../../../lib/forms/translations";
import { formChoiceLabel } from "../../../../../packages/forms/labels";
import { ManagementFailure, newForm, newQuestion, validateForm, validateFormSettings, type FormDefinition, type FormDetails, type FormFields, type FormQuestion, type FormSettings } from "../../../../../packages/native-parity/operations/management-contract";
import { formAcceptanceChanged, sameDraftValue } from "../../../../../packages/native-parity/operations/management-revisions";
import { FormPresets } from "./form-presets";
import { PublishedFormActions } from "./form-copy";
import { FormQuestionDistribution } from "./form-distribution";
import { FormTranslationFields } from "./form-translations";
import { RevisionReview } from "./revisions";
import { Action, Choices, Confirm, Copy, Feedback, Field, Heading, Item, LoadState, Screen, Section, Sections, formatTimestamp, styles, useAction, useDraft, useManagement, useRead, type Confirmation } from "./ui";

const optionTypes: ReadonlySet<FormQuestion["type"]> = new Set(["RADIO", "CHECKBOX", "DROP_DOWN"]);
const nonAnswers = (q: FormQuestion) => q.type === "SECTION" || q.type === "STATEMENT";
const fileSizeOptions = [5, 10, 25, 50];
const otherChoice = "\uE000__other__";

function formFields(form: FormDefinition): FormFields {
  return { title: form.title, description: form.description, slug: form.slug, category: form.category, questions: form.questions, settings: form.settings, translations: form.translations };
}

export function FormBuilderRoute({ id, tab }: { id?: string; tab?: string }) {
  const { locale, navigate } = useManagement();
  // The native builder also keeps publication separate from preview and draft edits.
  const read = useRead("form", id ?? "", Boolean(id));
  if (!id || read.data) return <FormBuilder form={read.data?.form} initialTab={tab} />;
  return <Screen title={locale === "en" ? "Forms" : "Formulir"} back={{ label: locale === "en" ? "Forms" : "Formulir", run: () => navigate("/admin/forms?tab=forms") }}><LoadState {...read} retry={read.reload} /></Screen>;
}

function FormBuilder({ form, initialTab }: { form?: FormDefinition; initialTab?: string }) {
  const { navigate, client, locale, pickFormImage } = useManagement();
  const { canInteract } = useProtectedInteraction();
  const focused = useRef(false);
  const upload = useRef<AbortController | null>(null);
  const [uploadingIndex, setUploadingIndex] = useState<number | null>(null);
  const [imageError, setImageError] = useState<{ index: number; message: string } | null>(null);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    setUploadingIndex(null);
    return () => { focused.current = false; upload.current?.abort(); upload.current = null; };
  }, [form?.id]));
  const builderTabs = [["builder", locale === "en" ? "Question editor" : "Editor pertanyaan"], ["preview", locale === "en" ? "Preview" : "Pratinjau"], ["english", "English"], ["settings", locale === "en" ? "Settings" : "Pengaturan"], ["forms", locale === "en" ? "Published forms" : "Daftar terbit"]] as const;
  const [tab, setTab] = useState<typeof builderTabs[number][0]>(builderTabs.find(([key]) => key === initialTab)?.[0] ?? "builder");
  const number = new Intl.NumberFormat(locale);
  const [search, setSearch] = useState("");
  const [activeQuestion, setActiveQuestion] = useState(0);
  const [previewLanguage, setPreviewLanguage] = useState<"id" | "en">(locale);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [reading, setReading] = useState(false);
  const read = useRead("forms", undefined, tab === "forms");
  const action = useAction();
  const draft = useDraft<FormFields>(`forms:${form?.id ?? "new"}`, form ? formFields(form) : newForm(), form?.revision);
  const [responseCount, setResponseCount] = useState(form?.totalResponses ?? 0);
  const [needsReview, setNeedsReview] = useState(Boolean(form && form.revision !== draft.revision));
  const [latest, setLatest] = useState<FormDefinition | null>(() => needsReview ? form ?? null : null);
  const mustReview = needsReview || (action.error instanceof ManagementFailure && action.error.code === "conflict");
  const lockedQuestionsChanged = responseCount > 0 && !sameDraftValue(draft.value.questions, draft.baseline.questions);
  const value = draft.value;
  const imageScope = useRef({ value, tab, actionBusy: action.busy, responseCount, mustReview });
  useLayoutEffect(() => { imageScope.current = { value, tab, actionBusy: action.busy, responseCount, mustReview }; });

  async function uploadQuestionImage(index: number) {
    if (!pickFormImage || upload.current || responseCount || mustReview || action.busy || !focused.current || !canInteract()) return;
    const original = value.questions[index];
    if (!original || original.type === "SECTION") return;
    const controller = new AbortController();
    upload.current = controller;
    setUploadingIndex(index);
    setImageError(null);
    const current = () => {
      const scope = imageScope.current;
      return focused.current && upload.current === controller && !controller.signal.aborted && scope.tab === "builder" &&
        !scope.actionBusy && !scope.responseCount && !scope.mustReview && scope.value.questions[index] === original && canInteract();
    };
    try {
      const result = await pickFormImage({ draft: { route: "/admin/forms", locale, draftId: `form:${form?.id ?? "new"}:${index}` },
        formTitle: value.title, questionIndex: index, signal: controller.signal, isCurrent: current });
      if (!current() || result.status === "cancelled") return;
      if (result.status === "uploaded") {
        draft.update(fields => ({ ...fields, questions: fields.questions.map((question, at) =>
          at === index && question === original ? { ...question, imageUrl: result.url } : question) }));
        return;
      }
      setImageError({ index, message: {
        unavailable: locale === "en" ? "Could not select an image." : "Gambar belum dapat dipilih.", type: locale === "en" ? "Choose a JPEG, PNG, WebP, or GIF image." : "Pilih gambar JPEG, PNG, WebP, atau GIF.",
        size: locale === "en" ? "Image size must be 50 MB or smaller." : "Ukuran gambar maksimal 50 MB.", forbidden: locale === "en" ? "An admin session is required to upload an image." : "Sesi Admin diperlukan untuk mengunggah gambar.",
        uncertain: locale === "en" ? "Upload status is unknown. Check the question image before selecting it again." : "Hasil unggahan belum diketahui. Periksa lampiran gambar sebelum memilih ulang.",
      }[result.status] });
    } catch {
      if (current()) setImageError({ index, message: locale === "en" ? "Could not upload the image." : "Gambar belum dapat diunggah." });
    } finally {
      if (upload.current === controller) { upload.current = null; setUploadingIndex(null); }
    }
  }

  const edit = <K extends keyof FormFields>(key: K, next: FormFields[K]) => { if (!action.busy) draft.change({ ...value, [key]: next }); };
  const changeQuestions = (questions: FormQuestion[], previousIndices: number[]) => {
    if (action.busy) return;
    const translations = value.translations && { en: remapFormQuestionTranslations(value.translations.en, previousIndices) };
    draft.change({ ...value, questions, translations });
  };
  const questionEdit = (index: number, changes: Partial<FormQuestion>) => {
    setActiveQuestion(index);
    edit("questions", value.questions.map((question, order) => order === index ? { ...question, ...changes } : question));
  };
  const insertAfter = (index: number, question: FormQuestion) => {
    const at = Math.min(index + 1, value.questions.length);
    const indices = value.questions.map((_, position) => position);
    indices.splice(at, 0, -1);
    changeQuestions([...value.questions.slice(0, at), question, ...value.questions.slice(at)], indices);
    setActiveQuestion(at);
  };
  const move = (index: number, amount: number) => {
    const items = [...value.questions];
    const indices = value.questions.map((_, position) => position);
    [items[index], items[index + amount]] = [items[index + amount], items[index]];
    [indices[index], indices[index + amount]] = [indices[index + amount], indices[index]];
    changeQuestions(items, indices);
    setActiveQuestion(index + amount);
  };

  function applyStandardPreset() {
    const apply = () => { changeQuestions(createStandardFormQuestions(), []); setActiveQuestion(0); };
    const edited = value.questions.length !== 1 || Boolean(value.questions[0].title.trim() || value.questions[0].description?.trim());
    if (edited) setConfirmation({ title: locale === "en" ? "Replace the question list?" : "Ganti daftar pertanyaan?", description: locale === "en" ? "The 12-question-type preset will replace the draft questions." : "Preset 12 jenis soal akan mengganti pertanyaan yang ada di draf.", label: locale === "en" ? "Load preset" : "Muat preset", run: apply });
    else apply();
  }

  function submit() {
    if (mustReview || lockedQuestionsChanged) return;
    const translations = value.translations ? formTranslationDraft(value.translations.en, value.questions) : value.translations;
    const expectedRevision = draft.revision;
    if (tab === "english" && form && expectedRevision) {
      if (!sameDraftValue(value.questions, draft.baseline.questions)) {
        return action.setError(new ManagementFailure("invalid", locale === "en"
          ? "Save changes to the original questions before saving the translations."
          : "Simpan perubahan pada pertanyaan asli sebelum menyimpan terjemahan."));
      }
      return void action.run({ type: "form.translations", id: form.id, revision: expectedRevision, translations: translations ?? null }, result => {
        draft.resolve({ ...value, translations }, { ...draft.baseline, translations }, result.revision ?? expectedRevision);
      });
    }
    const error = validateForm(value, locale);
    if (error) { setTab("builder"); return action.setError(new ManagementFailure("invalid", error)); }
    const fields = { ...value, translations };
    const doSave = () => action.run({ type: "form.save", id: form?.id, revision: draft.revision, fields }, result => {
      draft.saved(fields, result.revision);
      if (!form) {
        // Following creation, the web switches to the form list.
        navigate("/admin/forms?tab=forms");
      }
      read.reload();
    });
    if (form && formAcceptanceChanged(draft.baseline.settings, value.settings)) {
      setConfirmation({ title: locale === "en" ? "Change response availability?" : "Ubah penerimaan respons?", description: locale === "en" ? "The change applies to the public form." : "Perubahan berlaku pada halaman formulir.", label: locale === "en" ? "Save changes" : "Simpan perubahan", run: doSave });
    } else if (form) void doSave();
    else setConfirmation({ title: locale === "en" ? "Publish form?" : "Publikasikan formulir?", description: locale === "en" ? `${value.title} will be available through the form link.` : `${value.title} akan dapat diakses melalui tautan formulir.`, label: locale === "en" ? "Publish" : "Publikasikan", run: doSave });
  }

  function deleteForm(item: FormDefinition) {
    setConfirmation({ title: locale === "en" ? "Delete form?" : "Hapus formulir?", description: locale === "en" ? `${item.title} will be removed from the form list.` : `Formulir ${item.title} akan dihapus dari daftar.`, label: locale === "en" ? "Delete form" : "Hapus formulir", danger: true,
      run: () => void action.run({ type: "form.delete", id: item.id, revision: item.revision }, read.reload, locale === "en" ? "Form deleted." : "Formulir dihapus."),
    });
  }

  async function inspectLatest() {
    if (!form || reading) return;
    setNeedsReview(true);
    setReading(true);
    try {
      const { form: saved } = await client.read("form", form.id);
      setResponseCount(saved.totalResponses);
      setLatest(saved);
    }
    catch (error) { action.setError(error); }
    finally { setReading(false); }
  }

  const listedForms = read.data?.filter(item => `${item.title} ${item.slug} ${item.description}`.toLocaleLowerCase().includes(search.toLocaleLowerCase().trim()));
  return <Screen title={locale === "en" ? "Forms" : "Formulir"}>
    <Sections values={builderTabs} current={tab} onChange={setTab} />
    {tab !== "forms" && <View style={styles.row}><Action variant="default" onPress={submit} busy={action.busy} disabled={mustReview || lockedQuestionsChanged || uploadingIndex !== null}>{form ? (locale === "en" ? "Save changes" : "Simpan perubahan") : (locale === "en" ? "Publish form" : "Publikasikan formulir")}</Action>
      {form && <Action onPress={() => navigate("/admin/forms?tab=forms")}>{locale === "en" ? "Cancel" : "Batal"}</Action>}
    </View>}
    <Feedback {...action} />
    {mustReview && !latest && form && <Action onPress={inspectLatest} busy={reading}>{locale === "en" ? "Load latest revision" : "Muat revisi terbaru"}</Action>}
    {latest && <RevisionReview key={latest.revision} baseline={draft.baseline} local={value} saved={formFields(latest)}
      onClose={() => setLatest(null)} onResolve={fields => {
        draft.resolve(fields, formFields(latest), latest.revision);
        setNeedsReview(false);
        setLatest(null);
        action.setError(undefined);
      }} />}
    {lockedQuestionsChanged && !mustReview && <Section>
      <Copy status="error">{locale === "en" ? "This form has responses. Use the saved questions to save your other changes." : "Formulir sudah menerima respons. Simpan perubahan lain dengan susunan pertanyaan tersimpan."}</Copy>
      <Action onPress={() => setConfirmation({ title: locale === "en" ? "Use saved questions?" : "Gunakan pertanyaan tersimpan?", description: locale === "en" ? "The draft questions will revert to the saved revision." : "Susunan pertanyaan pada draf akan dikembalikan ke revisi tersimpan.", label: locale === "en" ? "Use saved questions" : "Gunakan pertanyaan tersimpan", run: () => edit("questions", draft.baseline.questions) })}>{locale === "en" ? "Use saved questions" : "Gunakan pertanyaan tersimpan"}</Action>
    </Section>}
    {tab === "builder" && <>
      <Field label={locale === "en" ? "Form title" : "Judul formulir"} value={value.title} onChangeText={next => edit("title", next)} />
      <Field label={locale === "en" ? "Description" : "Deskripsi"} multiline value={value.description} onChangeText={next => edit("description", next)} />
      <Field label={locale === "en" ? "Link slug" : "Slug tautan"} value={value.slug} onChangeText={next => edit("slug", next)} autoCapitalize="none" />
      <Copy strong>{locale === "en" ? "Category" : "Kategori"}</Copy><Choices values={Object.entries(formCategoryLabels[locale]) as [FormFields["category"], string][]} current={value.category} onChange={next => edit("category", next)} />
      <FormPresets fields={value} questionsLocked={responseCount > 0} disabled={action.busy || mustReview}
        onApply={fields => {
          const translations = fields.translations && !sameDraftValue(fields.questions, value.questions)
            ? { en: { ...fields.translations.en, questions: undefined } } : fields.translations;
          draft.change({ ...fields, translations });
          setActiveQuestion(0);
        }} />
      {!responseCount && <View style={styles.row}><Action disabled={action.busy || mustReview} onPress={applyStandardPreset}>{locale === "en" ? "12-question-type preset" : "Preset 12 jenis soal"}</Action></View>}
      {responseCount > 0 && <Copy muted>{locale === "en" ? "Questions with saved responses are retained." : "Pertanyaan dengan respons tersimpan dipertahankan."}</Copy>}
      {value.questions.map((question, index) => <Section key={index} title={`${index + 1}. ${formQuestionLabels[locale][question.type]}`}>
        {pickFormImage && question.imageUrl ? <FormImagePreview url={question.imageUrl} label={question.title} /> : null}
        {responseCount > 0 ? <Copy>{question.title}</Copy> : <>
        <Field label={nonAnswers(question) ? (locale === "en" ? "Title" : "Judul") : (locale === "en" ? "Question text" : "Teks pertanyaan")} value={question.title} onFocus={() => setActiveQuestion(index)} onChangeText={next => questionEdit(index, { title: next })} />
        {!nonAnswers(question) && <>
          <Choices current={question.type} values={(Object.entries(formQuestionLabels[locale]) as [FormQuestion["type"], string][]).filter(([type]) => type !== "SECTION" && type !== "STATEMENT")} onChange={type => questionEdit(index, { type })} />
          <Toggle label={locale === "en" ? "Required" : "Wajib diisi"} value={question.required ?? false} onChange={next => questionEdit(index, { required: next })} />
        </>}
        <QuestionOptions question={question} edit={next => questionEdit(index, next)} />
        {question.type !== "SECTION" && (pickFormImage || question.imageUrl) ? <>
          <View style={styles.row}>
            {pickFormImage ? <Action busy={uploadingIndex === index} disabled={mustReview || action.busy || uploadingIndex !== null}
              onPress={() => void uploadQuestionImage(index)} testID={`admin-form-upload-image-${index}`}>
              {question.imageUrl ? (locale === "en" ? "Replace image" : "Ganti gambar") : (locale === "en" ? "Upload image" : "Unggah gambar")}
            </Action> : null}
            {question.imageUrl ? <Action disabled={action.busy || uploadingIndex !== null}
              onPress={() => questionEdit(index, { imageUrl: undefined })}>{locale === "en" ? "Remove image" : "Hapus gambar"}</Action> : null}
          </View>
          {imageError?.index === index ? <Copy status="error">{imageError.message}</Copy> : null}
        </> : null}
        <View style={styles.row}>
          <Action disabled={index === 0} onPress={() => move(index, -1)}>{locale === "en" ? "Move up" : "Naik"}</Action>
          <Action disabled={index === value.questions.length - 1} onPress={() => move(index, 1)}>{locale === "en" ? "Move down" : "Turun"}</Action>
          <Action onPress={() => insertAfter(index, { ...question })}>{locale === "en" ? "Duplicate" : "Duplikat"}</Action>
          <Action disabled={value.questions.length === 1} onPress={() => {
            changeQuestions(value.questions.filter((_, order) => order !== index), value.questions.flatMap((_, order) => order === index ? [] : [order]));
            setActiveQuestion(Math.max(0, index - 1));
          }}>{locale === "en" ? "Delete" : "Hapus"}</Action>
        </View>
        </>}
      </Section>)}
      {!responseCount && <View style={styles.row}>
        <Action onPress={() => insertAfter(activeQuestion, newQuestion())}>{locale === "en" ? "Add question" : "Tambah pertanyaan"}</Action>
        <Action onPress={() => insertAfter(activeQuestion, { title: "", type: "STATEMENT" })}>{locale === "en" ? "Add statement" : "Tambah pernyataan"}</Action>
        <Action onPress={() => insertAfter(activeQuestion, { title: "Bagian baru", type: "SECTION" })}>{locale === "en" ? "Add section" : "Tambah bagian"}</Action>
      </View>}
    </>}
    {tab === "english" && <FormTranslationFields english={value.translations?.en ?? {}} questions={value.questions}
      index={activeQuestion} onIndex={setActiveQuestion} onChange={en => edit("translations", { en })} />}
    {tab === "preview" && <>
      <Choices current={previewLanguage} values={[["id", "Bahasa Indonesia"], ["en", "English"]]} onChange={setPreviewLanguage} />
      <FormPreview fields={value} language={previewLanguage} />
    </>}
    {tab === "settings" && <>
      <FormPresets fields={value} settingsOnly disabled={action.busy || mustReview} onApply={fields => edit("settings", fields.settings)} />
      <Settings settings={value.settings} update={next => edit("settings", next)} />
    </>}
    {tab === "forms" && <>
      <Field label={locale === "en" ? "Search forms" : "Cari formulir"} value={search} onChangeText={setSearch} />
      <LoadState {...read} retry={read.reload} />
      {listedForms && <Section>
        {!listedForms.length && <Copy muted>{locale === "en" ? "No matching forms." : "Belum ada formulir yang sesuai."}</Copy>}
        {listedForms.map(item => <Item key={item.id} title={item.title} meta={locale === "en" ? `${formCategoryLabels[locale][item.category]} · Responses: ${number.format(item.totalResponses)}` : `${formCategoryLabels[locale][item.category]} · ${number.format(item.totalResponses)} respons`}
          onPress={() => navigate(`/admin/forms/${encodeURIComponent(item.id)}`)} actions={<>
            <PublishedFormActions key={JSON.stringify([item.id, item.slug])} id={item.id} slug={item.slug} />
            <Action onPress={() => navigate(`/admin/forms?edit=${encodeURIComponent(item.id)}`)}>{locale === "en" ? "Edit" : "Sunting"}</Action>
            <Action onPress={() => deleteForm(item)} disabled={action.busy} variant="destructive">{locale === "en" ? "Delete" : "Hapus"}</Action>
          </>} />)}
      </Section>}
    </>}
    <Confirm value={confirmation} onClose={() => setConfirmation(null)} />
  </Screen>;
}

function LineField({ label, value, onChange }: { label: string; value?: string[]; onChange: (value: string[]) => void }) {
  const { locale } = useManagement();
  return <Field label={label} value={value?.join("\n") ?? ""} onChangeText={next => onChange(next.split("\n"))} multiline placeholder={locale === "en" ? "One choice per line" : "Satu pilihan per baris"} />;
}

function QuestionOptions({ question, edit }: { question: FormQuestion; edit: (changes: Partial<FormQuestion>) => void }) {
  const { locale } = useManagement();
  const showDescription = nonAnswers(question) || (question.showDescription ?? Boolean(question.description?.trim()));
  const canAddOther = question.type === "RADIO" || question.type === "CHECKBOX";
  const fileSize = formFileSizeLimitMb(question.maxFileSizeMb);
  const availableFileSizes = fileSizeOptions.includes(fileSize) ? fileSizeOptions : [fileSize, ...fileSizeOptions];
  return <>
    {showDescription && <Field label={locale === "en" ? "Description" : "Deskripsi"} value={question.description ?? ""} onChangeText={description => edit({ description })} multiline />}
    {!nonAnswers(question) && <View style={styles.row}>
      <Action onPress={() => edit({ showDescription: !showDescription })}>{showDescription ? (locale === "en" ? "Hide description" : "Sembunyikan deskripsi") : (locale === "en" ? "Show description" : "Tampilkan deskripsi")}</Action>
      {optionTypes.has(question.type) && <Action onPress={() => edit({ shuffleOptions: !question.shuffleOptions })}>
        {question.shuffleOptions ? (locale === "en" ? "Turn off choice shuffling" : "Nonaktifkan pengacakan pilihan") : (locale === "en" ? "Shuffle answer choices" : "Acak pilihan jawaban")}
      </Action>}
    </View>}
    {optionTypes.has(question.type) && <>
      <LineField label={locale === "en" ? "Answer choices" : "Pilihan jawaban"} value={question.options} onChange={options => edit({ options })} />
      {(canAddOther || question.otherOption?.enabled) && <Action onPress={() => edit({ otherOption: {
        enabled: !question.otherOption?.enabled, label: question.otherOption?.label || "Lainnya",
      } })}>{question.otherOption?.enabled ? (locale === "en" ? `Remove choice ${question.otherOption.label}` : `Hapus pilihan ${question.otherOption.label}`) : (locale === "en" ? "Add an Other choice" : "Tambah pilihan Lainnya")}</Action>}
    </>}
    {question.type === "SCALE" && <>
      <Field label={locale === "en" ? `Scale label ${question.scaleLow ?? 1}` : `Label skala ${question.scaleLow ?? 1}`} value={question.scaleLowLabel ?? ""} onChangeText={scaleLowLabel => edit({ scaleLowLabel })} />
      <Field label={locale === "en" ? `Scale label ${question.scaleHigh ?? 5}` : `Label skala ${question.scaleHigh ?? 5}`} value={question.scaleHighLabel ?? ""} onChangeText={scaleHighLabel => edit({ scaleHighLabel })} />
    </>}
    {question.type === "FILE_UPLOAD" && <View style={styles.field}>
      <Copy strong>{locale === "en" ? "Maximum file size" : "Maksimal ukuran berkas"}</Copy>
      <Choices current={String(fileSize)} values={availableFileSizes.map(size => [String(size), `${size} MB`] as const)} onChange={size => edit({ maxFileSizeMb: Number(size) })} />
    </View>}
    {question.type.startsWith("GRID_") && <>
      <LineField label={locale === "en" ? "Grid rows" : "Baris kisi"} value={question.gridRows} onChange={gridRows => edit({ gridRows })} />
      <LineField label={locale === "en" ? "Grid columns" : "Kolom kisi"} value={question.gridColumns} onChange={gridColumns => edit({ gridColumns })} />
    </>}
  </>;
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  const { locale } = useManagement();
  return <View style={styles.field}><Copy strong>{label}</Copy><Choices current={value ? "on" : "off"} values={[["on", locale === "en" ? "Yes" : "Ya"], ["off", locale === "en" ? "No" : "Tidak"]]} onChange={next => onChange(next === "on")} /></View>;
}

function Settings({ settings, update }: { settings: FormSettings; update: (settings: FormSettings) => void }) {
  const { locale } = useManagement();
  const edit = <K extends keyof FormSettings>(key: K, value: FormSettings[K]) => update({ ...settings, [key]: value });
  return <>
    <Section title={locale === "en" ? "Status and schedule" : "Status dan jadwal"}>
      <Toggle label={locale === "en" ? "Accept responses" : "Terima respons"} value={settings.acceptingResponses ?? true} onChange={next => edit("acceptingResponses", next)} />
      <Field label={locale === "en" ? "Opening time" : "Jadwal buka"} value={settings.openAt ?? ""} placeholder="2026-12-01T09:00:00+07:00" autoCapitalize="none" onChangeText={next => edit("openAt", next)} />
      <Field label={locale === "en" ? "Closing time" : "Jadwal tutup"} value={settings.closeAt ?? ""} placeholder="2026-12-01T16:00:00+07:00" autoCapitalize="none" onChangeText={next => edit("closeAt", next)} />
      <Field label={locale === "en" ? "Closed message" : "Pesan saat ditutup"} value={settings.closedMessage ?? ""} onChangeText={next => edit("closedMessage", next)} />
    </Section>
    <Section title={locale === "en" ? "Email and authentication" : "Email dan autentikasi"}>
      <Copy strong>{locale === "en" ? "Collect email addresses" : "Kumpulkan alamat email"}</Copy><Choices values={[["none", locale === "en" ? "No" : "Tidak"], ["input", locale === "en" ? "Manual entry" : "Masukan manual"], ["verified", locale === "en" ? "Verified" : "Terverifikasi"]]} current={settings.collectEmail ?? "none"} onChange={next => edit("collectEmail", next)} />
      <Toggle label={locale === "en" ? "Allow response editing" : "Izinkan pengeditan respons"} value={settings.allowResponseEditing ?? false} onChange={next => edit("allowResponseEditing", next)} />
      <Toggle label={locale === "en" ? "Limit to one response" : "Batasi ke satu respons"} value={settings.limitToOneResponse ?? false} onChange={next => edit("limitToOneResponse", next)} />
      <Copy strong>{locale === "en" ? "Send response copy" : "Kirim salinan respons"}</Copy><Choices values={[["off", locale === "en" ? "No" : "Tidak"], ["requested", locale === "en" ? "On request" : "Jika diminta"], ["always", locale === "en" ? "Always" : "Selalu"]]} current={settings.sendResponseCopy ?? "off"} onChange={next => edit("sendResponseCopy", next)} />
    </Section>
    <Section title={locale === "en" ? "Attachments" : "Lampiran"}>
      <Copy strong>{locale === "en" ? "Total file size limit" : "Batas total ukuran berkas"}</Copy>
      <Choices values={[["1GB", "1 GB"], ["10GB", "10 GB"], ["100GB", "100 GB"]]}
        current={settings.maxFileSizeLimit ?? "1GB"} onChange={value => edit("maxFileSizeLimit", value)} />
    </Section>
    <Section title={locale === "en" ? "Form display" : "Tampilan formulir"}>
      <Choices values={[["question", locale === "en" ? "By question" : "Per pertanyaan"], ["section", locale === "en" ? "By section" : "Per bagian"]]} current={settings.displayMode ?? "question"} onChange={next => edit("displayMode", next)} />
      <Field label={locale === "en" ? "Confirmation message" : "Pesan konfirmasi"} value={settings.customSuccessMessage ?? ""} onChangeText={next => edit("customSuccessMessage", next)} />
    </Section>
  </>;
}

function FormPreview({ fields: source, language }: { fields: FormFields; language: "id" | "en" }) {
  const { pickFormImage, locale } = useManagement();
  const fields = presentPublicForm(source, language);
  const attachments = useFormPreviewFiles(locale);
  const steps = buildFormSteps(fields.questions, fields.settings.displayMode, fields.settings.collectEmail === "input");
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const step = steps[Math.min(index, steps.length - 1)];
  const cover = step.kind === "cover" || (step.kind === "page" && step.includeCover);
  const email = step.kind === "email" || (step.kind === "page" && step.includeEmail);
  const shownQuestions = step.kind === "page" ? step.questionIndices : "questionIndex" in step ? [step.questionIndex] : [];
  const answer = (key: string, value: string) => {
    setError("");
    setAnswers(previous => ({ ...previous, [key]: value }));
  };
  function toggleAnswer(key: string, option: string, multiple: boolean) {
    const selected = (answers[key] ?? "").split("\n").filter(Boolean);
    answer(key, multiple ? (selected.includes(option) ? selected.filter(value => value !== option) : [...selected, option]).join("\n") : option);
  }
  function next() {
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((answers.email ?? "").trim())) return setError(locale === "en" ? "Enter a valid email address." : "Masukkan alamat email yang valid.");
    for (const questionIndex of shownQuestions) {
      const question = fields.questions[questionIndex];
      if (nonAnswers(question)) continue;
      const key = String(questionIndex);
      let value: unknown = question.type === "FILE_UPLOAD" ? attachments.files[questionIndex]?.document.name : answers[key];
      if (optionTypes.has(question.type) && question.otherOption?.enabled &&
        (answers[key] ?? "").split("\n").includes(otherChoice) && !answers[`other-${key}`]?.trim()) {
        return setError(locale === "en" ? `Fill in the ${question.otherOption.label} choice for question ${question.title || formQuestionLabels[locale][question.type]}.` : `Isi pilihan ${question.otherOption.label} untuk pertanyaan ${question.title || formQuestionLabels[locale][question.type]}.`);
      }
      if (question.type.startsWith("GRID_")) {
        value = Object.fromEntries((question.gridRows ?? []).map((row, order) => [row, answers[`${key}-${order}`]]));
      }
      if (question.required && isEmptyFormAnswer(question, value)) return setError(locale === "en" ? `Answer question ${question.title || formQuestionLabels[locale][question.type]}.` : `Isi pertanyaan ${question.title || formQuestionLabels[locale][question.type]}.`);
    }
    setError("");
    if (index + 1 < steps.length) setIndex(index + 1);
    else { attachments.clear(); setDone(true); }
  }
  if (done) return <Section title={locale === "en" ? "Preview complete" : "Pratinjau selesai"}><Copy>{fields.settings.customSuccessMessage || (locale === "en" ? "Thank you." : "Terima kasih.")}</Copy><Action onPress={() => { setDone(false); setIndex(0); setAnswers({}); attachments.clear(); }}>{locale === "en" ? "Start over" : "Ulangi"}</Action></Section>;
  return <Section>
    {error && <Copy status="error">{error}</Copy>}
    {cover && <><Heading>{fields.title || (locale === "en" ? "Untitled form" : "Formulir tanpa judul")}</Heading>{fields.description && <Copy muted>{fields.description}</Copy>}</>}
    {email && <Field label={locale === "en" ? "Email address" : "Alamat email"} value={answers.email ?? ""} onChangeText={next => answer("email", next)} keyboardType="email-address" autoCapitalize="none" />}
    {shownQuestions.map(questionIndex => {
      const question = fields.questions[questionIndex];
      const key = String(questionIndex);
      const picture = pickFormImage && question.imageUrl ? <FormImagePreview url={question.imageUrl} label={question.title} /> : null;
      if (nonAnswers(question)) return <View key={key} style={styles.field}>{question.title && <Heading>{question.title}</Heading>}{question.description && <Copy>{question.description}</Copy>}{picture}</View>;
      const description = question.description ? <Copy muted>{question.description}</Copy> : null;
      if (question.type === "FILE_UPLOAD") return <View key={key} style={styles.field}>
        <Heading>{question.title || formQuestionLabels[locale][question.type]}</Heading>{description}{picture}
        <Copy muted>{locale === "en" ? `Up to ${formFileSizeLimitMb(question.maxFileSizeMb)} MB per file` : `Maksimal ${formFileSizeLimitMb(question.maxFileSizeMb)} MB per berkas`}</Copy>
        {attachments.files[questionIndex] && <Copy>{attachments.files[questionIndex].document.name}</Copy>}
        <View style={styles.row}>
          <Action busy={attachments.busy === questionIndex} disabled={!attachments.available || attachments.busy !== undefined}
            onPress={() => attachments.choose(questionIndex, question)} testID={`admin-form-preview-file-${questionIndex}`}>
            {attachments.files[questionIndex] ? (locale === "en" ? "Replace file" : "Ganti berkas") : (locale === "en" ? "Choose file" : "Pilih berkas")}
          </Action>
          {attachments.files[questionIndex] && <>
            <Action disabled={attachments.busy !== undefined} onPress={() => attachments.share(questionIndex)}>{locale === "en" ? "Open file" : "Buka berkas"}</Action>
            <Action disabled={attachments.busy !== undefined} onPress={() => attachments.clear(questionIndex)}>{locale === "en" ? "Clear selection" : "Hapus pilihan"}</Action>
          </>}
        </View>
        {attachments.error?.index === questionIndex && <Copy status="error">{attachments.error.message}</Copy>}
      </View>;
      if (optionTypes.has(question.type)) {
        const entries = (answers[key] ?? "").split("\n").filter(Boolean);
        const options = (question.options ?? []).filter(Boolean).map(option => ({ value: option, label: formChoiceLabel(option, question.optionLabels) }));
        if (question.otherOption?.enabled) options.push({ value: otherChoice, label: question.otherOption.label });
        return <View key={key} style={styles.field}><Heading>{question.title || formQuestionLabels[locale][question.type]}</Heading>{description}{picture}
          <View style={styles.row}>{options.map(({ value, label }, order) => {
            const selected = entries.includes(value);
            return <Action key={order} selected={selected} variant={selected ? "default" : "outline"} onPress={() => toggleAnswer(key, value, question.type === "CHECKBOX")}>{label}</Action>;
          })}</View>
          {entries.includes(otherChoice) && question.otherOption?.enabled && <Field label={question.otherOption.label} value={answers[`other-${key}`] ?? ""} onChangeText={next => answer(`other-${key}`, next)} />}
        </View>;
      }
      if (question.type.startsWith("GRID_")) return <View key={key} style={styles.field}>
        <Heading>{question.title || formQuestionLabels[locale][question.type]}</Heading>{description}{picture}
        {question.gridRows?.filter(Boolean).map((row, order) => {
          const rowKey = `${key}-${order}`;
          const selected = (answers[rowKey] ?? "").split("\n");
          return <View key={order} style={styles.field}><Copy strong>{formChoiceLabel(row, question.gridRowLabels)}</Copy><View style={styles.row}>
            {(question.gridColumns ?? []).filter(Boolean).map((column, index) => <Action key={index} variant={selected.includes(column) ? "default" : "outline"} selected={selected.includes(column)} onPress={() => toggleAnswer(rowKey, column, question.type === "GRID_CHECKBOX")}>{formChoiceLabel(column, question.gridColumnLabels)}</Action>)}
          </View></View>;
        })}
      </View>;
      if (question.type === "SCALE" || question.type === "RATING") return <View key={key} style={styles.field}>
        <Heading>{question.title || formQuestionLabels[locale][question.type]}</Heading>{description}{picture}
        {question.type === "SCALE" && question.scaleLowLabel && <Copy muted>{`${question.scaleLow ?? 1} · ${question.scaleLowLabel}`}</Copy>}
        <Choices current={answers[key] ?? ""} values={Array.from({ length: Math.max(0, (question.scaleHigh ?? 5) - (question.scaleLow ?? 1) + 1) }, (_, offset) => String(offset + (question.scaleLow ?? 1))).map(value => [value, value] as const)} onChange={next => answer(key, next)} />
        {question.type === "SCALE" && question.scaleHighLabel && <Copy muted>{`${question.scaleHigh ?? 5} · ${question.scaleHighLabel}`}</Copy>}
      </View>;
      return <View key={key} style={styles.field}>
        {description}{picture}
        <Field label={question.title || formQuestionLabels[locale][question.type]} value={answers[key] ?? ""} onChangeText={next => answer(key, next)} multiline={question.type === "PARAGRAPH"} />
      </View>;
    })}
    <View style={styles.row}>
      {index > 0 && <Action disabled={attachments.busy !== undefined} onPress={() => setIndex(index - 1)}>{locale === "en" ? "Back" : "Kembali"}</Action>}
      <Action variant="default" disabled={attachments.busy !== undefined} onPress={next}>{index + 1 < steps.length ? (locale === "en" ? "Next" : "Berikutnya") : (locale === "en" ? "Finish preview" : "Selesaikan pratinjau")}</Action>
    </View>
  </Section>;
}

export function FormDetailRoute({ id, tab }: { id: string; tab?: string }) {
  const { locale, navigate } = useManagement();
  const read = useRead("form", id);
  return <Screen title={read.data?.form.title ?? (locale === "en" ? "Forms" : "Formulir")} back={{ label: locale === "en" ? "Form list" : "Daftar formulir", run: () => navigate("/admin/forms?tab=forms") }} actions={<Action onPress={read.reload}>{locale === "en" ? "Reload" : "Muat ulang"}</Action>}>
    <LoadState {...read} retry={read.reload} />
    {read.data && <FormDetail details={read.data} initialTab={tab} />}
  </Screen>;
}

function formatAnswer(value: unknown, locale: "id" | "en"): string {
  if (value == null || value === "") return locale === "en" ? "Unanswered" : "Belum dijawab";
  if (Array.isArray(value)) return value.map(item => formatAnswer(item, locale)).join(", ");
  if (typeof value === "object") return Object.entries(value).map(([key, item]) => `${key}: ${formatAnswer(item, locale)}`).join(" · ");
  return String(value);
}

function FormResponseItem({ form, response, index, title }: { form: FormDefinition; response: FormDetails["responses"][number]; index: number; title: string }) {
  const { locale, openFormAttachment } = useManagement();
  const question = form.questions[index];
  const value = response.answers[index] ?? response.answers[question.title];
  if (question.type !== "FILE_UPLOAD") return <Item title={title} meta={formatAnswer(value, locale)} />;
  const hasAttachment = formAttachmentUrl(value) !== null;
  const action = hasAttachment && openFormAttachment ? <FormAttachment key={JSON.stringify([response.id, index])}
    open={openFormAttachment} formId={form.id} responseId={response.id} index={index} /> : null;
  return <Item title={title} meta={action ? undefined : value == null || value === "" ? (locale === "en" ? "Unanswered" : "Belum dijawab") : (locale === "en" ? "Attachment unavailable" : "Lampiran tidak tersedia")}
    actions={action} />;
}

function FormDetail({ details, initialTab }: { details: FormDetails; initialTab?: string }) {
  const { form, responses } = details;
  const { navigate, locale, client } = useManagement();
  const number = new Intl.NumberFormat(locale);
  const detailTabs = [["summary", locale === "en" ? "Summary" : "Ringkasan"], ["question", locale === "en" ? "Questions" : "Pertanyaan"], ["individual", locale === "en" ? "Individual" : "Individu"], ["settings", locale === "en" ? "Settings" : "Setelan"]] as const;
  const [tab, setTab] = useState<typeof detailTabs[number][0]>(detailTabs.find(([key]) => key === initialTab)?.[0] ?? "summary");
  const [questionIndex, setQuestionIndex] = useState(0);
  const [respondentIndex, setRespondentIndex] = useState(0);
  const draft = useDraft(`forms-settings:${form.id}`, form.settings, form.revision);
  const action = useAction();
  const [needsReview, setNeedsReview] = useState(form.revision !== draft.revision);
  const [latest, setLatest] = useState<FormDefinition | null>(() => needsReview ? form : null);
  const [reading, setReading] = useState(false);
  const mustReview = needsReview || (action.error instanceof ManagementFailure && action.error.code === "conflict");
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const visibleQuestions = Array.from(formQuestionNumbers(form.questions).keys(), index => ({ index, title: form.questions[index].title }));
  const respondent = responses[respondentIndex];
  const question = visibleQuestions[questionIndex];
  async function inspectSettings() {
    if (reading) return;
    setNeedsReview(true);
    setReading(true);
    try { setLatest((await client.read("form", form.id)).form); }
    catch (error) { action.setError(error); }
    finally { setReading(false); }
  }
  function saveSettings() {
    if (mustReview) return;
    const error = validateFormSettings(draft.value, locale);
    if (error) return action.setError(new ManagementFailure("invalid", error));
    const save = () => action.run({ type: "form.settings", id: form.id, settings: draft.value, revision: draft.revision ?? form.revision }, result => draft.saved(draft.value, result.revision));
    if (formAcceptanceChanged(draft.baseline, draft.value)) setConfirmation({ title: locale === "en" ? "Change response availability?" : "Ubah penerimaan respons?", description: locale === "en" ? "The change applies to the public form." : "Perubahan berlaku pada halaman formulir.", label: locale === "en" ? "Save settings" : "Simpan setelan", run: save });
    else void save();
  }
  return <>
    <View style={styles.row}>
      <Action onPress={() => navigate(`/admin/forms?edit=${encodeURIComponent(form.id)}`)}>{locale === "en" ? "Edit form" : "Sunting formulir"}</Action>
      <PublishedFormActions key={JSON.stringify([form.id, form.slug])} id={form.id} slug={form.slug} />
    </View>
    <Sections current={tab} values={detailTabs} onChange={setTab} />
    {tab === "summary" && <Section title={locale === "en" ? `Responses: ${number.format(responses.length)}` : `${number.format(responses.length)} respons`}>
      <FormSheets form={form} />
      {visibleQuestions.map(item => <FormQuestionDistribution key={item.index} index={item.index} question={form.questions[item.index]} responses={responses}
        answer={(response, index) => <FormResponseItem key={response.id} form={form} response={response} index={item.index} title={locale === "en" ? `Answer ${index + 1}` : `Jawaban ${index + 1}`} />} />)}
    </Section>}
    {tab === "question" && <Section title={question?.title ?? (locale === "en" ? "No questions yet" : "Belum ada pertanyaan")}>
      {question && <>
        <View style={styles.row}><Action disabled={!questionIndex} onPress={() => setQuestionIndex(questionIndex - 1)}>{locale === "en" ? "Previous" : "Sebelumnya"}</Action><Action disabled={questionIndex >= visibleQuestions.length - 1} onPress={() => setQuestionIndex(questionIndex + 1)}>{locale === "en" ? "Next" : "Berikutnya"}</Action></View>
        {responses.filter(response => response.answers[question.index] != null || response.answers[question.title] != null).map(response => <FormResponseItem key={response.id} form={form} response={response} index={question.index} title={response.responderEmail ?? (locale === "en" ? "Anonymous" : "Anonim")} />)}
      </>}
    </Section>}
    {tab === "individual" && <Section title={respondent ? (locale === "en" ? `Respondent ${number.format(respondentIndex + 1)} of ${number.format(responses.length)}` : `Responden ${number.format(respondentIndex + 1)} dari ${number.format(responses.length)}`) : (locale === "en" ? "No responses yet" : "Belum ada respons")}>
      {respondent && <><Copy muted>{`${respondent.responderEmail ?? (locale === "en" ? "Anonymous" : "Anonim")} · ${formatTimestamp(respondent.submittedAt, locale)}`}</Copy>
        <View style={styles.row}><Action disabled={!respondentIndex} onPress={() => setRespondentIndex(respondentIndex - 1)}>{locale === "en" ? "Previous" : "Sebelumnya"}</Action><Action disabled={respondentIndex >= responses.length - 1} onPress={() => setRespondentIndex(respondentIndex + 1)}>{locale === "en" ? "Next" : "Berikutnya"}</Action></View>
        {visibleQuestions.map(item => <FormResponseItem key={item.index} form={form} response={respondent} index={item.index} title={item.title} />)}
      </>}
    </Section>}
    {tab === "settings" && <>
      <Feedback {...action} />
      {mustReview && !latest && <Action onPress={inspectSettings} busy={reading}>{locale === "en" ? "Load latest revision" : "Muat revisi terbaru"}</Action>}
      {latest && <RevisionReview key={latest.revision} baseline={draft.baseline} local={draft.value} saved={latest.settings}
        onClose={() => setLatest(null)} onResolve={settings => {
          draft.resolve(settings, latest.settings, latest.revision);
          setNeedsReview(false);
          setLatest(null);
          action.setError(undefined);
        }} />}
      <Action variant="default" busy={action.busy} disabled={mustReview} onPress={saveSettings}>{locale === "en" ? "Save settings" : "Simpan setelan"}</Action>
      <Settings settings={draft.value} update={draft.change} />
    </>}
    <Confirm value={confirmation} onClose={() => setConfirmation(null)} />
  </>;
}
