import { Bell, History } from "lucide-react";
import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";
import { getTranslations } from "@/lib/i18n/server";

export default async function NotificationsLoading() {
  const t = await getTranslations("adminOps");
  return (
    <AdminLoadingStatus className="space-y-4">
      <div className="flex gap-2 md:hidden" aria-hidden="true">
        <Skeleton className="h-9 w-28 max-w-full" />
        <Skeleton className="h-9 w-28 max-w-full" />
      </div>
      <section className="max-w-3xl space-y-3" aria-hidden="true">
        <div className="mb-3 hidden items-center gap-2 md:flex">
          <Bell className="size-4 text-muted-foreground" aria-hidden />
          <h2 className="font-heading text-body-base font-semibold text-foreground">{t("notificationPage.compose")}</h2>
        </div>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="space-y-1.5">
            <Skeleton className="h-4 w-24" />
            <Skeleton className={i === 3 ? "h-24 w-full" : "h-9 w-full"} />
          </div>
        ))}
        <Skeleton className="h-9 w-28 max-w-full" />
      </section>
      <section aria-hidden="true">
        <div className="mb-3 hidden items-center gap-2 md:flex">
          <History className="size-4 text-muted-foreground" aria-hidden />
          <h2 className="font-heading text-body-base font-semibold text-foreground">{t("notificationPage.history")}</h2>
        </div>
        <div className="divide-y divide-border/60 border-y border-border/60">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-5 w-16 shrink-0" />
              <Skeleton className="h-3 w-24" />
            </div>
          ))}
        </div>
      </section>
    </AdminLoadingStatus>
  );
}
