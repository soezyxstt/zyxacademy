import { Suspense } from "react";
import { redirect } from "next/navigation";

import { CloudUpload, Images } from "lucide-react";

import { pageTitle } from "@/lib/site";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { AdminPageHeader } from "@/components/admin/page-header";
import { MediaItemsSkeleton } from "@/components/admin/content-loading-skeletons";
import { MediaManager } from "@/components/admin/media-manager";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getTranslations } from "@/lib/i18n/server";
import { TranslatedText } from "@/components/i18n/translated-text";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  const t = await getTranslations("adminOps");
  return { title: pageTitle(t("media.title")), description: t("media.description") };
}

async function MediaContent() {
  try {
    await assertAdmin();
  } catch {
    redirect("/");
  }
  return <MediaManager />;
}

export function MediaFallback() {
  return (
    <div className="space-y-(--section-gap)">
      <Tabs defaultValue="media">
        <TabsList>
          <TabsTrigger value="media">
            <Images className="size-4" aria-hidden />
            <TranslatedText namespace="adminMedia" messageKey="media.tab" />
          </TabsTrigger>
          <TabsTrigger value="storage">
            <CloudUpload className="size-4" aria-hidden />
            <TranslatedText namespace="adminMedia" messageKey="storage.title" />
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <MediaItemsSkeleton />
    </div>
  );
}

export default function AdminMediaPage() {
  return (
    <div className="space-y-5">
      <AdminPageHeader icon={Images} title={<TranslatedText namespace="adminOps" messageKey="media.title" />} />
      <Suspense fallback={<MediaFallback />}>
        <MediaContent />
      </Suspense>
    </div>
  );
}
