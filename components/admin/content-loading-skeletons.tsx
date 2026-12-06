import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";

export function ProductCatalogSkeleton() {
  return (
    <AdminLoadingStatus
      className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card"
    >
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-5 w-16" />
            </div>
            <Skeleton className="h-5 w-48 max-w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>
          <Skeleton className="h-8 w-20 shrink-0" />
        </div>
      ))}
    </AdminLoadingStatus>
  );
}

export function VoucherListSkeleton() {
  return (
    <AdminLoadingStatus>
      <div className="hidden md:block" aria-hidden="true">
        <div className="divide-y divide-border/60 border-y border-border/60">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="flex items-center gap-4 px-4 py-3">
              <Skeleton className="h-4 w-32 max-w-full" />
              <Skeleton className="h-5 w-16 shrink-0" />
              <Skeleton className="h-4 w-20 shrink-0" />
              <Skeleton className="h-4 w-24 shrink-0" />
              <Skeleton className="ml-auto h-5 w-20 shrink-0" />
              <Skeleton className="size-7 shrink-0" />
            </div>
          ))}
        </div>
      </div>
      <ul className="divide-y divide-border/40 border-y border-border md:hidden" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((row) => (
          <li key={row} className="space-y-2 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Skeleton className="h-4 w-28 max-w-full" />
                <Skeleton className="h-5 w-12 shrink-0" />
              </div>
              <Skeleton className="h-5 w-16 shrink-0" />
            </div>
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </li>
        ))}
      </ul>
    </AdminLoadingStatus>
  );
}

export function QuizPreviewSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-border">
      {[0, 1, 2].map((question) => (
        <div key={question} className="space-y-3 py-4 first:pt-0">
          <div className="flex justify-between gap-2">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-5 w-20" />
          </div>
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-3/4" />
          <div className="space-y-2 pl-3">
            {[0, 1, 2, 3].map((option) => (
              <Skeleton key={option} className="h-4 w-2/3" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ReviewDetailSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 p-2" aria-hidden="true">
        <div className="flex items-center gap-1.5">
          <Skeleton className="h-8 w-10 shrink-0" />
          <Skeleton className="h-3 w-10" />
          <Skeleton className="h-8 w-10 shrink-0" />
        </div>
        <Skeleton className="h-8 w-40 max-w-full shrink-0" />
      </div>
      <div className="space-y-4" aria-hidden="true">
        <Skeleton className="h-6 w-48 max-w-full" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-40 w-full" />
        <div className="divide-y divide-border border-y border-border">
          {[0, 1, 2].map((row) => (
            <div key={row} className="space-y-2 p-4">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ZyraOpsSkeleton({ showHeader = true }: { showHeader?: boolean }) {
  return (
    <AdminLoadingStatus
      kind="zyraOps"
      className={showHeader ? "space-y-4 border-y border-border py-6" : "space-y-4"}
    >
      {showHeader && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-6 w-40 max-w-full" />
          <Skeleton className="size-9 shrink-0" />
        </div>
      )}
      <div className="space-y-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-2/3 max-w-full" />
      </div>
      <div className="flex flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2">
        {[0, 1, 2, 3, 4].map((item) => (
          <div
            key={item}
            className="flex items-baseline justify-between gap-3 py-1.5 sm:inline-flex sm:justify-start sm:gap-2 sm:py-0"
          >
            <Skeleton className="h-3.5 w-20 max-w-full" />
            <Skeleton className="h-4 w-10 shrink-0" />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-4">
        <Skeleton className="h-4 w-48 max-w-full" />
        <Skeleton className="h-4 w-40 max-w-full" />
        <Skeleton className="h-4 w-36 max-w-full" />
      </div>
      <div className="space-y-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-3 w-64 max-w-full" />
        <div className="divide-y divide-border/60 border-b border-border/60">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center justify-between gap-3 px-3 py-1.5">
              <Skeleton className="h-3 w-24 max-w-full" />
              <Skeleton className="hidden h-3 w-10 sm:block" />
              <Skeleton className="hidden h-3 w-10 md:block" />
              <Skeleton className="h-3 w-10 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </AdminLoadingStatus>
  );
}

export function ParticipantPickerSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-border">
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex gap-3 p-3">
          <Skeleton className="size-4 shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-48 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function LeaderboardRowsSkeleton({
  label,
  announce = true,
}: {
  label?: string;
  announce?: boolean;
}) {
  return (
    <div
      role={announce ? "status" : undefined}
      aria-label={announce ? label : undefined}
    >
      <div className="divide-y divide-border md:hidden" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
            <Skeleton className="h-8 w-20 shrink-0" />
          </div>
        ))}
      </div>
      <div className="hidden divide-y divide-border md:block" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="flex items-center gap-4 px-4 py-3">
            <Skeleton className="h-4 w-8 shrink-0" />
            <Skeleton className="h-4 min-w-0 flex-1" />
            <Skeleton className="h-4 w-16 shrink-0" />
            <Skeleton className="h-4 w-16 shrink-0" />
            <Skeleton className="h-4 w-16 shrink-0" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ZyraUsageSkeleton() {
  return (
    <AdminLoadingStatus
      kind="zyraUsage"
      className="space-y-6"
    >
      <div className="min-w-0 space-y-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-56 w-full md:h-72" />
      </div>
      <div className="space-y-3">
        <Skeleton className="h-6 w-40 max-w-full" />
        <div className="divide-y divide-border border-y border-border">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex gap-4 px-4 py-2.5">
              <Skeleton className="h-4 min-w-0 flex-1" />
              <Skeleton className="h-4 w-16 shrink-0" />
              <Skeleton className="hidden h-4 w-16 shrink-0 sm:block" />
            </div>
          ))}
        </div>
      </div>
    </AdminLoadingStatus>
  );
}

export function FormListSkeleton() {
  return (
    <AdminLoadingStatus
      className="divide-y divide-border border-y border-border"
    >
      {[0, 1, 2].map((row) => (
        <div key={row} className="space-y-4 p-4">
          <div className="flex justify-between gap-3">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-5 w-48 max-w-full" />
              <Skeleton className="h-3 w-32" />
            </div>
            <Skeleton className="h-5 w-20 shrink-0" />
          </div>
          <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            <Skeleton className="h-9 w-28" />
            <Skeleton className="h-9 w-40" />
            <Skeleton className="size-9" />
          </div>
        </div>
      ))}
    </AdminLoadingStatus>
  );
}

export function QuestionPickerSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="divide-y divide-border border-y border-border">
      {[0, 1, 2].map((row) => (
        <div
          key={row}
          className="flex gap-3 px-3 py-2.5"
        >
          <Skeleton className="size-4 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex gap-2">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-5 w-16" />
            </div>
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function AdminLoadingHeader() {
  return null;
}

export function OpsMetricsSkeleton() {
  return (
    <AdminLoadingStatus className="space-y-(--section-gap)">
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-5 w-44 max-w-full" />
        <Skeleton className="hidden size-9 md:block" />
      </div>
      <div className="flex flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2">
        {[0, 1].map((stat) => (
          <div key={stat} className="flex items-center justify-between gap-3 py-1.5 sm:inline-flex sm:justify-start sm:gap-2 sm:py-0">
            <Skeleton className="h-3.5 w-20 max-w-full" />
            <Skeleton className="h-4 w-10" />
          </div>
        ))}
      </div>
      <div className="space-y-1">
        <Skeleton className="mb-2 h-4 w-36" />
        <div className="divide-y divide-border/60 border-t border-border/60">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex justify-between gap-3 py-(--row-padding)">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-4 w-20 shrink-0" />
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <Skeleton className="mb-2 h-4 w-36" />
        <div className="grid border-t border-border/60 sm:grid-cols-2 sm:gap-x-(--section-gap)">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="border-b border-border/60 py-(--row-padding) last:border-b-0 sm:nth-last-2:border-b-0">
              <Skeleton className="h-4 w-40 max-w-full" />
            </div>
          ))}
        </div>
      </div>
    </AdminLoadingStatus>
  );
}

export function FlagsSkeleton() {
  return (
    <AdminLoadingStatus className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div className="space-y-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-3 w-28" />
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-9 w-32" />
          <Skeleton className="h-9 w-24" />
        </div>
      </div>
      <div className="flex flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2">
        {[0, 1, 2, 3].map((item) => (
          <div
            key={item}
            className="flex items-center justify-between gap-3 py-1.5 sm:inline-flex sm:justify-start sm:gap-2 sm:py-0"
          >
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-4 w-10" />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-9 min-w-[140px] flex-1" />
        <Skeleton className="h-9 w-32" />
      </div>
      <div className="divide-y divide-border border-y border-border">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="flex items-center gap-3 p-4">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="h-3 w-2/3" />
            </div>
            <Skeleton className="h-6 w-12" />
          </div>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}

export function AiAnalyticsSkeleton({ label }: { label?: string }) {
  return (
    <AdminLoadingStatus aria-label={label} className="space-y-8 md:space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-3 w-48 max-w-full" />
        <Skeleton className="size-9 shrink-0" />
      </div>
      <div className="flex flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2">
        {[0, 1, 2, 3].map((item) => (
          <div
            key={item}
            className="flex items-center justify-between gap-3 py-1.5 sm:inline-flex sm:justify-start sm:gap-2 sm:py-0"
          >
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-4 w-12" />
          </div>
        ))}
      </div>
      <div className="space-y-3" aria-hidden="true">
        <Skeleton className="h-5 w-40 max-w-full" />
        <div className="hidden divide-y divide-border/60 border-y border-border/60 md:block">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-4 px-4 py-2.5">
              <Skeleton className="h-4 min-w-0 flex-1" />
              <Skeleton className="h-4 w-20 shrink-0" />
              <Skeleton className="h-4 w-16 shrink-0" />
              <Skeleton className="h-4 w-16 shrink-0" />
            </div>
          ))}
        </div>
        <div className="divide-y divide-border/30 md:hidden">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-4 w-12 shrink-0" />
            </div>
          ))}
        </div>
      </div>
      <Skeleton className="h-56 w-full md:h-72" />
    </AdminLoadingStatus>
  );
}

export function KeysSkeleton() {
  return (
    <AdminLoadingStatus className="space-y-(--section-gap)">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Skeleton className="h-4 w-48 max-w-full" />
        <Skeleton className="size-9 shrink-0" />
      </div>
      {[0, 1].map((group) => (
        <div key={group} className="border-b border-border/60" aria-hidden="true">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 py-(--row-padding)">
            <Skeleton className="h-5 w-40 max-w-full" />
            <Skeleton className="h-4 w-24 shrink-0" />
          </div>
          <div className="hidden md:block">
            <div className="divide-y divide-border/60">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-4 px-5 py-2.5">
                  <Skeleton className="h-4 min-w-0 flex-1" />
                  <Skeleton className="h-4 w-16 shrink-0" />
                  <Skeleton className="h-4 w-16 shrink-0" />
                  <Skeleton className="h-4 w-20 shrink-0" />
                </div>
              ))}
            </div>
          </div>
          <div className="divide-y divide-border/60 md:hidden">
            {[0, 1, 2].map((row) => (
              <div key={row} className="space-y-1.5 py-(--row-padding)">
                <div className="flex items-start justify-between gap-2">
                  <Skeleton className="h-4 w-32 max-w-full" />
                  <Skeleton className="h-3 w-16 shrink-0" />
                </div>
                <Skeleton className="h-3 w-2/3" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </AdminLoadingStatus>
  );
}

export function FormDetailSkeleton() {
  return (
    <AdminLoadingStatus className="space-y-4">
      <div className="flex flex-wrap gap-2" aria-hidden="true">
        <Skeleton className="h-9 w-28 max-w-full" />
        <Skeleton className="h-9 w-28 max-w-full" />
        <Skeleton className="h-9 w-28 max-w-full" />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Skeleton className="h-5 w-36 max-w-full" />
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-9 w-32 max-w-full" />
          <Skeleton className="h-9 w-24 max-w-full" />
          <Skeleton className="size-9 shrink-0" />
        </div>
      </div>
      <div className="divide-y divide-border border-y border-border">
        {[0, 1, 2].map((row) => (
          <div key={row} className="space-y-2 px-4 py-3">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}

export function MeetDetailSkeleton() {
  return (
    <AdminLoadingStatus className="space-y-(--section-gap)">
      <div className="flex flex-col divide-y divide-border/40 border-y border-border/40 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-6 sm:gap-y-1.5 sm:divide-y-0 sm:py-2">
        {[0, 1, 2, 3, 4].map((item) => (
          <div
            key={item}
            className="flex items-baseline justify-between gap-3 py-1.5 sm:inline-flex sm:justify-start sm:gap-2 sm:py-0"
          >
            <Skeleton className="h-3.5 w-20 max-w-full" />
            <Skeleton className="h-4 w-12 shrink-0" />
          </div>
        ))}
      </div>
      {[0, 1, 2].map((section) => (
        <div key={section} className="space-y-4">
          <Skeleton className="h-5 w-40" />
          <div className="space-y-3 border-b border-border pb-4">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        </div>
      ))}
    </AdminLoadingStatus>
  );
}

export function MeetPageSkeleton() {
  return (
    <AdminLoadingStatus className="space-y-(--section-gap)">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-4 border-b border-border pb-4">
          <Skeleton className="h-5 w-40" />
          {[0, 1, 2].map((field) => (
            <div key={field} className="space-y-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-9 w-full" />
            </div>
          ))}
          <Skeleton className="h-9 w-full" />
        </div>
        <div className="space-y-4 border-b border-border pb-4">
          <div className="flex justify-between gap-3">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-5 w-20" />
          </div>
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
      <div className="flex justify-between gap-3">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-9 w-24" />
      </div>
      <div className="divide-y divide-border border-y border-border">
        <LeaderboardRowsSkeleton announce={false} />
      </div>
    </AdminLoadingStatus>
  );
}

export function ShortLinksSkeleton() {
  return (
    <AdminLoadingStatus className="space-y-4">
      <div className="flex flex-wrap items-end gap-2" aria-hidden="true">
        {[0, 1, 2].map((field) => (
          <div key={field} className="min-w-[140px] flex-1 space-y-1.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
        <Skeleton className="h-9 w-24 shrink-0" />
      </div>
      <div className="divide-y divide-border border-y border-border" aria-hidden="true">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex items-start justify-between gap-3 p-3 sm:p-3.5">
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-3 w-24" />
            </div>
            <div className="flex shrink-0 gap-1">
              <Skeleton className="size-8" />
              <Skeleton className="size-8" />
            </div>
          </div>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}

export function MediaItemsSkeleton({
  view = "grid",
}: {
  view?: "grid" | "list";
}) {
  return (
    <AdminLoadingStatus>
      {view === "grid" ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,160px),1fr))] gap-px overflow-hidden rounded-xl border border-border bg-border">
          {[0, 1, 2, 3, 4, 5].map((item) => (
            <div
              key={item}
              className="min-w-0 space-y-2 bg-card p-2"
            >
              <Skeleton className="aspect-photo-card w-full rounded-lg" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="divide-y divide-border/55 border-y border-border/55 md:hidden" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="flex items-start gap-2.5 py-(--row-padding)">
                <Skeleton className="size-10 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
                <Skeleton className="size-8 shrink-0" />
              </div>
            ))}
          </div>
          <div className="hidden divide-y divide-border/55 border-y border-border/55 md:block" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="flex items-center gap-3 px-4 py-3">
                <Skeleton className="size-4 shrink-0" />
                <Skeleton className="size-10 shrink-0 rounded-lg" />
                <Skeleton className="h-4 min-w-0 flex-1" />
                <Skeleton className="h-4 w-20 shrink-0" />
                <Skeleton className="size-8 shrink-0" />
              </div>
            ))}
          </div>
        </>
      )}
    </AdminLoadingStatus>
  );
}

export function PublicLinksSkeleton() {
  return (
    <AdminLoadingStatus
      className="divide-y divide-border border-y border-border"
    >
      {[0, 1, 2, 3].map((row) => (
        <div key={row} className="space-y-3 p-3">
          <div className="flex items-start gap-3">
            <Skeleton className="size-10 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-3 w-2/3" />
            </div>
            <Skeleton className="h-5 w-16 shrink-0" />
          </div>
          <div className="flex justify-end gap-2">
            <Skeleton className="size-8" />
            <Skeleton className="size-8" />
            <Skeleton className="size-8" />
          </div>
        </div>
      ))}
    </AdminLoadingStatus>
  );
}

export function DocumentTextSkeleton({ showToolbar = true }: { showToolbar?: boolean }) {
  return (
    <AdminLoadingStatus className="space-y-4">
      {showToolbar && (
        <div className="flex justify-between gap-3">
          <Skeleton className="h-4 w-36 max-w-full" />
          <Skeleton className="h-8 w-28 shrink-0" />
        </div>
      )}
      <div className="space-y-3 rounded-lg border border-border p-4">
        {[0, 1, 2, 3].map((paragraph) => (
          <div key={paragraph} className="space-y-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-3/4" />
          </div>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}
