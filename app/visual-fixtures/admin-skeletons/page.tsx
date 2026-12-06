import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { DocsIndexView } from "@/components/docs/docs-index-view";
import { DocsShell } from "@/components/docs/docs-shell";
import { AdminLoadingStatus } from "@/components/admin/loading-status";
import { Skeleton } from "@/components/ui/skeleton";
import { FormsBuilderSkeleton } from "@/app/(admin)/admin/forms/loading-skeleton";
import DocLoading from "@/app/(admin)/admin/docs/[slug]/loading";
import {
  AiAnalyticsSkeleton,
  DocumentTextSkeleton,
  FormDetailSkeleton,
  FlagsSkeleton,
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
  ShortLinksSkeleton,
  VoucherListSkeleton,
  ZyraOpsSkeleton,
  ZyraUsageSkeleton,
} from "@/components/admin/content-loading-skeletons";

function DocsIndexLoading() {
  return (
    <AdminLoadingStatus className="max-w-3xl space-y-(--section-gap)">
      <Skeleton className="h-9 w-full" />
      {[0, 1, 2].map((section) => (
        <div key={section} className="space-y-2.5">
          <Skeleton className="h-5 w-44" />
          <div className="divide-y divide-border border-t border-border/55">
            {[0, 1, 2].map((row) => (
              <div key={row} className="space-y-2 py-(--row-padding)">
                <Skeleton className="h-4 w-56 max-w-full" />
                <Skeleton className="h-3.5 w-3/4" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </AdminLoadingStatus>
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
    "route-forms": <FormsBuilderSkeleton />,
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
    "route-flags": <FlagsSkeleton />,
    "route-keys": <KeysSkeleton />,
    "route-short-links": <ShortLinksSkeleton />,
    docs: (
      <DocsShell surface="admin" basePath="/visual-fixtures/docs-showcase/admin">
        <DocsIndexView surface="admin" basePath="/visual-fixtures/docs-showcase/admin" />
      </DocsShell>
    ),
    "docs-loading": (
      <DocsShell surface="admin" basePath="/visual-fixtures/docs-showcase/admin">
        <DocsIndexLoading />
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
