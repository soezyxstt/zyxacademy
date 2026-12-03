"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FocusedAssessmentReview } from "@/components/course/focused-assessment-review";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { checkAnswerCorrectness } from "@/lib/gamification/question-grading";
import { hallInspectionBlockId, hallQuiz, type HallOrientation } from "@/tests/fixtures/engineering-3d-hall-review";
import type { HallReviewSolution } from "@/tests/fixtures/engineering-3d-hall-solution";
import { hallProbeFrame, signedHallMicrotesla } from "@/tests/fixtures/engineering-3d-hall-geometry";
import { ThreeLessonFigure } from "@/tests/visual/engineering-3d-prototype/three-lesson-figure";

function HallProbeFigure({ orientation }: { orientation: HallOrientation }) {
  const [sample, setSample] = useState(5);
  const [reversed, setReversed] = useState(false);
  const [alongWire, setAlongWire] = useState(false);
  const buildFrame = useCallback((radius: number, reversed: boolean, flat: boolean) =>
    hallProbeFrame(radius, reversed, flat, alongWire, orientation), [alongWire, orientation]);
  return (
    <Collapsible className="mt-4 space-y-3">
      <CollapsibleTrigger asChild>
        <Button variant="outline">Inspect the field</Button>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div data-assessment-scene-3d="hall-probe" className="space-y-3">
          <p className="text-body-sm">The green arrow shows the positive probe axis. The orange field arrow shows the magnetic field at the probe.</p>
          <ThreeLessonFigure
            id="wire"
            locale="en"
            title="Field at the Hall probe"
            control={{ sample, reversed }}
            onSampleChange={setSample}
            onReverse={() => setReversed(current => !current)}
            reverseLabel="Reverse supply"
            frameAt={buildFrame}
            displayReading={(radius, supplyReversed) => {
              const reading = signedHallMicrotesla(radius, supplyReversed, alongWire, orientation);
              const sign = reading < 0 ? "−" : reading > 0 ? "+" : "";
              return `Hall reading ${sign}${Math.abs(reading).toFixed(1)} µT`;
            }}
          />
          <Button type="button" size="sm" variant="outline" aria-pressed={alongWire} onClick={() => setAlongWire(axis => !axis)}>
            Align probe with the wire
          </Button>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export default function ReleasedHallReview({ selectedIndex, solution, orientation }: {
  selectedIndex: number;
  solution: HallReviewSolution;
  orientation: HallOrientation;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const correct = checkAnswerCorrectness({
    question_type: "multiple_choice",
    correct_indices: [solution.correctIndex],
  }, selectedIndex);
  return (
    <section aria-labelledby="hall-review-title">
      <h2 ref={heading} id="hall-review-title" tabIndex={-1} className="font-heading text-body-base font-bold">Answer review</h2>
      <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-body-sm">
        <div className="flex gap-2"><dt>Your answer</dt><dd className="font-semibold">{hallQuiz.options[selectedIndex]}</dd></div>
        <div className="flex gap-2"><dt>Correct answer</dt><dd className="font-semibold">{hallQuiz.options[solution.correctIndex]}</dd></div>
      </dl>
      <FocusedAssessmentReview
        courseId={hallQuiz.courseId}
        assessmentKind="quiz"
        assessmentId={hallQuiz.id}
        attemptId="hall-probe-fixture-attempt"
        questions={[{
          id: hallQuiz.questionId,
          prompt: hallQuiz.prompt,
          questionType: "multiple_choice",
          options: hallQuiz.options,
          status: correct ? "correct" : "incorrect",
          studentSelectedIndices: [selectedIndex],
          correctIndices: [solution.correctIndex],
          explanationUi: { ...solution.explanation },
        }]}
        defaultViewMode="all"
        syncQueryParam={false}
        renderExplanationHost={({ children }) => children(blockId =>
          blockId === hallInspectionBlockId ? <HallProbeFigure orientation={orientation} /> : null,
        )}
      />
    </section>
  );
}
