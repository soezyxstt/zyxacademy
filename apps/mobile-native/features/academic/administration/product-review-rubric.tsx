import { useEffect, useState } from "react";
import { View } from "react-native";
import { PEDAGOGIC_CRITERION_IDS } from "../../../../../lib/materials/quality-policy-constants";
import { Action, Field, Ink, layout, Picker } from "./ui";
import type { ProductReviewData, RubricItem } from "./product-review-client";
import { type AcademicCopy, useAcademicCopy } from "../locale";

const criterionLabels = (localize: AcademicCopy) => ({
  concept_accuracy: localize("Ketepatan konsep", "Concept accuracy"), prerequisite_completeness: localize("Kelengkapan prasyarat", "Prerequisite completeness"),
  explanation_sequence: localize("Urutan penjelasan", "Explanation sequence"), symbol_and_condition_clarity: localize("Simbol dan syarat", "Symbols and conditions"),
  example_reasoning: localize("Alasan pada contoh", "Worked example reasoning"), representation_or_visual: localize("Representasi dan visual", "Representations and visuals"),
  misconceptions_and_limits: localize("Miskonsepsi dan batasan", "Misconceptions and limits"), formative_check_and_explanation: localize("Cek pemahaman dan pembahasan", "Checks and explanations"),
});
type Criterion = typeof PEDAGOGIC_CRITERION_IDS[number];
type Draft = Partial<Omit<RubricItem, "criterionId">>;
const decisions = (localize: AcademicCopy) => [{ id: "met", label: localize("Terpenuhi", "Met") }, { id: "needs_revision", label: localize("Perlu revisi", "Needs revision") }, { id: "not_met", label: localize("Belum terpenuhi", "Not met") }] as const;

export function ProductReviewRubric({ data, busy, decide, dirty }: { data: ProductReviewData; busy: boolean;
  dirty(value: boolean): void; decide(label: string, body: Record<string, unknown>): void }) {
  const localize = useAcademicCopy();
  const [selected, setSelected] = useState<Criterion>(PEDAGOGIC_CRITERION_IDS[0]);
  const [note, setNote] = useState(data.bundle.currentReview?.notes ?? data.pedagogicReview?.notes ?? "");
  const [drafts, setDrafts] = useState<Partial<Record<Criterion, Draft>>>({});
  const draftFor = (id: Criterion): Draft => drafts[id] ?? data.pedagogicReview?.criteria.find(row => row.criterionId === id) ?? {};
  const changed = note !== (data.bundle.currentReview?.notes ?? data.pedagogicReview?.notes ?? "")
    || PEDAGOGIC_CRITERION_IDS.some(id => {
      if (!drafts[id]) return false;
      const saved = data.pedagogicReview?.criteria.find(row => row.criterionId === id);
      const next = draftFor(id);
      return saved?.status !== next.status || (saved?.reason ?? "") !== (next.reason ?? "")
        || JSON.stringify(saved?.contentAnchors ?? []) !== JSON.stringify(next.contentAnchors ?? []);
    });
  useEffect(() => dirty(changed), [dirty, changed]);
  const current = draftFor(selected);
  const change = (patch: Draft) => setDrafts({ ...drafts, [selected]: { ...current, ...patch } });
  const criteria = PEDAGOGIC_CRITERION_IDS.flatMap(criterionId => {
    const row = draftFor(criterionId);
    return row.status && row.reason?.trim() && row.contentAnchors?.length ? [{ ...row, criterionId, reason: row.reason.trim() }] : [];
  });
  const sections = data.context?.sections.flatMap(section => {
    const saved = data.blockReviews.find(r => r.productId === section.productId && r.targetType === "article_section" && r.targetId === section.sectionId);
    return saved && saved.status !== "pending" ? [{ productId: section.productId, sectionId: section.sectionId, semanticHash: section.semanticHash,
      decision: saved.status, ...(saved.notes ? { notes: saved.notes } : {}) }] : [];
  }) ?? [];
  const complete = !data.context || (criteria.length === PEDAGOGIC_CRITERION_IDS.length && sections.length === data.context.sections.length);
  const approve = complete && criteria.every(row => row.status === "met") && sections.every(row => row.decision === "approved")
    && (!data.v4ReviewContext || (data.v4ReviewContext.verificationReady && data.v4ReviewContext.verificationPlanHash && data.v4ReviewContext.verificationReceiptSignature));
  const evidence = data.draft.products.flatMap(p => {
    const entry = (targetType: RubricItem["contentAnchors"][number]["targetType"], targetId: string, label: string) =>
      ({ id: JSON.stringify([targetType, targetId]), label, value: { targetType, targetId } });
    return [entry("document", p.id, p.title ?? p.id),
      ...(p.sections ?? []).map(s => entry("section", s.id, s.title)),
      ...[...(p.blocks ?? []), ...(p.sections ?? []).flatMap(s => s.blocks)].map(b => entry("block", b.id, b.title ?? b.id)),
      ...(p.visuals ?? []).map(v => entry("visual", v.id, v.id))];
  });
  const submit = (decision: string, label: string) => decide(label, {
    decision, expectedRevision: data.bundle.checksum, reason: note.trim() || undefined,
    ...(data.context ? { policyVersion: data.context.policyVersion, contentFingerprint: data.context.contentFingerprint, criteria, sectionDecisions: sections } : {}),
    ...(data.v4ReviewContext ? { verificationPlanHash: data.v4ReviewContext.verificationPlanHash ?? undefined,
      verificationReceiptSignature: data.v4ReviewContext.verificationReceiptSignature ?? undefined } : {}),
  });
  return <View style={layout.group}>
    {data.context ? <>
      <Picker label={localize("Kriteria", "Criteria")} options={PEDAGOGIC_CRITERION_IDS.map(id => ({ id, label: criterionLabels(localize)[id] }))} selected={selected}
        onSelect={id => { const next = PEDAGOGIC_CRITERION_IDS.find(item => item === id); if (next) setSelected(next); }} />
      <Picker label={localize("Penilaian", "Assessment")} options={[...decisions(localize)]} selected={current.status ?? ""}
        onSelect={id => change({ status: decisions(localize).find(d => d.id === id)?.id })} />
      <Picker label={localize("Bukti konten", "Content evidence")} options={evidence} selected={current.contentAnchors?.[0] ? JSON.stringify([current.contentAnchors[0].targetType,current.contentAnchors[0].targetId]) : ""}
        onSelect={id => { const found = evidence.find(e => e.id === id); if (found) change({ contentAnchors: [found.value, ...(current.contentAnchors?.slice(1) ?? []).filter(a => a.targetType !== found.value.targetType || a.targetId !== found.value.targetId)] }); }} />
      <Field label={localize("Alasan penilaian", "Grading rationale")} value={current.reason ?? ""} onChangeText={reason => change({ reason })} multiline />
      <Ink kind="meta">{localize(`${criteria.length}/${PEDAGOGIC_CRITERION_IDS.length} kriteria · ${sections.length}/${data.context.sections.length} bagian`, `${criteria.length}/${PEDAGOGIC_CRITERION_IDS.length} criteria · ${sections.length}/${data.context.sections.length} sections`)}</Ink>
    </> : null}
    <Field label={localize("Catatan keputusan", "Decision notes")} value={note} onChangeText={setNote} maxLength={4000} multiline />
    <View style={layout.row}>
      <Action label={localize("Setujui bundle", "Approve bundle")} disabled={busy || !approve} onPress={() => submit("approved",localize("Setujui bundle", "Approve bundle"))} />
      {data.context ? <Action label={localize("Minta revisi", "Request revision")} disabled={busy || !complete || !note.trim()} onPress={() => submit("changes_requested",localize("Minta revisi", "Request revision"))} /> : null}
      <Action label={localize("Tolak bundle", "Reject bundle")} disabled={busy || !complete || !note.trim()} onPress={() => submit("rejected",localize("Tolak bundle", "Reject bundle"))} />
    </View>
  </View>;
}
