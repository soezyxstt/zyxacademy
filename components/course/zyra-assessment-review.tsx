import { Suspense } from "react";
import { getAppLocale } from "@/lib/i18n/server";
import { getReviewScaffold } from "@/lib/student-assessment-review/coaching";
import { summarizeReview, type ReviewEvidence } from "@/lib/student-assessment-review/evidence";
import { ZyraAssessmentReviewPanel, type ZyraAssessmentReviewProps } from "./zyra-assessment-review-panel";
import { Skeleton } from "@/components/ui/skeleton";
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
    first ? <Suspense fallback={<p aria-hidden="true" className="mt-3 max-w-prose space-y-2"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-3/4" /></p>}><Coaching locale={locale} kind={first.kind} /></Suspense> : null
  } />;
}
