import { Suspense } from "react";
import { Megaphone } from "lucide-react";
import { pageTitle } from "@/lib/site";
import { getPkaAnnouncementsAction } from "../actions";
import { AnnouncementsTab } from "../_components/announcements-tab";
import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPageHeader } from "@/components/admin/page-header";
import { TabNav } from "@/components/ui/tabs";
import { getTranslations } from "@/lib/i18n/server";
import { TranslatedText } from "@/components/i18n/translated-text";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("adminOps");
  return { title: pageTitle(t("pka.announcements")), description: t("pka.description") };
}

async function AnnouncementsContent() {
  const announcements = await getPkaAnnouncementsAction();
  return <AnnouncementsTab history={announcements} />;
}

export function AnnouncementsFallback() {
  return (
    <AdminLoadingStatus className="space-y-(--section-gap)">
      <section className="min-w-0 space-y-(--compact-gap)">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
          <Skeleton className="h-5 w-36 max-w-full" />
        </div>
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="ml-auto h-9 w-32 max-w-full" />
      </section>
      <div className="space-y-(--compact-gap)">
        <Skeleton className="h-5 w-36" />
        <div className="divide-y divide-border/60 border-y border-border/60">
          {[0, 1, 2].map((index) => (
            <div key={index} className="space-y-2 py-(--row-padding)">
              <Skeleton className="h-4 w-48 max-w-full" />
              <Skeleton className="h-3 w-32 max-w-full" />
            </div>
          ))}
        </div>
      </div>
    </AdminLoadingStatus>
  );
}

export default async function TutorialPkaAnnouncementsPage() {
  const t = await getTranslations("adminOps");

  return (
    <div className="min-w-0 space-y-(--related-gap)">
      <AdminPageHeader
        icon={Megaphone}
        title={<TranslatedText namespace="adminOps" messageKey="pka.announcements" />}
      />
      <TabNav
        tabs={[
          { href: "/admin/tutorial-pka/registrations", label: t("pka.tabRegistrations") },
          { href: "/admin/tutorial-pka/announcements", label: t("pka.tabAnnouncements") },
          { href: "/admin/tutorial-pka/schedules", label: t("pka.tabSchedules") },
        ]}
      />

      <Suspense fallback={<AnnouncementsFallback />}>
        <AnnouncementsContent />
      </Suspense>
    </div>
  );
}
