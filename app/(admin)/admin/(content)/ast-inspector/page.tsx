import { Suspense } from "react";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { ASTInspectorClient } from "./ast-inspector-client";
import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";
import { pageTitle } from "@/lib/site";
import { AdminPageHeader } from "@/components/admin/page-header";
import { Activity } from "lucide-react";
import { getTranslations } from "@/lib/i18n/server";
import { TranslatedText } from "@/components/i18n/translated-text";

export async function generateMetadata() {
  const t = await getTranslations("adminOps");
  return { title: pageTitle(t("astInspector.title")), description: t("astInspector.description") };
}

async function ASTInspectorContent() {
  await assertAdmin();
  return <ASTInspectorClient />;
}

export function ASTInspectorFallback() {
  return (
    <AdminLoadingStatus>
      <div className="flex min-w-0 flex-col md:h-[max(32rem,calc(100dvh-12rem))] md:border-y md:border-border/60">
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <div className="flex min-w-0 flex-col border-b border-border/60 p-4 md:w-1/2 md:border-b-0 md:border-r">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 py-2">
              <Skeleton className="h-4 w-44 max-w-full" />
              <div className="flex flex-wrap items-center gap-2">
                <Skeleton className="h-4 w-10 shrink-0" />
                <Skeleton className="h-9 w-16 shrink-0" />
                <Skeleton className="h-9 w-16 shrink-0" />
                <Skeleton className="h-9 w-16 shrink-0" />
                <Skeleton className="h-9 w-20 shrink-0" />
                <Skeleton className="h-9 w-20 shrink-0" />
              </div>
              <Skeleton className="h-9 w-24 shrink-0" />
            </div>
            <div className="mt-4 space-y-2">
              {Array.from({ length: 9 }, (_, i) => (
                <Skeleton key={i} className={i < 7 ? "h-4 w-4/5" : "h-4 w-4/5 md:hidden"} />
              ))}
            </div>
          </div>
          <div className="min-w-0 flex-1 space-y-4 p-4">
            <Skeleton className="h-10 w-64 max-w-full" />
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        </div>
      </div>
    </AdminLoadingStatus>
  );
}

export default function ASTInspectorPage() {
  return (
    <div className="space-y-4">
      <AdminPageHeader
        icon={Activity}
        title={<TranslatedText namespace="adminOps" messageKey="astInspector.title" />}
      />
      <Suspense fallback={<ASTInspectorFallback />}>
        <ASTInspectorContent />
      </Suspense>
    </div>
  );
}
