import { Skeleton } from "@/components/ui/skeleton";

export function StudentGroupsSkeleton() {
  return (
    <div className="space-y-(--section-gap)" aria-hidden="true">
      <section className="border-t border-border/25 py-(--row-padding)">
        <div className="flex flex-wrap items-start justify-between gap-(--compact-gap) border-b border-border/25 pb-(--related-gap)">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <Skeleton className="h-8 w-44 max-w-full" />
              <Skeleton className="size-7 shrink-0 rounded-md" />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <Skeleton className="h-5 w-20 rounded-md" />
              <Skeleton className="h-4 w-28" />
            </div>
          </div>
          <Skeleton className="h-7 w-32 shrink-0 rounded-md" />
        </div>

        <div className="py-4">
          <div className="flex items-end justify-between gap-(--related-gap)">
            <div className="space-y-1">
              <Skeleton className="h-3.5 w-24" />
              <Skeleton className="h-8 w-16" />
            </div>
            <div className="space-y-1">
              <Skeleton className="ml-auto h-3.5 w-20" />
              <Skeleton className="ml-auto h-8 w-12" />
            </div>
          </div>
          <Skeleton className="mt-3 h-1.5 w-full rounded-full" />
          <div className="mt-2 flex flex-wrap justify-between gap-2">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-3 w-24" />
          </div>
        </div>

        <div className="py-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="mt-1 h-3 w-64 max-w-full" />
        </div>

        <div className="grid border-t border-border/30 sm:grid-cols-2">
          <div className="space-y-1 py-4 sm:pr-5">
            <Skeleton className="h-4 w-36" />
            <Skeleton className="h-3 w-52 max-w-full" />
          </div>
          <div className="border-t border-border/30 py-(--panel-padding) sm:border-l sm:border-t-0 sm:pl-5">
            <Skeleton className="h-3.5 w-20" />
            <div className="mt-2 flex flex-wrap gap-2">
              {[1, 2, 3].map((member) => (
                <Skeleton key={member} className="size-8 rounded-full" />
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="border-t border-border/25 py-(--row-padding)" aria-hidden="true">
        <div className="flex flex-wrap items-start justify-between gap-(--compact-gap) border-b border-border/25 pb-(--related-gap)">
          <div className="min-w-0">
            <Skeleton className="h-8 w-40 max-w-full" />
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <Skeleton className="h-5 w-20 rounded-md" />
              <Skeleton className="h-4 w-28" />
            </div>
          </div>
          <Skeleton className="h-7 w-32 shrink-0 rounded-md" />
        </div>
      </section>
    </div>
  );
}
