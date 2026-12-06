import { Suspense } from "react";
import { CalendarDays } from "lucide-react";
import { pageTitle } from "@/lib/site";
import { getPkaSchedulesAction } from "../actions";
import { SchedulesTab } from "../_components/schedules-tab";
import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPageHeader } from "@/components/admin/page-header";
import { TabNav } from "@/components/ui/tabs";
import { getTranslations } from "@/lib/i18n/server";
import { TranslatedText } from "@/components/i18n/translated-text";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("adminOps");
  return { title: pageTitle(t("pka.schedules")), description: t("pka.description") };
}

async function SchedulesContent() {
  const schedules = await getPkaSchedulesAction();
  return <SchedulesTab schedules={schedules} />;
}

export function SchedulesFallback() {
  return (
    <AdminLoadingStatus className="min-w-0 space-y-(--compact-gap)">
      <div className="flex items-center justify-between gap-2">
        <Skeleton className="h-3 w-32 max-w-full" />
        <Skeleton className="size-9 shrink-0" />
      </div>
      <div className="divide-y divide-border/60 border-y border-border/60">
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className="flex min-w-0 items-start gap-2 py-(--row-padding)">
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-3 w-48 max-w-full" />
            </div>
            <Skeleton className="size-8 shrink-0" />
          </div>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}

export default async function TutorialPkaSchedulesPage() {
  const t = await getTranslations("adminOps");

  return (
    <div className="min-w-0 space-y-(--related-gap)">
      <AdminPageHeader
        icon={CalendarDays}
        title={<TranslatedText namespace="adminOps" messageKey="pka.schedules" />}
        description={<TranslatedText namespace="adminOps" messageKey="pka.scheduleDescription" />}
      />
      <TabNav
        tabs={[
          { href: "/admin/tutorial-pka/registrations", label: t("pka.tabRegistrations") },
          { href: "/admin/tutorial-pka/announcements", label: t("pka.tabAnnouncements") },
          { href: "/admin/tutorial-pka/schedules", label: t("pka.tabSchedules") },
        ]}
      />

      <Suspense fallback={<SchedulesFallback />}>
        <SchedulesContent />
      </Suspense>
    </div>
  );
}
