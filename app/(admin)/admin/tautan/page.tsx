import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LinkIcon } from "lucide-react";

import { pageTitle } from "@/lib/site";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { AdminPageHeader } from "@/components/admin/page-header";
import { PublicLinksSkeleton } from "@/components/admin/content-loading-skeletons";
import { Skeleton } from "@/components/ui/skeleton";
import { LinksManager } from "@/components/admin/links-manager";
import { getTranslations } from "@/lib/i18n/server";
import { TranslatedText } from "@/components/i18n/translated-text";

export async function generateMetadata() {
  const t = await getTranslations("adminOps");
  return { title: pageTitle(t("links.title")), description: t("links.description") };
}

export const dynamic = "force-dynamic";

async function LinksContent() {
  try {
    await assertAdmin();
  } catch {
    redirect("/");
  }
  return <LinksManager />;
}

export function LinksFallback() {
  return (
    <div className="flex min-w-0 flex-col gap-(--related-gap)">
      <div className="flex flex-wrap items-center justify-between gap-2" aria-hidden="true">
        <Skeleton className="h-9 w-40 max-w-full" />
        <Skeleton className="size-9 shrink-0" />
      </div>
      <PublicLinksSkeleton />
    </div>
  );
}

export default function AdminTautanPage() {
  return (
    <div className="space-y-5">
      <AdminPageHeader icon={LinkIcon} title={<TranslatedText namespace="adminOps" messageKey="links.title" />} />
      <Suspense fallback={<LinksFallback />}>
        <LinksContent />
      </Suspense>
    </div>
  );
}
