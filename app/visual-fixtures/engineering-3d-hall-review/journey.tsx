"use client";

import { lazy, Suspense, useCallback, useState } from "react";
import { MathText } from "@/components/course/math-text";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { hallProbeFrame } from "@/tests/fixtures/engineering-3d-hall-geometry";
import { hallQuiz, oppositeHallOrientation, type HallOrientation } from "@/tests/fixtures/engineering-3d-hall-review";
import { ThreeLessonFigure } from "@/tests/visual/engineering-3d-prototype/three-lesson-figure";
import type { HallReviewSolution } from "@/tests/fixtures/engineering-3d-hall-solution";

const ReleasedHallReview = lazy(() => import("./released-review"));

export type HallJourneyState =
  | { phase: "taking"; orientation?: HallOrientation; submitAction: (form: FormData) => void | Promise<void> }
  | { phase: "pending" }
  | { phase: "released"; orientation?: HallOrientation; selectedIndex: number; solution: HallReviewSolution; otherSetupHref?: string };

function HallQuestionForm({ submitAction, initialOrientation }: {
  submitAction: (form: FormData) => void | Promise<void>;
  initialOrientation: HallOrientation;
}) {
  const [selection, setSelection] = useState("");
  const [orientation, setOrientation] = useState(initialOrientation);
  const finalGeometry = useCallback(() => hallProbeFrame(10, true, false, false, orientation, true), [orientation]);

  function rotateProbe() {
    setOrientation(oppositeHallOrientation(orientation));
    setSelection("");
  }

  return (
    <form action={submitAction} className="max-w-2xl space-y-5">
      <div className="space-y-3">
        <p id="hall-quiz-prompt" className="text-body-base">{hallQuiz.prompt}</p>
        <p className="text-body-base">
          <MathText>{String.raw`$|\vec B| \propto 1/r, \quad B_{\mathrm{probe}} = \vec B \cdot \hat n$`}</MathText>
        </p>
      </div>
      <section aria-label="Setup for the question" className="space-y-3">
        <ThreeLessonFigure
          id="wire"
          locale="en"
          title="Final wire and probe setup"
          frameAt={finalGeometry}
          description="The orange arrow shows current I. The green arrow shows the positive probe axis."
          geometryOnly
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" aria-pressed={orientation !== initialOrientation} onClick={rotateProbe}>
            Rotate probe 180°
          </Button>
          <Collapsible>
            <CollapsibleTrigger asChild><Button type="button" variant="ghost">Geometry in words</Button></CollapsibleTrigger>
            <CollapsibleContent className="pt-2 text-body-sm text-muted-foreground">
              The axes form a right-handed system. The wire lies on the y-axis and the final current points along −y.
              The probe sits 10 cm along +x, with its positive axis pointing along {orientation === "forward" ? "−z" : "+z"}.
            </CollapsibleContent>
          </Collapsible>
        </div>
      </section>
      <input type="hidden" name="orientation" value={orientation} />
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
      {state.phase === "taking" && (
        <HallQuestionForm key={state.orientation} initialOrientation={state.orientation ?? "forward"} submitAction={state.submitAction} />
      )}
      {state.phase === "pending" && (
        <div role="status" className="space-y-2">
          <h2 className="font-heading text-body-base font-bold">Answer submitted</h2>
          <p className="text-body-sm text-muted-foreground">Review opens when the quiz discussion is released.</p>
        </div>
      )}
      {state.phase === "released" && (
        <Suspense fallback={<p role="status" className="text-body-sm">Opening answer review</p>}>
          <ReleasedHallReview selectedIndex={state.selectedIndex} solution={state.solution} orientation={state.orientation ?? "forward"} />
          {state.otherSetupHref && <Button variant="outline" asChild><a href={state.otherSetupHref}>Try the other setup</a></Button>}
        </Suspense>
      )}
    </main>
  );
}
