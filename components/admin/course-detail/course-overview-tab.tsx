"use client";

import Link from "next/link";
import { BookOpenCheck, FolderOpen, NotebookPen, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormattedDate } from "@/components/ui/formatted-date";
import { useTranslations } from "@/lib/i18n/client";
import type { CourseReviewKind } from "@/lib/admin/course-review-shared";

export type CourseOverviewReviewItem = {
  kind: CourseReviewKind;
  id: string;
  title: string;
  chapterLabel: string | null;
  updatedAt: string;
};

export type CourseOverviewChapterRow = {
  id: string;
  label: string;
  materials: number;
};

type Props = {
  slug: string;
  stats: {
    chapters: number;
    materials: number;
    questions: number;
    quizzes: number;
    passRate: number;
  };
  needsReviewTotal: number;
  needsReviewItems: CourseOverviewReviewItem[];
  chapterRows: CourseOverviewChapterRow[];
  recentItems?: CourseOverviewReviewItem[];
};

export function CourseOverviewTab({ slug, stats, needsReviewTotal, needsReviewItems, chapterRows, recentItems = [] }: Props) {
  const t = useTranslations("adminAcademic");
  const base = `/admin/courses/${encodeURIComponent(slug)}`;

  const statItems = [
    { label: t("courseOverview.statsChapters"), value: stats.chapters },
    { label: t("courseOverview.statsDocuments"), value: stats.materials },
    { label: t("courseOverview.statsQuestions"), value: stats.questions },
    { label: t("courseOverview.statsQuizzes"), value: stats.quizzes },
    { label: t("courseOverview.statsNeedsReview"), value: needsReviewTotal },
    { label: t("courseOverview.statsPassRate"), value: `${stats.passRate}%` },
  ];

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-3 gap-x-4 gap-y-3 border-y border-border/60 py-3 lg:flex lg:flex-wrap lg:gap-x-8">
        {statItems.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="wrap-break-word text-body-xs leading-tight text-muted-foreground">{item.label}</dt>
            <dd className="mt-0.5 font-heading text-h5 leading-none tabular-nums text-foreground">{item.value}</dd>
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-2 gap-2 lg:flex lg:flex-wrap lg:items-center">
        <Button asChild size="sm" variant="outline" className="w-full justify-start lg:w-auto lg:justify-center">
          <Link prefetch={false} href={`${base}/bab`}>
            <FolderOpen className="size-4 shrink-0" />
            {t("courseOverview.actionManageChapters")}
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline" className="w-full justify-start lg:w-auto lg:justify-center">
          <Link prefetch={false} href={`${base}/documents`}>
            <Upload className="size-4 shrink-0" />
            {t("courseOverview.actionUploadDocument")}
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline" className="w-full justify-start lg:w-auto lg:justify-center">
          <Link prefetch={false} href={`${base}/review`}>
            <BookOpenCheck className="size-4 shrink-0" />
            {t("courseOverview.actionReviewMaterials")}
          </Link>
        </Button>
        <Button asChild size="sm" variant="outline" className="w-full justify-start lg:w-auto lg:justify-center">
          <Link prefetch={false} href={`${base}/quizzes/new`}>
            <NotebookPen className="size-4 shrink-0" />
            {t("courseOverview.actionCreateQuiz")}
          </Link>
        </Button>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section className="min-w-0 space-y-2">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-body-sm font-semibold text-foreground">
              {t("courseOverview.needsReviewTitle")}
              {needsReviewTotal > 0 ? (
                <span className="ml-2 tabular-nums text-muted-foreground">{needsReviewTotal}</span>
              ) : null}
            </h2>
            {needsReviewTotal > 0 ? (
              <Link prefetch={false} href={`${base}/review`} className="shrink-0 text-body-xs font-semibold text-primary hover:underline">
                {t("courseOverview.viewAll")}
              </Link>
            ) : null}
          </div>
          {needsReviewItems.length ? (
            <div className="divide-y divide-border/60 border-y border-border/60">
              {needsReviewItems.map((item) => (
                <Link prefetch={false}
                  key={`${item.kind}:${item.id}`}
                  href={`${base}/review?kind=${item.kind}&item=${encodeURIComponent(item.id)}`}
                  className="block px-1 py-2.5 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex min-w-0 items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block wrap-break-word text-body-sm font-semibold text-foreground">{item.title}</span>
                      <span className="mt-0.5 block text-body-xs text-muted-foreground">
                        {t(`courseReview.kinds.${item.kind}`)}
                        {item.chapterLabel ? ` · ${item.chapterLabel}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-body-xs tabular-nums text-muted-foreground">
                      <FormattedDate date={item.updatedAt} options={{ dateStyle: "medium" }} />
                    </span>
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="border-y border-border/60 py-3 text-body-sm text-muted-foreground">
              {t("courseOverview.emptyNeedsReview")}
            </p>
          )}
        </section>

        <section className="min-w-0 space-y-2">
          <h2 className="text-body-sm font-semibold text-foreground">{t("courseOverview.chapterCompleteness")}</h2>
          {chapterRows.length ? (
            <div className="divide-y divide-border/60 border-y border-border/60">
              {chapterRows.map((row) => (
                <Link prefetch={false}
                  key={row.id}
                  href={`${base}/bab`}
                  className="flex min-w-0 items-center justify-between gap-3 px-1 py-2.5 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0 wrap-break-word text-body-sm text-foreground">{row.label}</span>
                  <span className="shrink-0 text-body-xs tabular-nums text-muted-foreground">
                    {t("courseOverview.materialsCount", { count: row.materials })}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="border-y border-border/60 py-3 text-body-sm text-muted-foreground">
              {t("courseOverview.emptyChapters")}
            </p>
          )}
        </section>
      </div>

      {recentItems.length ? (
        <section className="min-w-0 space-y-2">
          <h2 className="text-body-sm font-semibold text-foreground">{t("courseOverview.recentTitle")}</h2>
          <div className="grid gap-x-6 divide-y divide-border/60 border-y border-border/60 lg:grid-cols-2 lg:divide-y-0">
            {recentItems.map((item) => (
              <Link prefetch={false}
                key={`${item.kind}:${item.id}`}
                href={`${base}/review?kind=${item.kind}&item=${encodeURIComponent(item.id)}`}
                className="flex min-w-0 items-start justify-between gap-3 px-1 py-2.5 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:odd:border-r lg:odd:border-border/60 lg:odd:pr-4 lg:even:pl-4"
              >
                <span className="min-w-0">
                  <span className="block wrap-break-word text-body-sm font-semibold text-foreground">{item.title}</span>
                  <span className="mt-0.5 block text-body-xs text-muted-foreground">
                    {t(`courseReview.kinds.${item.kind}`)}
                    {item.chapterLabel ? ` · ${item.chapterLabel}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-body-xs tabular-nums text-muted-foreground">
                  <FormattedDate date={item.updatedAt} options={{ dateStyle: "medium" }} />
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
