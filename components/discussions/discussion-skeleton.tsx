import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function QuestionListRows({ count }: { count: number }) {
  return (
    <div className="divide-y divide-border" aria-hidden="true">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="min-w-0 space-y-2 px-3 py-3">
          <div className="space-y-1.5">
            <Skeleton className={cn("h-4", index % 2 === 0 ? "w-4/5" : "w-3/4")} />
            {index % 3 === 0 && <Skeleton className="h-4 w-2/5" />}
          </div>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <Skeleton className="h-3 w-24 max-w-full" />
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Skeleton className="h-3 w-6" />
              <Skeleton className="h-3 w-14" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

export function DiscussionQuestionListSkeleton({ count = 5, label }: { count?: number; label?: string }) {
  return (
    <div role="status" className="min-w-0">
      {label && <span className="sr-only">{label}</span>}
      <QuestionListRows count={count} />
    </div>
  );
}

function ThreadBodySkeleton({
  backButton,
  hideHeader = false,
  messagesPaddingClassName = "p-3 @min-[52rem]/discussions:p-5",
}: {
  backButton?: ReactNode;
  hideHeader?: boolean;
  messagesPaddingClassName?: string;
}) {
  const bubbles = [
    { own: false, width: "w-3/4", lines: 2 },
    { own: true, width: "w-2/3", lines: 2 },
    { own: false, width: "w-4/5", lines: 3 },
  ];
  return (
    <div className="flex h-full min-h-0 flex-col">
      {!hideHeader && (
        <div className="shrink-0 border-b border-border p-3">
          <div className="flex items-start gap-2">
            {backButton}
            <div className="min-w-0 flex-1 space-y-1.5" aria-hidden="true">
              <Skeleton className="h-6 w-2/3 max-w-md" />
              <Skeleton className="h-3 w-32" />
            </div>
            <Skeleton className="size-8 shrink-0 rounded-md" />
            <Skeleton className="size-8 shrink-0 rounded-md" />
          </div>
        </div>
      )}
      <div className={cn("min-h-0 flex-1 space-y-4 overflow-hidden", messagesPaddingClassName)} aria-hidden="true">
        <div className="flex justify-center py-1">
          <Skeleton className="h-5 w-20 max-w-full rounded-md" />
        </div>
        {bubbles.map((bubble, index) => (
          <div key={index} className={cn("flex min-w-0 items-start gap-2 md:gap-2.5", bubble.own && "flex-row-reverse")}>
            {!bubble.own && <Skeleton className="mt-0.5 size-7 shrink-0 rounded-full md:size-9" />}
            <div className={cn("flex min-w-0 flex-1 flex-col gap-1", bubble.own ? "items-end" : "items-start")}>
              <div
                className={cn(
                  "min-w-0 max-w-[92%] space-y-2 rounded-2xl border px-2.5 py-1.5 md:max-w-[85%] md:px-3.5 md:py-2.5",
                  bubble.width,
                  bubble.own
                    ? "mr-1.5 rounded-tr-sm border-primary/25 bg-card"
                    : "rounded-tl-sm border-border bg-card shadow-2xs"
                )}
              >
                <div className="mb-0.5 flex items-center justify-between gap-2.5 md:mb-1 md:gap-3">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Skeleton className="h-3.5 w-24" />
                    <Skeleton className="h-4 w-12 rounded-md" />
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Skeleton className="h-3 w-10" />
                    <Skeleton className="size-6 rounded-md" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Skeleton className="h-3.5 w-full" />
                  <Skeleton className="h-3.5 w-5/6" />
                  {bubble.lines > 2 && <Skeleton className="h-3.5 w-2/3" />}
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div
        className="shrink-0 border-t border-border bg-background p-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:p-3 md:pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
        aria-hidden="true"
      >
        <div className="space-y-2 rounded-2xl border border-border bg-background/95 p-1.5 shadow-sm">
          <div className="space-y-1.5 px-1 py-1">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
          <div className="flex items-center justify-between gap-1 pt-1">
            <div className="flex items-center gap-0.5">
              {[0, 1, 2, 3, 4].map((tool) => (
                <Skeleton key={tool} className="size-7 rounded-md" />
              ))}
            </div>
            <Skeleton className="size-8 shrink-0 rounded-lg" />
          </div>
        </div>
      </div>
    </div>
  );
}

export function DiscussionThreadSkeleton({
  label,
  backButton,
  hideHeader,
  messagesPaddingClassName,
}: {
  label?: string;
  backButton?: ReactNode;
  hideHeader?: boolean;
  messagesPaddingClassName?: string;
}) {
  return (
    <div role="status" className="flex h-full min-h-0 flex-col">
      {label && <span className="sr-only">{label}</span>}
      <ThreadBodySkeleton backButton={backButton} hideHeader={hideHeader} messagesPaddingClassName={messagesPaddingClassName} />
    </div>
  );
}

export function DiscussionWorkspaceSkeleton({ label }: { label?: string }) {
  return (
    <div role="status" className="@container/discussions min-w-0">
      {label && <span className="sr-only">{label}</span>}
      {/* Height mirrors the JS-measured real frames: mobile fills the viewport minus the sticky navbar, the bottom nav, and the pt-2 page offset; desktop fills to the viewport bottom minus the md pt-3/pb-3 page padding. The switch is the md viewport breakpoint used by ViewportSwitch, while the pane split stays container based. */}
      <div className="relative flex h-[calc(100dvh-var(--mobile-navbar-height,3.25rem)-var(--mobile-bottom-nav-height,3.75rem)-0.5rem)] min-h-0 min-w-0 overflow-hidden md:h-[calc(100dvh-1.5rem)]" aria-hidden="true">
        <aside className="flex min-h-0 min-w-0 flex-1 flex-col @min-[52rem]/discussions:w-[21rem] @min-[52rem]/discussions:flex-none @min-[52rem]/discussions:border-r @min-[52rem]/discussions:border-border">
          <div className="hidden min-w-0 shrink-0 items-center gap-1.5 border-b border-border py-1.5 md:flex @min-[52rem]/discussions:pr-3">
            <Skeleton className="h-9 min-w-0 flex-1 rounded-md" />
            <Skeleton className="size-8 shrink-0 rounded-md" />
            <Skeleton className="size-8 shrink-0 rounded-md" />
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <QuestionListRows count={6} />
          </div>
        </aside>
        <section className="hidden min-h-0 min-w-0 flex-1 flex-col @min-[52rem]/discussions:flex">
          <ThreadBodySkeleton />
        </section>
        <Skeleton className="fixed right-4 bottom-[calc(var(--mobile-bottom-nav-height,3.75rem)+3.5rem)] size-12 rounded-xl md:hidden" />
      </div>
    </div>
  );
}

export function DiscussionReportsSkeleton({ count = 4, label }: { count?: number; label?: string }) {
  return (
    <div role="status" className="min-w-0">
      {label && <span className="sr-only">{label}</span>}
      <div className="overflow-x-auto border-y border-border/60" aria-hidden="true">
        <div className="divide-y divide-border/60">
          {Array.from({ length: count }).map((_, index) => (
            <div
              key={index}
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-2 p-3 @min-[52rem]/discussions:grid-cols-[1.2fr_1.4fr_auto_auto_auto] @min-[52rem]/discussions:items-center @min-[52rem]/discussions:gap-4"
            >
              <div className="col-span-2 min-w-0 @min-[52rem]/discussions:col-span-1">
                <Skeleton className="h-4 w-4/5 max-w-full" />
              </div>
              <div className="col-span-2 min-w-0 space-y-1 @min-[52rem]/discussions:col-span-1">
                <Skeleton className="h-3.5 w-28 max-w-full" />
                <Skeleton className="h-3 w-44 max-w-full" />
              </div>
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-6 w-16 rounded-md" />
              <div className="col-span-2 flex gap-1 @min-[52rem]/discussions:col-span-1">
                <Skeleton className="h-7 w-16 rounded-md" />
                <Skeleton className="h-7 w-14 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
