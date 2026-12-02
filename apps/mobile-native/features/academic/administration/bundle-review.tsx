import { useState } from "react";
import { View } from "react-native";
import {
  productCriteria, type Bundle, type BundleDecision, type ItemDecision, type ReviewItem,
} from "../../../../../packages/native-parity/academic/administration/fixtures";
import { useAdministrationStore } from "./provider";
import {
  Action, DataRow, Field, Ink, MultiChoice, PagedRows, SaveButtons, SearchBox, Subheading, Tabs,
  courseName, layout, matchWords, normalSearch, useAdministrationMutation,
} from "./ui";
import { useAcademicLocale, type AcademicCopy, useAcademicCopy } from "../locale";

const itemStatus = (localize: AcademicCopy): Record<ItemDecision, string> => ({ pending: localize("Menunggu review", "Pending review"), approved: localize("Disetujui", "Approved"), changes_requested: localize("Perlu revisi", "Needs revision") });
const bundleStatus = (localize: AcademicCopy) => ({ ...itemStatus(localize), validated: localize("Tervalidasi", "Validated"), rejected: localize("Ditolak", "Rejected"), published: localize("Terbit", "Published"), withdrawn: localize("Ditarik", "Withdrawn") });
const itemTypes = (localize: AcademicCopy) => ({ concept: localize("Ide", "Idea"), article: localize("Artikel", "Article"), diktat: "Diktat" });
const criteriaOptions = productCriteria.map((criterion) => ({ id: criterion, label: criterion }));
const productTabs = (localize: AcademicCopy) => [{ id: "all", label: localize("Semua", "All") }, { id: "article", label: localize("Artikel", "Article") }, { id: "diktat", label: "Diktat" }] as const;
type ProductTab = (ReturnType<typeof productTabs>)[number]["id"];

function ContentEditor({ initial, cancel, save }: { initial: ReviewItem; cancel(): void; save(title: string, content: string): void }) {
  const localize = useAcademicCopy();
  const [title, setTitle] = useState(initial.title);
  const [content, setContent] = useState(initial.content);
  return <Subheading title={localize("Edit konten", "Edit content")}>
    <Field label={localize("Judul", "Title")} value={title} onChangeText={setTitle} testID="academic-review-edit-title" />
    <Field label={localize("Konten", "Content")} value={content} onChangeText={setContent} multiline testID="academic-review-edit-content" />
    <SaveButtons saveLabel={localize("Simpan revisi", "Save revision")} onCancel={cancel} onSave={() => save(title, content)} />
  </Subheading>;
}

function ItemReview({ item, disabled, save }: { item: ReviewItem; disabled: boolean; save(status: ItemDecision, note: string): void }) {
  const localize = useAcademicCopy();
  const [note, setNote] = useState(item.note);
  return <View style={layout.group}>
    <Field label={localize("Catatan bagian", "Section notes")} value={note} onChangeText={setNote} multiline editable={!disabled} />
    <View style={layout.row}>
      <Action label={localize("Setujui bagian", "Approve section")} onPress={() => save("approved", note)} disabled={disabled} testID="academic-review-item-approve" />
      <Action label={localize("Minta revisi bagian", "Request section revision")} onPress={() => save("changes_requested", note)} disabled={disabled} />
      {item.status !== "pending" ? <Action label={localize("Setel ulang", "Reset")} onPress={() => save("pending", note)} disabled={disabled} /> : null}
    </View>
  </View>;
}

export function AdministrationBundleReview({ bundle, returnToReview }: { bundle: Bundle; returnToReview(): void }) {
  const academicLocale = useAcademicLocale();
  const localize = useAcademicCopy();
  const store = useAdministrationStore();
  const mutation = useAdministrationMutation(store);
  const product = bundle.kind === "product";
  const [search, setSearch] = useState("");
  const [tab, setTab] = useState<ProductTab>("all");
  const [selected, setSelected] = useState(bundle.items[0]?.id ?? "");
  const [source, setSource] = useState(false);
  const [edit, setEdit] = useState<{ item: ReviewItem; revision: number }>();
  const [reason, setReason] = useState(bundle.reason);
  const [criteria, setCriteria] = useState<string[]>(bundle.criteria);
  const rows = bundle.items.filter((item) => (tab === "all" || item.type === tab) && matchWords(normalSearch(search), [item.title, item.content]));
  const active = rows.find((item) => item.id === selected) ?? rows[0];
  const reviewed = bundle.items.filter((item) => item.status !== "pending").length;
  const locked = bundle.status === "published" || bundle.status === "withdrawn";
  const busy = bundle.pdf === "pending";
  const saveCurrentReview = (status: BundleDecision) => {
    mutation.run({ type: "bundle.decide", id: bundle.id, revision: bundle.revision, status, reason, criteria }, {
      title: status === "approved" ? localize("Setujui bundle?", "Approve bundle?") : status === "rejected" ? localize("Tolak bundle?", "Reject bundle?") : localize("Minta revisi bundle?", "Request a bundle revision?"),
      description: bundle.title, destructive: status === "rejected", confirmLabel: status === "approved" ? localize("Setujui", "Approve") : status === "rejected" ? localize("Tolak", "Reject") : localize("Minta revisi", "Request revision"),
      success: localize("Keputusan review disimpan.", "Review decision saved."),
    });
  };

  return <>
    <Subheading title={bundle.title}>
      <Ink kind="meta" tone="muted">{localize(`${courseName(bundle.courseId, academicLocale)} · ${bundle.author} · Revisi ${bundle.revision}`, `${courseName(bundle.courseId, academicLocale)} · ${bundle.author} · Revision ${bundle.revision}`)}</Ink>
      <Ink>{bundleStatus(localize)[bundle.status]}</Ink>
    </Subheading>
    {mutation.feedback}
    <View style={layout.row}><Action label={source ? localize("Tutup sumber", "Close source") : localize("Lihat sumber", "View source")} onPress={() => setSource(!source)} /></View>
    {source ? <Subheading title={localize("Sumber", "Source")}>
      <Ink>{bundle.source}</Ink>
      {bundle.items.map((item) => <DataRow key={item.id} title={item.title} description={item.source} />)}
    </Subheading> : null}
    {product ? <Tabs<ProductTab> options={productTabs(localize)} selected={tab} onSelect={setTab} testID="academic-product-filter" /> : null}
    <SearchBox label={product ? localize("Cari bagian produk", "Search product sections") : localize("Cari ide", "Search ideas")} value={search} onChange={setSearch} />
    <PagedRows key={`${search}-${tab}`} rows={rows} empty={localize("Belum ada konten untuk ditinjau.", "No content to review yet.")} filtered={Boolean(search || tab !== "all")}
      render={(item) => <DataRow key={item.id} title={item.title} description={product ? itemTypes(localize)[item.type] : undefined}
        detail={[active?.id === item.id ? localize("Dibuka", "Opened") : "", itemStatus(localize)[item.status]].filter(Boolean).join(" · ")}
        testID={`academic-review-item-${item.id}`} onPress={() => { setSelected(item.id); setEdit(undefined); }} />} />
    {active ? <Subheading title={active.title}>
      {edit?.item.id === active.id ? <ContentEditor key={active.id} initial={edit.item} cancel={() => setEdit(undefined)}
        save={(title, content) => mutation.run({ type: "bundle.content", id: bundle.id, revision: edit.revision, itemId: edit.item.id, title, content }, {
          title: localize("Simpan revisi konten?", "Save content revision?"), description: localize("Status review dan verifikasi bundle akan direset.", "This will reset the bundle's review and verification status."), confirmLabel: localize("Simpan revisi", "Save revision"),
          success: localize("Revisi konten disimpan.", "Content revision saved."), after: () => { setEdit(undefined); setCriteria([]); setReason(""); },
          review: () => {
            const current = store.getSnapshot().records.bundles.find((entry) => entry.id === bundle.id)?.items.find((entry) => entry.id === edit.item.id);
            return current ? <Ink>{`${current.title}\n${current.content}`}</Ink> : null;
          },
        })} /> : <>
          <Ink>{active.content}</Ink>
          <Ink kind="meta" tone="muted">{active.source}</Ink>
          {!locked ? <>
            <View style={layout.row}><Action label={localize("Edit konten", "Edit content")} onPress={() => setEdit({ item: active, revision: bundle.revision })} disabled={busy} /></View>
            <ItemReview key={`${active.id}-${active.note}`} item={active} disabled={busy} save={(status, note) => mutation.run(
              { type: "bundle.item", id: bundle.id, revision: bundle.revision, itemId: active.id, status, note },
              { success: localize("Review bagian disimpan.", "Section review saved.") },
            )} />
          </> : active.note ? <Ink>{active.note}</Ink> : null}
        </>}
    </Subheading> : null}
    {product ? <Subheading title={localize("Kesiapan produk", "Product readiness")}>
      <Ink kind="meta">{bundle.pdf === "ready" ? localize("Bukti PDF tersedia", "PDF evidence available") : bundle.pdf === "pending" ? localize("Verifikasi PDF dalam antrean", "PDF verification queued") : localize("Perlu verifikasi PDF", "PDF verification needed")}</Ink>
      {!locked && bundle.pdf !== "ready" ? <View style={layout.row}><Action label={busy ? localize("Periksa status PDF", "Check PDF status") : localize("Minta verifikasi PDF", "Request PDF verification")} onPress={() => mutation.run(
        { type: busy ? "bundle.pdf.poll" : "bundle.pdf.request", id: bundle.id, revision: bundle.revision },
        { success: busy ? localize("Bukti PDF tersedia.", "PDF evidence is available.") : localize("Verifikasi PDF diantrekan.", "PDF verification queued.") },
      )} disabled={Boolean(edit)} /></View> : null}
      {!locked ? <MultiChoice label={localize("Kriteria pedagogis terpenuhi", "Pedagogical criteria met")} options={criteriaOptions} chosen={criteria}
        change={setCriteria} disabled={busy || Boolean(edit)} /> : null}
    </Subheading> : null}
    <Subheading title={localize("Keputusan bundle", "Bundle decision")}>
      <Ink kind="meta" tone="muted">{localize(`${reviewed}/${bundle.items.length} bagian ditinjau`, `${reviewed}/${bundle.items.length} sections reviewed`)}</Ink>
      {locked ? bundle.reason ? <Ink>{bundle.reason}</Ink> : null : <>
        <Field label={localize("Catatan keputusan", "Decision notes")} value={reason} onChangeText={setReason} multiline editable={!busy && !edit} />
        <View style={layout.row}>
          <Action label={localize("Setujui bundle", "Approve bundle")} onPress={() => saveCurrentReview("approved")} disabled={busy || Boolean(edit)} testID="academic-bundle-approve" />
          {product ? <Action label={localize("Minta revisi", "Request revision")} onPress={() => saveCurrentReview("changes_requested")} disabled={busy || Boolean(edit)} /> : null}
          <Action label={localize("Tolak bundle", "Reject bundle")} onPress={() => saveCurrentReview("rejected")} disabled={busy || Boolean(edit)} />
        </View>
      </>}
      <View style={layout.row}>
        {bundle.status === "approved" ? <Action label={localize("Terbitkan bundle", "Publish bundle")} variation="default" disabled={busy || Boolean(edit)} onPress={() => mutation.run(
          { type: "bundle.publish", id: bundle.id, revision: bundle.revision },
          { title: localize("Terbitkan bundle?", "Publish bundle?"), description: bundle.title, confirmLabel: localize("Terbitkan", "Publish"), success: localize("Bundle diterbitkan.", "Bundle published.") },
        )} /> : null}
        {bundle.status === "published" ? <Action label={localize("Tarik publikasi", "Withdraw publication")} variation="destructive" onPress={() => mutation.run(
          { type: "bundle.withdraw", id: bundle.id, revision: bundle.revision },
          { title: localize("Tarik publikasi?", "Unpublish bundle?"), description: bundle.title, confirmLabel: localize("Tarik publikasi", "Withdraw publication"), destructive: true, success: localize("Publikasi ditarik.", "Bundle unpublished.") },
        )} /> : null}
        {!locked ? <Action label={localize("Hapus bundle", "Delete bundle")} variation="destructive" disabled={busy || Boolean(edit)} onPress={() => mutation.run(
          { type: "bundle.delete", id: bundle.id, revision: bundle.revision },
          { title: localize("Hapus bundle?", "Delete bundle?"), description: bundle.title, confirmLabel: localize("Hapus bundle", "Delete bundle"), destructive: true, success: localize("Bundle dihapus.", "Bundle deleted."), after: returnToReview },
        )} /> : null}
      </View>
    </Subheading>
  </>;
}
