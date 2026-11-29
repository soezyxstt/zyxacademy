import { Suspense } from "react";
import { getAppLocale } from "@/lib/i18n/server";
import { getReviewScaffold } from "@/lib/student-assessment-review/coaching";
import { summarizeReview, type ReviewEvidence } from "@/lib/student-assessment-review/evidence";
import { ZyraAssessmentReviewPanel, type ZyraAssessmentReviewProps } from "./zyra-assessment-review-panel";
import type { Locale } from "@/lib/i18n/locale";

async function Coaching({ locale, kind }: { locale: Locale; kind: ReviewEvidence["kind"] }) {
  if (kind === "essay") return null;
  const advice = (await getReviewScaffold(locale))?.[kind];
  return advice ? <p className="mt-3 max-w-prose break-words text-body-sm">{advice}</p> : null;
}

export async function ZyraAssessmentReview(props: ZyraAssessmentReviewProps) {
  const locale = await getAppLocale();
  const first = props.released === false ? undefined : summarizeReview(props.items).targets[0];
  return <ZyraAssessmentReviewPanel {...props} locale={locale} coaching={
    first ? <Suspense fallback={null}><Coaching locale={locale} kind={first.kind} /></Suspense> : null
  } />;
}
