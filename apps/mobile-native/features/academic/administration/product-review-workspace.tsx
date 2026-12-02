import { AdminCoursePdfPreview } from "../courses/admin-pdf-preview";
import { useEffect, useRef, useState } from "react";
import { BackHandler, View } from "react-native";
import { randomUUID } from "expo-crypto";
import { explainBundleError } from "../../../../../lib/bundle/admin-errors";
import type { LiveProductBundle } from "../../../../../packages/native-parity/academic/administration/live";
import type { AcademicCommand, AcademicTransport } from "../client";
import { Action, AdministrationPage, CourseDialog, Field, Ink, layout, Picker } from "./ui";
import { canPublishProduct, productPath, ProductReviewError, readProductReview, reviewTargets, type ProductReviewData, type ReviewTarget } from "./product-review-client";
import { ProductDraftEditor } from "./product-draft-editor";
import { ProductReviewRubric } from "./product-review-rubric";
import { SolutionReviewPanel, type SolutionReviewGate } from "./solution-review-panel";
import { useAcademicCopy, type AcademicCopy } from "../locale";

type Confirmation = { label: string; suffix: string; method: AcademicCommand["method"]; body: object; success: "refresh" | "exit" | "list" };
const itemChoices = (localize: AcademicCopy) => [{ id: "pending", label: localize("Menunggu", "Pending") }, { id: "changes_requested", label: localize("Perlu revisi", "Needs revision") }, { id: "approved", label: localize("Disetujui", "Approved") }] as const;

function ItemReview({ data, item, busy, confirm, dirty }: { data: ProductReviewData; item: ReviewTarget; busy: boolean;
  confirm(command: Confirmation): void; dirty(value: boolean): void }) {
  const localize = useAcademicCopy();
  const existing = data.blockReviews.find(entry => entry.targetType === item.targetType && entry.productId === item.productId && entry.targetId === item.targetId);
  const [choice, setChoice] = useState(existing?.status ?? "pending");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  useEffect(() => dirty((existing?.status ?? "pending") !== choice || (existing?.notes ?? "") !== notes.trim()), [choice, notes, existing, dirty]);
  return <View style={layout.group}>
    <Ink>{item.content}</Ink>
    <Picker label={localize("Keputusan", "Decision")} options={itemChoices(localize)} selected={choice} disabled={busy} onSelect={id => {
      const next = itemChoices(localize).find(e => e.id === id); if (next) setChoice(next.id);
    }} />
    <Field label={localize("Catatan", "Notes")} value={notes} onChangeText={setNotes} maxLength={2000} multiline editable={!busy} />
    <Action label={localize("Simpan review item", "Save item review")} disabled={busy || ((existing?.status ?? "pending") === choice && (existing?.notes ?? "") === notes.trim())}
      onPress={() => confirm({ label: localize("Simpan review item", "Save item review"), suffix: "/item-reviews", method: "PUT", success: "refresh",
        body: { expectedRevision: data.bundle.checksum, targetType: item.targetType, targetId: item.targetId, productId: item.productId,
          status: choice, notes: notes.trim() || undefined } })} />
  </View>;
}

export function ProductReviewWorkspace({ scope, transport, back, exit, listing }: { scope: LiveProductBundle; transport: AcademicTransport;
  back(): void; exit(): void; listing(): void }) {
  const localize = useAcademicCopy();
  const [data, setData] = useState<ProductReviewData>();
  const [version, setVersion] = useState(0);
  const [issue, setIssue] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [select, setSelect] = useState("");
  const [targetId, setTargetId] = useState("");
  const [panel, setPanel] = useState("read");
  const [confirm, setConfirm] = useState<Confirmation>();
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [solutionGate, setSolutionGate] = useState<SolutionReviewGate>();
  const currentSolutionGate = solutionGate?.revision === scope.checksum && solutionGate.transport === transport ? solutionGate : undefined;
  const [leave, setLeave] = useState<{ next: () => void }>();
  function navigate(next: () => void) {
    if (active.current || currentSolutionGate?.busy) return;
    if (dirty) setLeave({ next });
    else next();
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { navigate(back); return true; });
    return () => sub.remove();
  }, [back, dirty, currentSolutionGate?.busy]);
  const active = useRef<AbortController | null>(null);
  const path = productPath(scope.id);
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined); setConfirm(undefined); setIssue(""); setBlocked(false); setSolutionGate(undefined);
    readProductReview(transport, scope, controller.signal).then(value => { if (!controller.signal.aborted) setData(value); }).catch(error => {
      if (controller.signal.aborted) return;
      setIssue(error instanceof ProductReviewError && error.status === 409 ? localize("Revisi bundle berubah. Buka kembali dari daftar.", "The bundle revision has changed. Open it again from the list.")
        : error instanceof ProductReviewError && [401,403,404].includes(error.status) ? localize("Bundle tidak tersedia untuk akun ini.", "The bundle is unavailable for this account.") : localize("Detail bundle gagal dimuat.", "Could not load bundle details."));
    });
    return () => { controller.abort(); active.current?.abort(); };
  }, [transport, scope.id, scope.courseId, scope.checksum, version]);

  async function submit(command: Confirmation) {
    if (!transport.command || active.current || blocked) return;
    if (data?.solutionCollection && (command.suffix === "/publish" && !currentSolutionGate?.publish ||
      command.method === "DELETE" && currentSolutionGate?.unsaved)) return;
    const controller = new AbortController();
    active.current = controller; setBusy(true); setConfirm(undefined); setIssue("");
    try {
      const response = await transport.command(path + command.suffix, { method: command.method, body: command.body, requestId: randomUUID() }, controller.signal);
      const json = await response.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if ([401,403,404].includes(response.status)) setData(undefined);
        if (response.status === 409 || response.status >= 500) setBlocked(true);
        setIssue(response.status >= 500 ? localize("Hasil perubahan belum diketahui. Periksa kembali bundle.", "Changes have yet to be confirmed. Check the bundle again.")
          : explainBundleError(json && typeof json === "object" && "code" in json ? String(json.code)
            : json && typeof json === "object" && "error" in json ? String(json.error) : ""));
        return;
      }
      if (!json || typeof json !== "object" || !("result" in json) || !json.result) throw new Error("UNKNOWN");
      setDirty(false);
      if (command.success === "list") listing();
      else if (command.success === "exit") exit();
      else setVersion(v => v + 1);
    } catch {
      if (!controller.signal.aborted) { setBlocked(true); setIssue(localize("Hasil perubahan belum diketahui. Periksa kembali bundle.", "Changes have yet to be confirmed. Check the bundle again.")); }
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  const selected = data?.draft.products.find(p => p.id === select) ?? data?.draft.products[0];
  const preview = data?.previews.find(p => p.id === selected?.id);
  const targets = selected?.productType === "article" ? reviewTargets(selected) : [];
  const target = targets.find(r => r.targetId === targetId) ?? targets[0];
  const pendingPdf = data?.pdfStatuses?.some(p => p.revision === scope.checksum && p.status === "pending");
  const lifecycle = (label: string, suffix: string, method: "POST" | "DELETE") => setConfirm({ label, suffix, method,
    success: method === "DELETE" ? "list" : "exit", body: { expectedRevision: scope.checksum } });
  const draft = data?.bundle.status === "draft";
  const v5 = data?.manifest.schemaVersion === "product-bundle.v5" && !data.draft.products.some(p => p.productType === "article");
  const solution = v5 ? data?.solutionCollection : undefined;
  const solutionBusy = Boolean(currentSolutionGate?.busy);
  const english = transport.locale === "en";
  return <AdministrationPage title={localize("Review produk", "Product review")} back={() => navigate(back)}>
    {issue ? <><Ink tone="error">{issue}</Ink><Action label={localize("Periksa kembali", "Review again")} onPress={() => navigate(exit)} /></> : null}
    {leave ? <CourseDialog title={localize("Buang perubahan yang belum disimpan?", "Discard unsaved changes?")} onClose={() => setLeave(undefined)}>
      <View style={layout.row}><Action label={localize("Lanjut mengedit", "Keep editing")} onPress={() => setLeave(undefined)} />
        <Action label={localize("Buang perubahan", "Discard changes")} variation="destructive" onPress={() => { setLeave(undefined); setDirty(false); leave.next(); }} /></View>
    </CourseDialog> : null}
    {!data && !issue ? <Ink>{localize("Memuat bundle…", "Loading bundle…")}</Ink> : null}
    {data && !blocked ? <>
      <Ink kind="heading">{data.bundle.bundleId}</Ink>
      <Picker label={localize("Tindakan", "Actions")} selected={panel} options={[{ id: "read", label: localize("Isi produk", "Product content") },
        ...(draft && !pendingPdf && !v5 ? [{ id: "edit", label: localize("Edit produk", "Edit product") }, { id: "review", label: localize("Keputusan bundle", "Bundle decision") }] : []),
        ...(draft && solution ? [{ id: "review", label: english ? "Review every question" : "Review setiap soal" }] : []),
        { id: "release", label: localize("Publikasi", "Publication") }]} onSelect={id => { if (id !== panel) navigate(() => setPanel(id)); }} disabled={busy || solutionBusy} />
      {solution ? <SolutionReviewPanel key={data.bundle.checksum} importId={scope.id} revision={scope.checksum} collection={solution}
        transport={transport} draft={Boolean(draft)} display={panel === "read" || panel === "review" ? panel : null}
        disabled={busy} onGate={setSolutionGate} onSaved={() => setVersion(version => version + 1)} onRefreshBundle={exit} /> : null}
      {!solution && (panel === "read" || panel === "edit") ? <>
        <Picker label={localize("Produk", "Product")} selected={selected?.id ?? ""} options={data.previews.map(p => ({ id: p.id, label: p.title }))}
          onSelect={id => { if (id !== selected?.id) navigate(() => { setSelect(id); setTargetId(""); }); }} disabled={busy} />
        {panel === "read" && selected?.productType === "diktat" && data.pdfStatuses?.some(p =>
          p.productId === selected.id && p.revision === scope.checksum && p.status === "ready") &&
          <AdminCoursePdfPreview key={JSON.stringify([scope.id, scope.checksum, selected.id])}
            courseId={scope.courseId} materialId={selected.id} title={preview?.title ?? selected.id}
            bundle={{ importId: scope.id, expectedRevision: scope.checksum }} />}
        {panel === "read" && target ? <>
          <Picker label={target.targetType === "article_section" ? localize("Bagian", "Section") : localize("Blok", "Block")} selected={target.targetId}
            options={targets.map(t => ({ id: t.targetId, label: t.label }))} onSelect={id => { if (id !== target.targetId) navigate(() => setTargetId(id)); }} disabled={busy} />
          {draft && !data.bundle.currentReview && !pendingPdf ? <ItemReview key={JSON.stringify([version,selected?.id,target.targetId])}
            item={target} data={data} busy={busy} dirty={setDirty} confirm={setConfirm} /> : <Ink>{target.content}</Ink>}
        </> : panel === "read" ? preview?.sections.map((s, i) => <View key={i} style={layout.compact}><Ink kind="strong">{s.label}</Ink><Ink>{s.content}</Ink></View>)
          : selected ? <ProductDraftEditor busy={busy} dirty={setDirty} key={selected.id} data={data} id={selected.id}
            save={body => setConfirm({ label: localize("Simpan revisi", "Save revision"), suffix: "", method: "PUT", success: "exit", body })} /> : null}
      </> : panel === "review" && draft && !v5 && !pendingPdf ? <ProductReviewRubric data={data} busy={busy} dirty={setDirty}
        decide={(label, body) => setConfirm({ label, body, method: "POST", suffix: "/review", success: "refresh" })} />
        : panel === "release" ? <>
          {data.blockingIssues?.map((reason,i) => <Ink key={i}>{reason.remediation || reason.reason}</Ink>)}
          {solution && draft && currentSolutionGate?.unsaved ? <Ink tone="error">{
            english ? "Save or restore the review before publication." : "Simpan atau pulihkan review sebelum publikasi."}</Ink> : null}
          {solution && draft && !currentSolutionGate?.publish ? <Action label={english ? "Open review decisions" : "Buka keputusan review"} onPress={() => setPanel("review")}
            disabled={busy || solutionBusy} /> : null}
          <View style={layout.row}>
            {draft ? <Action label={localize("Terbitkan", "Publish")} disabled={busy || !canPublishProduct(data) || Boolean(solution && !currentSolutionGate?.publish)}
              onPress={() => lifecycle(localize("Terbitkan bundle", "Publish bundle"), "/publish", "POST")} /> : null}
            {draft ? <Action label={localize("Hapus draf", "Delete draft")} disabled={busy || pendingPdf || Boolean(solution && currentSolutionGate?.unsaved)}
              onPress={() => lifecycle(localize("Hapus draf", "Delete draft"), "", "DELETE")} /> : null}
            {data.bundle.status === "published" ? <Action label={localize("Tarik publikasi", "Withdraw publication")} disabled={busy} onPress={() => lifecycle(localize("Tarik publikasi", "Withdraw publication"), "/withdraw", "POST")} /> : null}
          </View>
        </> : null}
      {confirm ? <CourseDialog title={confirm.label} onClose={() => setConfirm(undefined)}>
        <Ink>{data.bundle.bundleId}</Ink>
        <View style={layout.row}><Action label={localize("Batal", "Cancel")} onPress={() => setConfirm(undefined)} /><Action label={confirm.label} onPress={() => void submit(confirm)} /></View>
      </CourseDialog> : null}
    </> : null}
  </AdministrationPage>;
}
