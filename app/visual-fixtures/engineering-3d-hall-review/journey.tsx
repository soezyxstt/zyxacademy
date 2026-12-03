"use client";

import { lazy, Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { hallQuiz } from "@/tests/fixtures/engineering-3d-hall-review";
import type { HallReviewSolution } from "@/tests/fixtures/engineering-3d-hall-solution";

const ReleasedHallReview = lazy(() => import("./released-review"));

export type HallJourneyState =
  | { phase: "taking"; submitAction: (form: FormData) => void | Promise<void> }
  | { phase: "pending" }
  | { phase: "released"; selectedIndex: number; solution: HallReviewSolution };

function HallQuestionForm({ submitAction }: { submitAction: (form: FormData) => void | Promise<void> }) {
  const [selection, setSelection] = useState("");

  return (
    <form action={submitAction} className="max-w-2xl space-y-5">
      <p id="hall-quiz-prompt" className="text-body-base">{hallQuiz.prompt}</p>
      <RadioGroup value={selection} onValueChange={setSelection} name="answer" aria-labelledby="hall-quiz-prompt" required>
        {hallQuiz.options.map((option, index) => (
          <label key={option} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 text-body-sm has-[[data-state=checked]]:border-brand-primary">
            <RadioGroupItem value={String(index)} />
            <span>{option}</span>
          </label>
        ))}
      </RadioGroup>
      <Button type="submit" disabled={selection === ""}>Submit answer</Button>
    </form>
  );
}

export function HallReviewJourney({ state }: { state: HallJourneyState }) {
  return (
    <main id="main-content" className="mx-auto w-full max-w-4xl space-y-5 px-4 py-6">
      <h1 className="font-heading text-h5">{hallQuiz.title}</h1>
      {state.phase === "taking" && <HallQuestionForm submitAction={state.submitAction} />}
      {state.phase === "pending" && (
        <div role="status" className="space-y-2">
          <h2 className="font-heading text-body-base font-bold">Answer submitted</h2>
          <p className="text-body-sm text-muted-foreground">Review opens when the quiz discussion is released.</p>
        </div>
      )}
      {state.phase === "released" && (
        <Suspense fallback={<p role="status" className="text-body-sm">Opening answer review</p>}>
          <ReleasedHallReview selectedIndex={state.selectedIndex} solution={state.solution} />
        </Suspense>
      )}
    </main>
  );
}
