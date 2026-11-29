import { createRoot } from "react-dom/client";
import { NextIntlClientProvider } from "next-intl";
import { ZyraAssessmentReviewPanel } from "@/components/course/zyra-assessment-review-panel";
import { reviewEvidence, type ReviewEvidence } from "@/lib/student-assessment-review/evidence";
import learning from "@/messages/id/learning.json";
import ui from "@/messages/id/ui.json";

const params = new URLSearchParams(location.search), state = params.get("state");
const essays: ReviewEvidence[] = [
  { ...reviewEvidence(3, "essay", null), receipt:"file" },
  { ...reviewEvidence(4, "essay", null), receipt:"blank" },
];
const objective = [
  reviewEvidence(1, "multiple_choice", true),
  reviewEvidence(2, "multiple_choices", false, {selected:"A. Tekanan tetap",expected:"B. Volume tetap"}),
];
const en = state === "held";
createRoot(document.getElementById("root")!).render(
  <NextIntlClientProvider locale={en ? "en" : "id"} messages={{learning,ui}} timeZone="UTC">
    <main className="mx-auto max-w-3xl px-4">
      <ZyraAssessmentReviewPanel locale={en ? "en" : "id"} released={!en} pendingManual
        questionHref="/review?q=" diagnosisHref="/diagnosis" items={state === "essay" ? essays : [...objective,...essays]}/>
    </main>
  </NextIntlClientProvider>
);
