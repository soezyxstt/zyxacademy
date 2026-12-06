import { TranslatedText } from "@/components/i18n/translated-text";
import { PageOrnaments } from "@/components/ui/page-ornaments";
import { Skeleton } from "@/components/ui/skeleton";

export default function TautanLoading() {
  return (
    <main role="status" className="relative flex min-h-dvh flex-col overflow-hidden bg-background">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageOrnaments variant="testimonial" />
      <div className="relative z-10 mx-auto flex w-full max-w-xl flex-1 flex-col px-(--page-gutter) py-(--reading-section-gap)" aria-hidden="true">
        <header className="flex flex-col items-center text-center">
          <Skeleton className="size-8 shrink-0" />
          <Skeleton className="mt-(--compact-gap) h-8 w-40 max-w-full" />
          <Skeleton className="mt-1.5 h-4 w-64 max-w-full" />
          <Skeleton className="mt-1.5 h-4 w-48 max-w-full" />
        </header>
        <div className="mt-(--reading-section-gap) divide-y divide-border/60 border-y border-border/60">
          {[1, 2, 3, 4, 5].map((row) => (
            <div key={row} className="flex min-h-11 items-start gap-(--compact-gap) py-(--row-padding)">
              <Skeleton className="mt-0.5 size-9 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1 space-y-1.5">
                <Skeleton className="h-4 w-40 max-w-full" />
                <Skeleton className="h-3 w-56 max-w-full" />
              </div>
              <Skeleton className="mt-1 size-4 shrink-0" />
            </div>
          ))}
        </div>
        <footer className="mt-(--section-gap) flex justify-center py-(--compact-gap)">
          <Skeleton className="h-3 w-24" />
        </footer>
      </div>
    </main>
  );
}
