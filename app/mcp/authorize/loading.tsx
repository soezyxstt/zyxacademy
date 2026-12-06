import { TranslatedText } from "@/components/i18n/translated-text";
import { Skeleton } from "@/components/ui/skeleton";

export default function McpAuthorizeLoading() {
  return (
    <div role="status" className="w-full space-y-(--related-gap)">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <div className="w-full space-y-(--related-gap)" aria-hidden="true">
        <Skeleton className="h-8 w-3/4 max-w-full" />
        <div className="flex flex-wrap items-center justify-between gap-(--compact-gap) border-y border-border/60 py-(--row-padding)">
          <div className="min-w-0 flex-1 basis-44 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-4 w-32 max-w-full" />
              <Skeleton className="h-5 w-16 shrink-0" />
            </div>
            <Skeleton className="h-3 w-48 max-w-full" />
          </div>
          <Skeleton className="h-4 w-24 shrink-0" />
        </div>
        <div className="space-y-(--compact-gap)">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-3 w-16 shrink-0" />
          </div>
          <div className="divide-y divide-border/60 border-y border-border/60">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-3 py-2">
                <Skeleton className="size-4 shrink-0" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-40 max-w-full" />
                  <Skeleton className="h-3 w-56 max-w-full" />
                </div>
                <Skeleton className="h-3 w-10 shrink-0" />
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <Skeleton className="h-4 w-32 max-w-full" />
            <Skeleton className="h-3 w-72 max-w-full" />
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Skeleton className="h-9 w-24 shrink-0" />
            <Skeleton className="h-9 w-32 max-w-full shrink-0" />
          </div>
        </div>
      </div>
    </div>
  );
}
