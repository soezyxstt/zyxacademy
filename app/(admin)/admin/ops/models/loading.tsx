import { Cpu } from "lucide-react";
import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { AdminPageHeader } from "@/components/admin/page-header";
import { TranslatedText } from "@/components/i18n/translated-text";
import { Skeleton } from "@/components/ui/skeleton";
import { tabListClassName, tabTriggerClassName, tabTriggerActiveClassName } from "@/components/ui/tab-styles";
import { cn } from "@/lib/utils";

export default function AiModelsLoading() {
  return (
    <AdminLoadingStatus className="w-full min-w-0 space-y-6">
      <AdminPageHeader icon={Cpu} title={<TranslatedText namespace="adminOps" messageKey="models.title" />} />
      <div className="space-y-4" aria-hidden="true">
        <div className={tabListClassName}>
          {["w-16", "w-12", "w-16", "w-16"].map((width, index) => (
            <div
              key={index}
              className={cn(tabTriggerClassName, index === 0 && tabTriggerActiveClassName, "pointer-events-none")}
            >
              <Skeleton className={cn("h-3.5", width, index > 0 && "opacity-60")} />
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Skeleton className="h-9 min-w-[140px] flex-1" />
          <Skeleton className="h-9 w-32 shrink-0 sm:w-[210px]" />
          <Skeleton className="h-9 w-[104px] shrink-0 sm:w-[140px]" />
          <Skeleton className="size-9 shrink-0" />
        </div>
        <section className="space-y-2.5">
          <Skeleton className="h-6 w-32" />
          <div className="divide-y divide-border/60 border-y border-border">
            {[0, 1, 2].map((row) => (
              <div key={row} className="grid grid-cols-1 gap-3 py-3 xl:grid-cols-[minmax(160px,0.65fr)_minmax(0,3fr)] xl:items-start">
                <div className="min-w-0 space-y-1.5">
                  <Skeleton className="h-6 w-40 max-w-full" />
                  <Skeleton className="h-3 w-24" />
                </div>
                <div className="min-w-0 space-y-2 xl:flex xl:items-end xl:gap-2 xl:space-y-0">
                  <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
                    {[0, 1, 2].map((slot) => (
                      <div key={slot} className="min-w-0 space-y-1">
                        <Skeleton className="h-3 w-16 max-w-full" />
                        <Skeleton className="h-9 w-full" />
                      </div>
                    ))}
                  </div>
                  <Skeleton className="h-9 w-20 shrink-0" />
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AdminLoadingStatus>
  );
}
