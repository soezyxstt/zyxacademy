import { useEffect, useRef, useState } from "react";
import { BackHandler, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { explainBundleError } from "../../../../../lib/bundle/admin-errors";
import { ideaInstructionalRoleSchema, ideaKnowledgeKindSchema } from "../../../../../lib/ide/contracts";
import type { LiveIdeaBundle } from "../../../../../packages/native-parity/academic/administration/live";
import { CourseMarkdown } from "../../student/CourseMarkdown";
import type { AcademicTransport } from "../client";
import { Action, AdministrationPage, CourseDialog, CourseStatus, Field, Ink, layout, Picker } from "./ui";
import { IdeaReviewEditor } from "./idea-review-editor";
import { ideaBundleControls, ideaBundlePath, IdeaBundleRequestError, ideaEditCommand, ideaLifecycleCommand,
  isIdeaCommandReceipt, patchIdeaDraft, readIdeaBundle, type IdeaBundleData, type IdeaCommand, type IdeaDecision,
  type IdeaDraftFields } from "./idea-bundle-client";
import { type AcademicCopy, useAcademicCopy } from "../locale";

const knowledge = (localize: AcademicCopy) => [localize("Definisi", "Definition"), localize("Prinsip", "Principle"), localize("Rumus", "Formula"), localize("Prosedur", "Procedure"), localize("Contoh", "Example"), localize("Batasan", "Constraint"), localize("Miskonsepsi", "Misconceptions"), localize("Lainnya", "Other")];
const roles = (localize: AcademicCopy) => [localize("Inti", "Core"), localize("Prasyarat", "Prerequisite"), localize("Pengayaan", "Enrichment"), localize("Pendukung penilaian", "Assessment support"), localize("Referensi", "Reference")];
const knowledgeOptions = (localize: AcademicCopy) => ideaKnowledgeKindSchema.options.map((id, index) => ({ id, label: knowledge(localize)[index] }));
const roleOptions = (localize: AcademicCopy) => ideaInstructionalRoleSchema.options.map((id, index) => ({ id, label: roles(localize)[index] }));
const statusLabels = (localize: AcademicCopy): Record<IdeaBundleData["bundle"]["status"], string> => ({
  received: localize("Diterima", "Accepted"), validated: localize("Tervalidasi", "Validated"), approved: localize("Disetujui", "Approved"), rejected: localize("Ditolak", "Rejected"), draft: localize("Draf", "Draft"),
  published: localize("Terbit", "Published"), withdrawn: localize("Ditarik", "Withdrawn"), discarding: localize("Sedang dihapus", "Deleting"),
});

type Props = {
  scope: LiveIdeaBundle; slug: string; transport: AcademicTransport;
  back(): void; reload(): void; listing(): void;
  unavailable(status: "denied" | "missing"): void;
};
type Confirmation = { command: IdeaCommand; message: string };
const unknownReceipts = new WeakMap<AcademicTransport, Set<string>>();

export function IdeaBundleWorkspace({ scope, slug, transport, back, reload, listing, unavailable }: Props) {
  const localize = useAcademicCopy();
  const path = ideaBundlePath(scope.id);
  const operationKey = JSON.stringify([scope.courseId, scope.id, scope.checksum]);
  const [data, setData] = useState<IdeaBundleData>();
  const [issue, setIssue] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [index, setIndex] = useState(0);
  const [itemReview, setItemReview] = useState<string>();
  const [edit, setEdit] = useState<IdeaDraftFields>();
  const [notes, setNotes] = useState("");
  const [confirm, setConfirm] = useState<Confirmation>();
  const [leave, setLeave] = useState<{ proceed(): void }>();
  const active = useRef<AbortController | null>(null);
  const callbacks = useRef({ unavailable, listing });
  callbacks.current = { unavailable, listing };
  const own = data?.bundle.currentReview?.status === "pending" ? null : data?.bundle.currentReview;
  const dirty = Boolean(edit || (!own && notes.trim()));

  function navigate(proceed: () => void) {
    if (active.current) return;
    if (dirty) setLeave({ proceed });
    else proceed();
  }
  const close = () => navigate(back);

  useEffect(() => {
    const handler = BackHandler.addEventListener("hardwareBackPress", () => { close(); return true; });
    return () => handler.remove();
  }, [dirty, back]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setData(undefined);
    setBlocked(false);
    setIssue("");
    const pending = unknownReceipts.get(transport);
    const uncertain = pending?.has(operationKey);
    void readIdeaBundle(transport, scope, controller.signal).then((value) => {
      if (controller.signal.aborted) return;
      setData(value);
      setChecking(Boolean(uncertain && !refresh));
      setBlocked(Boolean(uncertain && !refresh));
      if (uncertain && refresh) pending?.delete(operationKey);
    }).catch((error) => {
      if (controller.signal.aborted) return;
      const status = error instanceof IdeaBundleRequestError ? error.status : 502;
      if (status === 401 || status === 403) {
        pending?.delete(operationKey);
        callbacks.current.unavailable("denied");
      } else if (status === 404) {
        pending?.delete(operationKey);
        if (uncertain) callbacks.current.listing();
        else callbacks.current.unavailable("missing");
      } else if (status === 409) {
        pending?.delete(operationKey);
        setBlocked(true);
        setIssue(localize("Revisi bundle berubah. Muat ulang dari daftar.", "The bundle revision has changed. Reload it from the list."));
      } else {
        setIssue(localize("Detail bundle gagal dimuat.", "Could not load bundle details."));
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => { controller.abort(); active.current?.abort(); active.current = null; };
  }, [transport, scope.id, scope.courseId, scope.checksum, operationKey, refresh]);

  async function submit({ command }: Confirmation) {
    if (!data || !transport.command || active.current || blocked) return;
    const controller = new AbortController();
    active.current = controller;
    const pending = unknownReceipts.get(transport) ?? new Set<string>();
    unknownReceipts.set(transport, pending);
    pending.add(operationKey);
    setBusy(true);
    setConfirm(undefined);
    setIssue("");
    try {
      const response = await transport.command(path + command.suffix, {
        method: command.method, body: command.body, requestId: randomUUID(),
      }, controller.signal);
      const body = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (response.status >= 500 || response.status === 429) throw new Error("UNKNOWN");
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        pending.delete(operationKey);
        unavailable(response.status === 404 ? "missing" : "denied");
        return;
      }
      if (!response.ok) {
        pending.delete(operationKey);
        const code = body && typeof body === "object" ? String("code" in body ? body.code : "error" in body ? body.error : "") : "";
        if (command.action === "edit" && ["IDEA_BUNDLE_REVIEW_RESET_REQUIRED", "IDEA_BUNDLE_REVIEW_RESET_STALE"].includes(code)) {
          const latest = await readIdeaBundle(transport, scope, controller.signal);
          if (controller.signal.aborted) return;
          setData(latest);
          setIssue(localize("Review tersimpan berubah. Periksa jumlah review sebelum menyimpan lagi.", "The saved review has changed. Check the review count before saving again."));
          return;
        }
        if (response.status === 409 || code === "IDEA_BUNDLE_STALE_CONTEXT") setBlocked(true);
        setIssue(explainBundleError(code));
        return;
      }
      if (!isIdeaCommandReceipt(command, scope, body)) throw new Error("UNKNOWN");
      pending.delete(operationKey);
      setEdit(undefined);
      if (command.action === "discard") listing();
      else if (command.action === "edit") reload();
      else {
        if (command.action === "review") setNotes("");
        setRefresh(value => value + 1);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      if (!pending.has(operationKey) && error instanceof IdeaBundleRequestError) {
        if (error.status === 401 || error.status === 403 || error.status === 404) {
          unavailable(error.status === 404 ? "missing" : "denied");
          return;
        }
        setBlocked(true);
        setIssue(localize("Detail review terbaru gagal dimuat.", "Could not load the latest review details."));
        return;
      }
      setBlocked(true);
      setChecking(true);
      setIssue(localize("Hasil perubahan belum diketahui.", "Changes have yet to be confirmed."));
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const controls = data && ideaBundleControls(data);
  const idea = data?.preview.ideas[index];
  function decide(value: IdeaDecision) {
    if (!data) return;
    const label = value === "approved" ? localize("Setujui bundle", "Approve bundle") : localize("Tolak bundle", "Reject bundle");
    setConfirm({ command: { action: "review", suffix: "/review", method: "POST", label,
      body: { decision: value, notes: (own?.notes ?? notes).trim() || undefined, expectedRevision: scope.checksum } },
      message: localize("Keputusan ini mengunci review Anda untuk revisi ini.", "This decision locks your review for this revision.") });
  }
  function save() {
    if (!data || !idea || !edit || !edit.code.trim() || !edit.canonicalStatement.trim() || !edit.conciseExplanation.trim()) return;
    const updated = patchIdeaDraft(data.draft, idea.id, edit);
    if (JSON.stringify(updated) === JSON.stringify(data.draft)) { setEdit(undefined); return; }
    const reset = data.reviewReset;
    const command = ideaEditCommand(data, updated);
    if (reset.itemReviewCount + reset.bundleReviewCount > 0) {
      setConfirm({ command, message: localize(`Menyimpan revisi mengganti draf dan menghapus ${reset.itemReviewCount} review Idea serta ${reset.bundleReviewCount} keputusan bundle.`, `Saving replaces the draft and removes ${reset.itemReviewCount} Idea reviews and ${reset.bundleReviewCount} bundle decisions.`) });
    } else void submit({ command, message: "" });
  }
  function lifecycle(action: "publish" | "withdraw" | "discard") {
    if (!data) return;
    const message = action === "discard" ? localize("Draf dan review tersimpan akan dihapus.", "The draft and saved reviews will be deleted.")
      : action === "withdraw" ? localize("Publikasi bundle ini akan ditarik dari katalog.", "This bundle will be unpublished and removed from the catalogue.")
      : localize("Bundle yang disetujui akan diterbitkan ke katalog.", "The approved bundle will be published to the catalogue.");
    setConfirm({ command: ideaLifecycleCommand(data, action), message });
  }
  const paused = loading || busy || blocked;
  return <AdministrationPage title={localize("Tinjau Idea Bundle", "Review Idea Bundle")} back={close}>
    {loading || busy ? <CourseStatus label={loading ? localize("Memuat bundle…", "Loading bundle…") : localize("Menyimpan perubahan…", "Saving changes…")} /> : null}
    {issue ? <CourseStatus label={issue} error /> : null}
    {checking ? <Action label={localize("Periksa hasil perubahan", "Check changes")} onPress={() => navigate(() => { setEdit(undefined); setChecking(false); setRefresh(value => value + 1); })} />
      : blocked ? <Action label={localize("Muat ulang bundle", "Reload bundle")} onPress={() => navigate(reload)} />
      : !loading && !data ? <Action label={localize("Coba lagi", "Try again")} onPress={() => setRefresh(value => value + 1)} /> : null}
    {data && controls ? <>
      <View style={layout.group}>
        <Ink kind="heading">{data.bundle.bundleId}</Ink>
        <Ink kind="meta">{statusLabels(localize)[data.bundle.status]}</Ink>
        <Ink>{localize(`${controls.reviewed} dari ${controls.total} Idea direview`, `${controls.reviewed} of ${controls.total} Ideas reviewed`)}</Ink>
      </View>
      {idea ? <View style={layout.group}>
        <View style={layout.row}>
          <Action label={localize("Idea sebelumnya", "Previous Idea")} disabled={paused || Boolean(edit) || index === 0} onPress={() => setIndex(index - 1)} />
          <Ink kind="meta">{`${index + 1} / ${controls.total}`}</Ink>
          <Action label={localize("Idea berikutnya", "Next Idea")} disabled={paused || Boolean(edit) || index + 1 === controls.total} onPress={() => setIndex(index + 1)} />
        </View>
        {edit ? <View style={layout.group}>
          <Field label={localize("Kode", "Code")} value={edit.code} editable={!paused} onChangeText={(code) => setEdit({ ...edit, code })} />
          <Picker label={localize("Jenis pengetahuan", "Knowledge type")} options={knowledgeOptions(localize)} selected={edit.knowledgeKind} disabled={paused} onSelect={value => {
            const parsed = ideaKnowledgeKindSchema.safeParse(value); if (parsed.success) setEdit({ ...edit, knowledgeKind: parsed.data });
          }} />
          <Picker label={localize("Peran pembelajaran", "Learning role")} options={roleOptions(localize)} selected={edit.instructionalRole} disabled={paused} onSelect={value => {
            const parsed = ideaInstructionalRoleSchema.safeParse(value); if (parsed.success) setEdit({ ...edit, instructionalRole: parsed.data });
          }} />
          <Field label={localize("Pernyataan", "Statement")} value={edit.canonicalStatement} multiline editable={!paused} onChangeText={(canonicalStatement) => setEdit({ ...edit, canonicalStatement })} />
          <Field label={localize("Penjelasan", "Explanation")} value={edit.conciseExplanation} multiline editable={!paused} onChangeText={(conciseExplanation) => setEdit({ ...edit, conciseExplanation })} />
          <Field label="LaTeX" value={edit.latex ?? ""} editable={!paused} onChangeText={(latex) => setEdit({ ...edit, latex: latex || undefined })} />
          <View style={layout.row}>
            <Action label={localize("Simpan perubahan", "Save changes")} disabled={paused || !edit.code.trim() || !edit.canonicalStatement.trim() || !edit.conciseExplanation.trim()} onPress={save} />
            <Action label={localize("Batal edit", "Cancel edit")} disabled={busy} onPress={() => setEdit(undefined)} />
          </View>
        </View> : <>
          <IdeaContent key={idea.id} idea={idea} data={data} transport={transport} />
          <View style={layout.row}>
            <Action label={localize("Tinjau Idea", "Review Idea")} disabled={paused} onPress={() => setItemReview(idea.id)} />
            {controls.editable && transport.command ? <Action label="Edit Idea" disabled={paused} onPress={() => {
              const current = data.draft.ideas.find(entry => entry.id === idea.id);
              if (current) setEdit({ code: current.code, canonicalStatement: current.canonicalStatement, conciseExplanation: current.conciseExplanation,
                latex: current.latex, knowledgeKind: current.knowledgeKind, instructionalRole: current.instructionalRole });
            }} /> : null}
          </View>
        </>}
      </View> : null}
      {!edit && transport.command ? <View style={layout.group}>
        {controls.editable && !own ? <Field label={localize("Catatan keputusan bundle", "Bundle decision notes")} value={notes} onChangeText={setNotes} multiline maxLength={4000} editable={!paused} /> : null}
        {own ? <Ink>{own.status === "approved" ? localize("Keputusan Anda: disetujui", "Your decision: approved") : localize("Keputusan Anda: ditolak", "Your decision: rejected")}</Ink> : null}
        {own?.notes ? <Ink>{own.notes}</Ink> : null}
        {controls.editable && !own?.revisionBound && controls.reviewed < controls.total ? <Ink>{localize("Review semua Idea sebelum menyimpan keputusan.", "Review all Ideas before saving the decision.")}</Ink> : null}
        <View style={layout.row}>
          {controls.approve ? <Action label={own ? localize("Tegaskan persetujuan", "Reaffirm approval") : localize("Setujui bundle", "Approve bundle")} disabled={paused} onPress={() => decide("approved")} /> : null}
          {controls.reject ? <Action label={own ? localize("Tegaskan penolakan", "Reaffirm rejection") : localize("Tolak bundle", "Reject bundle")} disabled={paused} onPress={() => decide("rejected")} /> : null}
          {controls.publish ? <Action label={localize("Terbitkan bundle", "Publish bundle")} disabled={paused} onPress={() => lifecycle("publish")} /> : null}
          {controls.withdraw ? <Action label={localize("Tarik publikasi", "Withdraw publication")} disabled={paused} onPress={() => lifecycle("withdraw")} /> : null}
          {controls.discard ? <Action label={localize("Hapus draf", "Delete draft")} disabled={paused} onPress={() => lifecycle("discard")} /> : null}
        </View>
      </View> : null}
    </> : null}
    {itemReview ? <IdeaReviewEditor key={itemReview} slug={slug} importId={scope.id} ideaId={itemReview} expectedRevision={scope.checksum}
      transport={transport} close={() => setItemReview(undefined)} unavailable={unavailable}
      saved={() => { setItemReview(undefined); setRefresh(value => value + 1); }} /> : null}
    {confirm ? <CourseDialog title={confirm.command.label} onClose={() => setConfirm(undefined)}>
      <Ink>{confirm.message}</Ink>
      <View style={layout.row}>
        <Action label={confirm.command.label} onPress={() => void submit(confirm)} />
        <Action label={localize("Batal", "Cancel")} onPress={() => setConfirm(undefined)} />
      </View>
    </CourseDialog> : null}
    {leave ? <CourseDialog title={localize("Tinggalkan perubahan?", "Discard changes?")} onClose={() => setLeave(undefined)}>
      <Ink>{localize("Perubahan yang belum disimpan akan hilang.", "Unsaved changes will be lost.")}</Ink>
      <Action label={localize("Tinggalkan", "Discard changes")} onPress={() => { setLeave(undefined); leave.proceed(); }} />
      <Action label={localize("Lanjutkan", "Continue")} onPress={() => setLeave(undefined)} />
    </CourseDialog> : null}
  </AdministrationPage>;
}

function IdeaContent({ idea, data, transport }: { idea: IdeaBundleData["preview"]["ideas"][number]; data: IdeaBundleData; transport: AcademicTransport }) {
  const localize = useAcademicCopy();
  const [sourceIndex, setSourceIndex] = useState(0);
  const [showSources, setShowSources] = useState(false);
  const [showLinks, setShowLinks] = useState(false);
  const source = idea.provenance[sourceIndex];
  const section = data.preview.learningSections.find(entry => entry.primaryIdeaIds.includes(idea.id));
  const links = showLinks ? data.preview.relations.filter(entry => entry.sourceIdeaId === idea.id || entry.targetIdeaId === idea.id) : [];
  const markdown = (value: string) => <CourseMarkdown source={value} allowLinks={false} services={{ session: transport }} />;
  return <View style={layout.group}>
    <Ink kind="heading">{idea.code}</Ink>
    {section ? <Ink kind="meta">{section.title}</Ink> : null}
    {markdown(idea.canonicalStatement)}
    {markdown(idea.conciseExplanation)}
    {idea.translations || idea.difficultyMetadata?.translations ? <View style={layout.compact}>
      <Ink kind="meta">{localize("Bahasa Inggris", "English")}</Ink>
      {idea.translations?.en.canonicalStatement ? markdown(idea.translations.en.canonicalStatement) : null}
      {idea.translations?.en.conciseExplanation ? markdown(idea.translations.en.conciseExplanation) : null}
      {idea.difficultyMetadata?.translations?.en.rationale ? markdown(idea.difficultyMetadata.translations.en.rationale) : null}
    </View> : null}
    {idea.latex ? markdown(`$$\n${idea.latex}\n$$`) : null}
    <View style={layout.row}>
      {source ? <Action label={showSources ? localize("Sembunyikan sumber", "Hide source") : localize(`Sumber (${idea.provenance.length})`, `Sources (${idea.provenance.length})`)} onPress={() => setShowSources(!showSources)} /> : null}
      <Action label={showLinks ? localize("Sembunyikan keterkaitan", "Hide relationships") : localize("Keterkaitan", "Relationships")} onPress={() => setShowLinks(!showLinks)} />
    </View>
    {source && showSources ? <View style={layout.group}>
      <Ink kind="strong">{source.sourceTitle}</Ink>
      <Ink kind="meta">{[source.role, source.sectionLocator, source.pageNumber === null ? null : localize(`Halaman ${source.pageNumber}`, `Page ${source.pageNumber}`)].filter(Boolean).join(" · ")}</Ink>
      {markdown(source.excerpt)}
      {source.note ? markdown(source.note) : null}
      <View style={layout.row}>
        <Action label={localize("Sumber sebelumnya", "Previous source")} disabled={sourceIndex === 0} onPress={() => setSourceIndex(sourceIndex - 1)} />
        <Ink kind="meta">{`${sourceIndex + 1} / ${idea.provenance.length}`}</Ink>
        <Action label={localize("Sumber berikutnya", "Next source")} disabled={sourceIndex + 1 === idea.provenance.length} onPress={() => setSourceIndex(sourceIndex + 1)} />
      </View>
    </View> : null}
    {showLinks ? <View style={layout.group}>
      {section?.learningObjective ? markdown(section.learningObjective) : null}
      {section?.translations ? <View style={layout.compact}>
        <Ink kind="meta">{localize("Bahasa Inggris", "English")}</Ink>
        {section.translations.en.title ? markdown(section.translations.en.title) : null}
        {section.translations.en.learningObjective ? markdown(section.translations.en.learningObjective) : null}
      </View> : null}
      {links.length > 0 ? links.map(link => <View key={link.id} style={layout.compact}>
        <Ink kind="strong">{link.relationType.replaceAll("_", " ")}</Ink>
        <Ink>{[link.sourceIdeaId, link.targetIdeaId].map(id => data.preview.ideas.find(entry => entry.id === id)?.code ?? id).join(" → ")}</Ink>
        {link.explanation ? markdown(link.explanation) : null}
        {link.translations?.en.explanation ? <View style={layout.compact}>
          <Ink kind="meta">{localize("Bahasa Inggris", "English")}</Ink>
          {markdown(link.translations.en.explanation)}
        </View> : null}
      </View>) : <Ink>{localize("Belum ada hubungan antar-Idea.", "No relationships between Ideas yet.")}</Ink>}
    </View> : null}
  </View>;
}
