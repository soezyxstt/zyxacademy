import { PawPrint } from "lucide-react";
import { TranslatedText } from "@/components/i18n/translated-text";
import { ApplicationPage } from "@/components/application-page";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { tabListClassName, tabTriggerClassName, tabTriggerActiveClassName } from "@/components/ui/tab-styles";
import { cn } from "@/lib/utils";

export default function StudentPetLoading() {
  return (
    <ApplicationPage role="status">
      <TranslatedText namespace="ui" messageKey="status.loading" className="sr-only" />
      <PageHeader icon={PawPrint} title={<TranslatedText namespace="student" messageKey="petStudio.open" />} />
      <div className="flex min-w-0 flex-wrap gap-(--section-gap)" aria-hidden="true">
        <section className="flex min-w-0 flex-[1_1_15rem] flex-col items-center gap-2">
          <Skeleton className="size-[240px] max-w-full shrink-0 rounded-xl" />
          <Skeleton className="h-5 w-24" />
          <Skeleton className="h-8 w-28 shrink-0" />
        </section>
        <section className="min-w-0 flex-[2_1_28rem]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-x-2">
            <Skeleton className="h-6 w-28 max-w-full" />
            <Skeleton className="h-4 w-32 shrink-0" />
          </div>
          <div className={tabListClassName}>
            {["w-16", "w-16", "w-16"].map((width, index) => (
              <div
                key={index}
                className={cn(tabTriggerClassName, index === 0 && tabTriggerActiveClassName, "pointer-events-none")}
              >
                <Skeleton className={cn("h-3.5", width, index > 0 && "opacity-60")} />
              </div>
            ))}
          </div>
          <ul className="mt-4 divide-y divide-border/25">
            {[1, 2, 3].map((item) => (
              <li key={item} className="flex items-center gap-3 py-3">
                <Skeleton className="size-14 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <Skeleton className="h-4 w-40 max-w-full" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <Skeleton className="h-8 w-16 shrink-0" />
                <Skeleton className="h-8 w-20 shrink-0" />
              </li>
            ))}
          </ul>
        </section>
      </div>
    </ApplicationPage>
  );
}
