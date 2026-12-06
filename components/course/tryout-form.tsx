"use client";

import { useHideMobileBottomNav } from "@/components/navigation/mobile-chrome-context";
import { useActiveAssessment } from "@/components/navigation/assessment-focus";
import { ViewportSwitch } from "@/components/navigation/viewport-switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useTryoutForm,
  type AnswerState,
  type TryoutFormProps,
  type TryoutPresentationExam,
} from "@/features/student-assessment/model/use-tryout-draft";
import { TryoutSubmitConfirmDialog } from "@/features/student-assessment/ui/shared/tryout-form-parts";
import { TryoutFormDesktop } from "@/features/student-assessment/ui/desktop/tryout-form-desktop";
import { TryoutFormMobile } from "@/features/student-assessment/ui/mobile/tryout-form-mobile";
import { CourseSkeletonRegion } from "@/components/course/skeletons/primitives";

export type { AnswerState, TryoutPresentationExam };

export function TryoutFormPendingSkeleton({ announce = true }: { announce?: boolean }) {
  return (
    <CourseSkeletonRegion announce={announce}>
      <div aria-busy="true" data-tryout-pending="" className="grid grid-cols-1 items-start gap-(--related-gap) font-sans md:gap-(--section-gap) lg:grid-cols-12">
        <div className="min-w-0 space-y-4 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 pb-2.5">
            <div className="min-w-0 flex-1 basis-36 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-3 w-20" />
              </div>
              <Skeleton className="h-1 w-full rounded-md" />
            </div>
            <Skeleton className="h-5 w-16" />
          </div>

          <div className="min-w-0 space-y-(--compact-gap)">
            <div className="space-y-1.5">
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

        <aside aria-hidden="true" className="hidden space-y-(--related-gap) lg:col-span-4 lg:block lg:border-l lg:border-border/40 lg:pl-(--section-gap)">
          <div className="flex items-center gap-2">
            <Skeleton className="size-4 rounded-sm" />
            <Skeleton className="h-4 w-36" />
          </div>
          <div className="space-y-1.5">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-4/5" />
          </div>
          <div className="grid grid-cols-5 gap-2">
            {Array.from({ length: 10 }, (_, index) => (
              <Skeleton key={index} className="h-9 rounded-md" />
            ))}
          </div>
        </aside>
      </div>
    </CourseSkeletonRegion>
  );
}

/**
 * Shared tryout orchestrator lifting persistent draft state above ViewportSwitch
 * so answers, flags, and active question index survive 767px <-> 768px transitions.
 */
export function TryoutForm(props: TryoutFormProps) {
  const controller = useTryoutForm(props);
  const active = !controller.submitted && Boolean(controller.q);
  useActiveAssessment(active);
  useHideMobileBottomNav(active);

  if (controller.submitted || !controller.q) return null;

  return (
    <>
      <ViewportSwitch
        desktop={() => <TryoutFormDesktop props={props} controller={controller} />}
        mobile={() => <TryoutFormMobile props={props} controller={controller} />}
        fallback={<TryoutFormPendingSkeleton />}
      />
      <TryoutSubmitConfirmDialog controller={controller} />
    </>
  );
}
