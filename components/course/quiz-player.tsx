"use client";

import { StudentAccountBoundary } from "@/components/student-account-boundary";
import { useHideMobileBottomNav } from "@/components/navigation/mobile-chrome-context";
import { useActiveAssessment } from "@/components/navigation/assessment-focus";
import { ViewportSwitch } from "@/components/navigation/viewport-switch";
import { Skeleton } from "@/components/ui/skeleton";
import { useQuizPlayer } from "@/hooks/use-quiz-player";
import { useQuizSubmission } from "@/hooks/use-quiz-submission";
import type { QuizPlayerProps, QuizSubmission } from "@/lib/quiz/player-state";
import { QuizSubmitConfirmDialog } from "@/features/student-assessment/ui/shared/quiz-player-parts";
import { QuizPlayerDesktop } from "@/features/student-assessment/ui/desktop/quiz-player-desktop";
import { QuizPlayerMobile } from "@/features/student-assessment/ui/mobile/quiz-player-mobile";

export type { QuizPlayerProps } from "@/lib/quiz/player-state";

function QuizPlayerLoading() {
  return (
    <div aria-busy="true" data-quiz-pending="" className="grid grid-cols-1 items-start gap-(--related-gap) font-sans md:gap-(--section-gap) lg:grid-cols-12">
      <div className="min-w-0 space-y-4 lg:col-span-8">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border/50 pb-2.5">
          <div className="min-w-0 flex-1 basis-40 space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-3 w-24" />
            </div>
            <Skeleton className="h-1 w-full rounded-md" />
          </div>
          <Skeleton className="h-5 w-16" />
        </div>

        <div className="min-w-0 space-y-(--compact-gap)">
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-5 w-11/12 max-w-xl" />
            <Skeleton className="h-5 w-3/5 max-w-md" />
          </div>
          <ul className="divide-y divide-border/55 border-y border-border/55">
            {[1, 2, 3, 4].map((option) => (
              <li key={option} className="flex min-h-11 items-start gap-2.5 py-2 pr-2 pl-1 sm:px-2">
                <Skeleton className="mt-0.5 size-4 shrink-0 rounded-full" />
                <Skeleton className="h-4 w-1/2 max-w-sm" />
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-end gap-2">
          <Skeleton className="mr-auto h-9 w-24 rounded-md" />
          <Skeleton className="size-9 rounded-md" />
          <Skeleton className="size-9 rounded-md" />
        </div>
      </div>

      <aside aria-hidden="true" className="hidden space-y-(--compact-gap) lg:col-span-4 lg:block lg:border-l lg:border-border/40 lg:pl-(--section-gap) md:space-y-(--group-gap)">
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Skeleton className="size-4 rounded-sm" />
            <Skeleton className="h-4 w-36" />
          </div>
          <div className="grid grid-cols-5 gap-2">
            {Array.from({ length: 10 }, (_, index) => (
              <Skeleton key={index} className="h-9 rounded-md" />
            ))}
          </div>
          <div className="space-y-2 border-t border-border pt-3">
            <Skeleton className="h-3 w-40" />
            <div className="grid grid-cols-2 gap-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-3 w-20" />
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}

/** The demo adapter never mounts an authenticated query or mutation. */
export function QuizPlayer(props: QuizPlayerProps) {

  if (props.transport) {
    const transport = props.transport;
    return (
      <QuizPlayerContent
        key={props.attemptId}
        {...props}
        submit={({ answers, durationSeconds }) =>
          transport.submit(answers, durationSeconds)
        }
      />
    );
  }
  return (
    <StudentAccountBoundary>
      {({ data }) =>
        data?.user && (!props.expectedUserId || data.user.id === props.expectedUserId) ? (
          <LiveQuizPlayer
            key={`${data.user.id}:${props.attemptId}`}
            {...props}
            userId={data.user.id}
          />
        ) : (
          <QuizPlayerLoading />
        )
      }
    </StudentAccountBoundary>
  );
}

function LiveQuizPlayer(props: QuizPlayerProps & { userId: string }) {
  const mutation = useQuizSubmission(props.userId, props.attemptId, props.courseId);
  return <QuizPlayerContent {...props} submit={mutation.mutateAsync} />;
}

/**
 * Shared controller lifted above ViewportSwitch so answers, flags, timers,
 * uploads, and active question index survive 767px <-> 768px viewport transitions.
 */
function QuizPlayerContent(
  props: QuizPlayerProps & { submit: (payload: QuizSubmission) => Promise<unknown> }
) {
  const controller = useQuizPlayer(props, props.submit);
  const q = controller.sorted[controller.index];
  const active = Boolean(q) && !controller.isSubmitted;
  useActiveAssessment(active);
  useHideMobileBottomNav(active);

  if (!q) {
    return (
      <div className="py-4 text-center">
        <p className="text-body-sm text-muted-foreground">
          {controller.t("quiz.noQuestions")}
        </p>
      </div>
    );
  }

  return (
    <>
      <ViewportSwitch
        desktop={() => <QuizPlayerDesktop props={props} controller={controller} />}
        mobile={() => <QuizPlayerMobile props={props} controller={controller} />}
        fallback={<QuizPlayerLoading />}
      />
      <QuizSubmitConfirmDialog controller={controller} />
    </>
  );
}
