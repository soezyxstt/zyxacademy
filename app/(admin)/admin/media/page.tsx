import { Suspense } from "react";
import { redirect } from "next/navigation";

import { Images } from "lucide-react";

import { pageTitle } from "@/lib/site";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { AdminPageHeader } from "@/components/admin/page-header";
import { MediaItemsSkeleton } from "@/components/admin/content-loading-skeletons";
import { MediaManager } from "@/components/admin/media-manager";
import { Skeleton } from "@/components/ui/skeleton";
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
      <div aria-hidden="true" className="-mx-(--page-gutter) flex h-10 w-[calc(100%+2*var(--page-gutter))] items-center gap-0.5 border-b border-border/80 px-0 md:px-(--page-gutter)">
        <Skeleton className="h-4 w-24 shrink-0" />
        <Skeleton className="h-4 w-28 shrink-0" />
      </div>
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
