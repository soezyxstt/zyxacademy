import { TranslatedText } from "@/components/i18n/translated-text";
import { SectionContainer } from "@/components/layout/section-container";
import { PageOrnaments } from "@/components/ui/page-ornaments";
import { Skeleton } from "@/components/ui/skeleton";

export default function DownloadLoading() {
  return (
    <div role="status">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <div aria-hidden="true">
        <header className="relative overflow-hidden border-b border-border bg-background py-16 text-center md:py-24">
          <div className="marketing-container relative z-10 space-y-4">
            <Skeleton className="mx-auto h-11 w-2/3 max-w-4xl md:h-14" />
            <Skeleton className="mx-auto h-4 w-full max-w-2xl" />
            <Skeleton className="mx-auto h-4 w-1/2 max-w-2xl" />
          </div>
        </header>
        <SectionContainer density="compact" className="overflow-hidden" backgroundContent={<PageOrnaments variant="plans" />}>
          <div className="relative mx-auto max-w-4xl">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <Skeleton className="h-8 w-40 max-w-full" />
              <Skeleton className="h-4 w-32 shrink-0" />
            </div>
            <ul className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2 md:grid-cols-3 md:gap-3">
              {[0, 1, 2, 3, 4, 5].map((item) => (
                <li key={item} className="flex min-h-16 w-full items-center gap-2.5 rounded-lg border border-border px-3 py-2 sm:px-4">
                  <Skeleton className="size-7 shrink-0" />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-16 max-w-full" />
                    <Skeleton className="h-3 w-20 max-w-full" />
                  </div>
                  {item < 4 && <Skeleton className="ml-auto size-4 shrink-0" />}
                </li>
              ))}
            </ul>
          </div>
        </SectionContainer>
      </div>
    </div>
  );
}
