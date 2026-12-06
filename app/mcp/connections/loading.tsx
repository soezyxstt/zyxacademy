import { TranslatedText } from "@/components/i18n/translated-text";
import { Skeleton } from "@/components/ui/skeleton";

export default function McpConnectionsLoading() {
  return (
    <div role="status" className="space-y-5">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <div className="space-y-5" aria-hidden="true">
        <Skeleton className="h-8 w-56 max-w-full" />
        <div className="divide-y border-y">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-4 w-48 max-w-full" />
                <Skeleton className="h-3 w-40 max-w-full" />
                <Skeleton className="h-3 w-64 max-w-full" />
              </div>
              <Skeleton className="h-8 w-24 shrink-0" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
