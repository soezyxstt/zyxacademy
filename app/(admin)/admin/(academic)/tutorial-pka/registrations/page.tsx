import { Suspense } from "react";
import { UserCheck } from "lucide-react";
import { pageTitle } from "@/lib/site";
import { getPkaRegistrationsAction } from "../actions";
import { RegistrationsTab } from "../_components/registrations-tab";
import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminPageHeader } from "@/components/admin/page-header";
import { TabNav } from "@/components/ui/tabs";
import { getTranslations } from "@/lib/i18n/server";
import { TranslatedText } from "@/components/i18n/translated-text";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("adminOps");
  return { title: pageTitle(t("pka.registrations")), description: t("pka.description") };
}

async function RegistrationsContent() {
  const registrations = await getPkaRegistrationsAction();
  return <RegistrationsTab registrations={registrations} />;
}

export function RegistrationsFallback() {
  return (
    <AdminLoadingStatus className="min-w-0 space-y-(--related-gap)">
      <div className="flex gap-2">
        <Skeleton className="size-9 shrink-0" />
        <Skeleton className="h-9 w-28 max-w-full" />
      </div>
      <div className="divide-y divide-border/60 border-y border-border/60">
        {[0, 1, 2, 3, 4].map((index) => (
          <div key={index} className="flex min-w-0 items-start gap-2.5 py-(--row-padding)">
            <Skeleton className="size-10 shrink-0 rounded-md" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-3 w-48 max-w-full" />
            </div>
            <Skeleton className="size-10 shrink-0" />
          </div>
        ))}
      </div>
    </AdminLoadingStatus>
  );
}

export default async function TutorialPkaRegistrationsPage() {
  const t = await getTranslations("adminOps");

  return (
    <div className="min-w-0 space-y-(--related-gap)">
      <AdminPageHeader
        icon={UserCheck}
        title={<TranslatedText namespace="adminOps" messageKey="pka.registrations" />}
      />
      <TabNav
        tabs={[
          { href: "/admin/tutorial-pka/registrations", label: t("pka.tabRegistrations") },
          { href: "/admin/tutorial-pka/announcements", label: t("pka.tabAnnouncements") },
          { href: "/admin/tutorial-pka/schedules", label: t("pka.tabSchedules") },
        ]}
      />

      <Suspense fallback={<RegistrationsFallback />}>
        <RegistrationsContent />
      </Suspense>
    </div>
  );
}
