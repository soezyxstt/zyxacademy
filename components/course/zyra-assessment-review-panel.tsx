import Link from "next/link";
import { MathText } from "@/components/course/math-text";
import type { ReactNode } from "react";
import { AssessmentUiRenderer } from "@/components/course/assessment-ui-sdk";
import { AssessmentChartDataDisclosure } from "@/components/course/assessment-ui-sdk/block-primitives";
import { summarizeReview, type ReviewEvidence } from "@/lib/student-assessment-review/evidence";
import type { Locale } from "@/lib/i18n/locale";

export type ZyraAssessmentReviewProps = {
  items: ReviewEvidence[]; released?: boolean; pendingManual?: boolean; diagnosisHref?: string; questionHref: string;
};

export function ZyraAssessmentReviewPanel({ items, released = true, pendingManual = false, diagnosisHref, questionHref, locale, coaching }: ZyraAssessmentReviewProps & {
  locale: Locale; coaching?: ReactNode;
}) {
  const en = locale === "en";
  const { counts, targets } = summarizeReview(released ? items : []);
  const buckets = [
    { value: counts.correct, label: en ? "Correct" : "Benar", style: "bg-status-success" },
    { value: counts.revisit, label: en ? "Revisit" : "Pelajari ulang", style: "bg-status-warning" },
    { value: counts.manual, label: en ? "Tutor assessment" : "Penilaian tutor", style: "bg-muted-foreground" },
  ];
  const visibleBuckets = buckets.filter(b => b.value > 0);
  const receiptLabels = en
    ? { text: "Written answer received", file: "Attachment received", both: "Written answer and attachment received", blank: "No answer submitted" }
    : { text: "Jawaban tertulis diterima", file: "Lampiran diterima", both: "Jawaban tertulis dan lampiran diterima", blank: "Tidak ada jawaban terkirim" };
  const receipts = released ? items.filter(t => t.receipt) : [];
  const refs = targets.map(t => t.order).join(", ");
  const hint = !released
    ? (en ? "Your attempt has been saved. Question feedback follows the release schedule." : "Jawaban tersimpan. Ulasan per soal mengikuti jadwal pembukaan pembahasan.")
    : counts.revisit ? (en ? `Retry question(s) ${refs} before opening the explanation. Compare the first step where your approach differs.` : `Coba kerjakan kembali soal ${refs} sebelum membuka pembahasan. Bandingkan langkah pertama yang berbeda.`)
    : counts.correct ? (en ? `On question ${refs}, explain why your method works without checking the key.` : `Pada soal ${refs}, coba jelaskan mengapa caranya tepat tanpa melihat kunci jawaban.`)
    : pendingManual ? (en ? "Your answers are awaiting tutor grading. Zyra does not grade essays or inspect attachments." : "Jawaban menunggu penilaian tutor. Zyra tidak menilai esai atau memeriksa lampiran.")
    : (en ? "Refer to the tutor’s assessment for written responses." : "Untuk jawaban uraian, lihat hasil penilaian tutor.");
  return <section aria-label={en ? "Zyra review" : "Ulasan Zyra"} className="my-4 rounded-xl border border-border bg-card p-4">
    <h2 className="font-heading text-body-base font-semibold">{en ? "Zyra review" : "Ulasan Zyra"}</h2>
    {released && visibleBuckets.length > 0 && <div className="my-3 space-y-2">
      <div aria-hidden="true" className="flex h-1.5 gap-0.5 overflow-hidden rounded-md">{visibleBuckets.map(b => <span key={b.label} className={b.style} style={{flex: b.value}} />)}</div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-xs">{visibleBuckets.map(b => <li key={b.label}>{b.label}: <strong>{b.value}</strong></li>)}</ul>
      <AssessmentChartDataDisclosure locale={locale} spec={{
        chartType: "bar",
        xLabel: en ? "Result" : "Hasil",
        yLabel: en ? "Questions" : "Jumlah soal",
        data: buckets.map(({ label, value }) => [label, value]),
        summary: en ? "Assessment results" : "Hasil penilaian",
      }} />
    </div>}
    <AssessmentUiRenderer spec={{version: 1, blocks: [{ id: "review-next-step", type: "callout", tone: "tip", content: hint }]}} />
    {receipts.length > 0 && <dl className="mt-3 space-y-1 text-body-sm">
      {(Object.keys(receiptLabels) as Array<keyof typeof receiptLabels>).map(kind => {
        const group = receipts.filter(t => t.receipt === kind);
        return group.length > 0 && <div key={kind} className="flex flex-wrap gap-x-2">
          <dt className="text-muted-foreground">{receiptLabels[kind]}:</dt>
          <dd>{group.map((t, i) => <span key={t.order}>{i > 0 ? ", " : ""}<a className="text-primary underline underline-offset-4" href={questionHref + t.order + "#assessment-answer-review"}>{en ? "Question" : "Soal"} {t.order}</a></span>)}</dd>
        </div>;
      })}
    </dl>}
    {counts.manual > 0 && targets.length > 0 && <p className="mt-2 text-body-xs text-muted-foreground">{en ? "Written responses and attachments are assessed separately by the tutor." : "Jawaban uraian dan lampiran dinilai terpisah oleh tutor."}</p>}
    {targets.some(t => t.choice) && <ul className="mt-3 divide-y divide-border text-body-sm">{targets.filter(t => t.choice).map(t =>
      <li key={t.order} className="py-2"><strong>{en ? "Question" : "Soal"} {t.order}</strong>
        <div><span className="text-muted-foreground">{en ? "Your choice: " : "Pilihanmu: "}</span><MathText>{t.choice!.selected || (en ? "No choice" : "Tidak dipilih")}</MathText></div>
        <div><span className="text-muted-foreground">{en ? "Answer key: " : "Kunci: "}</span><MathText>{t.choice!.expected}</MathText></div>
      </li>
    )}</ul>}
    {released && (targets.length > 0 || diagnosisHref) && <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-body-sm">
      {targets.map(target => <a key={target.order} className="font-medium text-primary underline underline-offset-4" href={questionHref + target.order + "#assessment-answer-review"}>{en ? "Review question" : "Bahas soal"} {target.order}</a>)}
      {diagnosisHref && <Link className="text-primary underline underline-offset-4" href={diagnosisHref}>{en ? "Full diagnosis" : "Diagnosis lengkap"}</Link>}
    </div>}
    {targets.length > 0 && coaching}
  </section>;
}
