import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { DocsIndexView } from "@/components/docs/docs-index-view";
import { DocsShell } from "@/components/docs/docs-shell";
import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";
import DocLoading from "@/app/(admin)/admin/docs/[slug]/loading";
import {
  AiAnalyticsSkeleton,
  DocumentTextSkeleton,
  FormDetailSkeleton,
  FormListSkeleton,
  KeysSkeleton,
  LeaderboardRowsSkeleton,
  MediaItemsSkeleton,
  MeetDetailSkeleton,
  MeetPageSkeleton,
  OpsMetricsSkeleton,
  ParticipantPickerSkeleton,
  ProductCatalogSkeleton,
  PublicLinksSkeleton,
  QuestionPickerSkeleton,
  QuizPreviewSkeleton,
  ReviewDetailSkeleton,
  VoucherListSkeleton,
  ZyraOpsSkeleton,
  ZyraUsageSkeleton,
} from "@/components/admin/content-loading-skeletons";

// Mirrors the inline row skeleton in the short-links page. The create form stays mounted while rows load.
function ShortLinksLoading() {
  return (
    <div className="border-y border-border">
      <AdminLoadingStatus className="divide-y divide-border">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex items-center justify-between gap-3 p-3 sm:p-3.5" aria-hidden="true">
            <div className="min-w-0 flex-1 space-y-1.5">
              <Skeleton className="h-4 w-40 max-w-full" />
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-3 w-24" />
            </div>
            <div className="flex gap-1">
              <Skeleton className="size-8" />
              <Skeleton className="size-8" />
            </div>
          </div>
        ))}
      </AdminLoadingStatus>
    </div>
  );
}

export default async function AdminSkeletonFixture({
  searchParams,
}: {
  searchParams: Promise<{ state?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { state } = await searchParams;
  const states: Record<string, ReactNode> = {
    "route-form-detail": <FormDetailSkeleton />,
    "route-meet": <MeetPageSkeleton />,
    "route-meet-detail": <MeetDetailSkeleton />,
    "route-ops": (
      <div className="space-y-5">
        <OpsMetricsSkeleton />
        <ZyraOpsSkeleton />
      </div>
    ),
    "route-analytics": <AiAnalyticsSkeleton />,
    "route-keys": <KeysSkeleton />,
    "route-short-links": <ShortLinksLoading />,
    docs: (
      <DocsShell surface="admin" basePath="/visual-fixtures/docs-showcase/admin">
        <DocsIndexView surface="admin" basePath="/visual-fixtures/docs-showcase/admin" />
      </DocsShell>
    ),
    "article-loading": (
      <DocsShell surface="admin" basePath="/visual-fixtures/docs-showcase/admin">
        <DocLoading />
      </DocsShell>
    ),
    catalog: <ProductCatalogSkeleton />,
    voucher: <VoucherListSkeleton />,
    quiz: <QuizPreviewSkeleton label="Memuat" />,
    review: <ReviewDetailSkeleton label="Memuat" />,
    ops: <ZyraOpsSkeleton />,
    participants: (
      <div className="rounded-xl border border-border">
        <ParticipantPickerSkeleton label="Memuat" />
      </div>
    ),
    leaderboard: (
      <div className="rounded-xl border border-border">
        <LeaderboardRowsSkeleton label="Memuat" />
      </div>
    ),
    usage: <ZyraUsageSkeleton />,
    forms: <FormListSkeleton />,
    questions: <QuestionPickerSkeleton label="Memuat" />,
    "media-grid": <MediaItemsSkeleton />,
    "media-list": <MediaItemsSkeleton view="list" />,
    links: <PublicLinksSkeleton />,
    document: <DocumentTextSkeleton />,
  };
  const content = states[state ?? ""];
  if (!content) notFound();
  return (
    <main className="min-h-screen bg-background px-4 py-8 sm:px-6 lg:pl-72 lg:pr-8">
      {content}
    </main>
  );
}
