"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  BookOpenCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Layers,
  Lightbulb,
  NotebookText,
  SquarePen,
  Archive,
} from "lucide-react";
import { useTranslations } from "@/lib/i18n/client";
import { useUrlTab } from "@/hooks/use-url-tab";
import { Button } from "@/components/ui/button";
import { SearchBar } from "@/components/ui/search-bar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "@/components/ui/toast";
import { AdminConfirmDialog } from "@/components/admin/confirm-dialog";
import { AdminEmptyState } from "@/components/admin/state-panels";
import { StatusBadge } from "@/components/admin/status-badges";
import { FormattedDate } from "@/components/ui/formatted-date";
import { MathText } from "@/components/course/math-text";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { ArticleParts } from "@/components/course/article-parts";
import { useHideMobileBottomNav } from "@/components/navigation";
import { cn } from "@/lib/utils";
import {
  migrateLegacyBundleAction,
  setCourseReviewItemStatusAction,
} from "@/app/(admin)/admin/(academic)/courses/[slug]/review/actions";
import {
  COURSE_REVIEW_KINDS,
  courseReviewStatusBucket,
  isCourseReviewKind,
  matchesCourseReviewStatusFilter,
  type CourseReviewDetail,
  type CourseReviewItem,
  type CourseReviewKind,
  type CourseReviewStatusFilter,
  type CourseReviewChapter,
  type LegacyPendingBundle,
} from "@/lib/admin/course-review-shared";
import type { ArticlePart } from "@/lib/materials/article-parts";

type StatusTarget = "draft" | "published" | "withdrawn";

type Props = {
  slug: string;
  chapters: CourseReviewChapter[];
  items: CourseReviewItem[];
  needsReviewCounts: Record<CourseReviewKind, number>;
  legacyPending: LegacyPendingBundle[];
  initialKind: CourseReviewKind;
  initialStatus: CourseReviewStatusFilter;
  initialChapterId: string | null;
  detail: CourseReviewDetail | null;
  onSelectItem?: (item: CourseReviewItem | null) => void;
  onStatusChange?: (detail: CourseReviewDetail, status: StatusTarget) => Promise<boolean> | boolean;
  onMigrateLegacy?: (bundle: LegacyPendingBundle) => Promise<boolean> | boolean;
};

const STATUS_FILTERS: CourseReviewStatusFilter[] = ["review", "all", "draft", "published", "withdrawn"];

const STATUS_FILTER_LABEL_KEYS: Record<CourseReviewStatusFilter, string> = {
  review: "courseReview.filterNeedsReview",
  all: "courseReview.filterAll",
  draft: "courseReview.filterDraft",
  published: "courseReview.filterPublished",
  withdrawn: "courseReview.filterWithdrawn",
};

function statusTone(status: string): "warning" | "muted" | "success" {
  const bucket = courseReviewStatusBucket(status);
  if (bucket === "published") return "success";
  if (bucket === "withdrawn") return "muted";
  return "warning";
}

function Parts({ parts }: { parts: ArticlePart[] }) {
  return <ArticleParts parts={parts} />;
}

export function CourseReviewWorkspace(props: Props) {
  const { slug, chapters, items, needsReviewCounts, legacyPending, detail } = props;
  const t = useTranslations("adminAcademic");
  const router = useRouter();
  const [kindValue, setKindValue] = useUrlTab("kind", "idea", props.initialKind);
  const kind: CourseReviewKind = isCourseReviewKind(kindValue) ? kindValue : props.initialKind;
  const [statusFilter, setStatusFilter] = useState<CourseReviewStatusFilter>(props.initialStatus);
  const [chapterId, setChapterId] = useState<string | null>(props.initialChapterId);
  const [query, setQuery] = useState("");

  function syncParam(name: string, value: string | null) {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
    window.history.replaceState(null, "", url.toString());
  }

  function changeStatusFilter(next: CourseReviewStatusFilter) {
    setStatusFilter(next);
    syncParam("status", next === "review" ? null : next);
  }

  function changeChapter(next: string | null) {
    setChapterId(next);
    syncParam("chapter", next);
  }

  const visibleItems = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter(
      (item) =>
        item.kind === kind &&
        matchesCourseReviewStatusFilter(item.status, statusFilter) &&
        (!chapterId || item.chapterId === chapterId) &&
        (!needle ||
          [item.title, item.subtitle, item.chapterLabel].some((value) => value?.toLowerCase().includes(needle))),
    );
  }, [items, kind, statusFilter, chapterId, query]);

  const chapterCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) {
      if (item.kind !== kind || !matchesCourseReviewStatusFilter(item.status, statusFilter)) continue;
      if (item.chapterId) counts.set(item.chapterId, (counts.get(item.chapterId) ?? 0) + 1);
    }
    return counts;
  }, [items, kind, statusFilter]);

  function itemHref(item: CourseReviewItem): string {
    const params = new URLSearchParams({ kind: item.kind, item: item.id });
    if (chapterId) params.set("chapter", chapterId);
    if (statusFilter !== "review") params.set("status", statusFilter);
    return `/admin/courses/${encodeURIComponent(slug)}/review?${params.toString()}`;
  }

  function listHref(forKind: CourseReviewKind): string {
    const params = new URLSearchParams({ kind: forKind });
    if (chapterId) params.set("chapter", chapterId);
    if (statusFilter !== "review") params.set("status", statusFilter);
    return `/admin/courses/${encodeURIComponent(slug)}/review?${params.toString()}`;
  }

  const grouped = useMemo(() => {
    if (chapterId) return [{ chapterLabel: null as string | null, rows: visibleItems }];
    const groups = new Map<string, CourseReviewItem[]>();
    const order: string[] = [];
    for (const item of visibleItems) {
      const key = item.chapterLabel ?? t("courseReview.noChapter");
      if (!groups.has(key)) {
        groups.set(key, []);
        order.push(key);
      }
      groups.get(key)!.push(item);
    }
    const chapterOrder = new Map(chapters.map((chapter) => [chapter.label, chapter.orderIndex]));
    order.sort((a, b) => (chapterOrder.get(a) ?? Number.MAX_SAFE_INTEGER) - (chapterOrder.get(b) ?? Number.MAX_SAFE_INTEGER));
    return order.map((key) => ({ chapterLabel: key, rows: groups.get(key)! }));
  }, [visibleItems, chapterId, chapters, t]);

  if (detail) {
    const detailIndex = visibleItems.findIndex((item) => item.id === detail.id && item.kind === detail.kind);
    const ordered = detailIndex >= 0 ? visibleItems : items.filter((item) => item.kind === detail.kind);
    const position = ordered.findIndex((item) => item.id === detail.id && item.kind === detail.kind);
    const previousItem = position > 0 ? ordered[position - 1] : null;
    const nextItem = position >= 0 && position < ordered.length - 1 ? ordered[position + 1] : null;
    return (
      <DetailView
        slug={slug}
        detail={detail}
        previous={previousItem}
        next={nextItem}
        previousHref={previousItem ? itemHref(previousItem) : null}
        nextHref={nextItem ? itemHref(nextItem) : null}
        listHref={listHref(detail.kind)}
        onSelectItem={props.onSelectItem}
        onStatusChange={props.onStatusChange}
        onAfterStatusChange={() => router.refresh()}
      />
    );
  }

  const kindLabel = t(`courseReview.kinds.${kind}`);
  const kindCount = needsReviewCounts[kind];
  const kindSelectLabel = kindCount > 0 ? `${kindLabel} (${kindCount})` : kindLabel;
  const statusSelectLabel = t(STATUS_FILTER_LABEL_KEYS[statusFilter]);
  const chapterSelectLabel =
    (chapterId ? chapters.find((chapter) => chapter.id === chapterId)?.label : undefined) ?? t("courseReview.allChapters");
  const kindFilterLabel = t("courseReview.kindLabel");
  const hasActiveFilters = Boolean(query.trim() || chapterId || statusFilter !== "review");

  return (
    <div className="space-y-4">
      {legacyPending.length > 0 ? (
        <LegacyPendingSection
          bundles={legacyPending}
          onMigrate={
            props.onMigrateLegacy ??
            (async (bundle) => {
              const result = await migrateLegacyBundleAction({ slug, importId: bundle.importId });
              if (result.success) router.refresh();
              return result.success;
            })
          }
        />
      ) : null}

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="sticky top-4 hidden max-h-[calc(100vh-2rem)] overflow-y-auto lg:block" aria-label={t("courseReview.chaptersLabel")}>
          <div className="divide-y divide-border border-y border-border">
            <ChapterRow
              label={t("courseReview.allChapters")}
              count={items.filter((item) => item.kind === kind && matchesCourseReviewStatusFilter(item.status, statusFilter)).length}
              active={chapterId === null}
              onClick={() => changeChapter(null)}
            />
            {chapters.map((chapter) => (
              <ChapterRow
                key={chapter.id}
                label={chapter.label}
                count={chapterCounts.get(chapter.id) ?? 0}
                active={chapterId === chapter.id}
                onClick={() => changeChapter(chapter.id)}
              />
            ))}
          </div>
        </aside>

        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={kind} onValueChange={(value) => setKindValue(value)}>
              <SelectTrigger
                variant="inline"
                className="max-w-44 shrink-0"
                aria-label={kindFilterLabel}
                data-testid="course-review-kind-select"
              >
                <SelectValue placeholder={kindSelectLabel}>{kindSelectLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {COURSE_REVIEW_KINDS.map((candidate) => {
                  const count = needsReviewCounts[candidate];
                  const label = t(`courseReview.kinds.${candidate}`);
                  return (
                    <SelectItem key={candidate} value={candidate}>
                      {count > 0 ? `${label} (${count})` : label}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
            <SearchBar
              collapsible
              size="sm"
              value={query}
              onSearch={setQuery}
              onClear={() => setQuery("")}
              placeholder={t("courseReview.searchLabel", { kind: kindLabel })}
              aria-label={t("courseReview.searchLabel", { kind: kindLabel })}
            />
            <div className="lg:hidden">
              <Select value={chapterId ?? "all"} onValueChange={(value) => changeChapter(value === "all" ? null : value)}>
                <SelectTrigger variant="inline" className="max-w-44 shrink-0" aria-label={t("courseReview.chaptersLabel")}>
                  <SelectValue placeholder={chapterSelectLabel}>{chapterSelectLabel}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t("courseReview.allChapters")}</SelectItem>
                  {chapters.map((chapter) => (
                    <SelectItem key={chapter.id} value={chapter.id}>{chapter.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Select value={statusFilter} onValueChange={(value) => changeStatusFilter(value as CourseReviewStatusFilter)}>
              <SelectTrigger
                variant="inline"
                className="max-w-44 shrink-0"
                aria-label={t("materials.filterStatus")}
                data-testid="course-review-status-select"
              >
                <SelectValue placeholder={statusSelectLabel}>{statusSelectLabel}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {STATUS_FILTERS.map((filter) => (
                  <SelectItem key={filter} value={filter}>{t(STATUS_FILTER_LABEL_KEYS[filter])}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {visibleItems.length === 0 ? (
            <AdminEmptyState
              compact
              icon={kind === "idea" ? Lightbulb : BookOpenCheck}
              title={hasActiveFilters ? t("courseReview.noMatchesTitle", { kind: kindLabel }) : t("courseReview.emptyTitle", { kind: kindLabel })}
              description={hasActiveFilters ? t("courseReview.noMatchesDescription") : t("courseReview.emptyDescription")}
            />
          ) : (
            grouped.map((group) => (
              <section key={group.chapterLabel ?? "chapter"} className="min-w-0">
                {group.chapterLabel ? (
                  <h2 className="pb-1 text-body-sm font-semibold text-foreground">{group.chapterLabel}</h2>
                ) : null}
                <div className="divide-y divide-border/60 border-y border-border/60">
                  {group.rows.map((item) => (
                    <ItemRow
                      key={`${item.kind}:${item.id}`}
                      item={item}
                      href={itemHref(item)}
                      onSelect={props.onSelectItem}
                    />
                  ))}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function ChapterRow({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      onClick={onClick}
      className={cn(
        "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-body-sm transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        active ? "bg-muted text-foreground" : "text-muted-foreground",
      )}
    >
      <span className="min-w-0 wrap-break-word">{label}</span>
      <span className="shrink-0 tabular-nums text-body-xs">{count}</span>
    </button>
  );
}

function ItemRow({ item, href, onSelect }: { item: CourseReviewItem; href: string; onSelect?: (item: CourseReviewItem) => void }) {
  const t = useTranslations("adminAcademic");
  const bucket = courseReviewStatusBucket(item.status);
  const content = (
    <>
      <div className="flex min-w-0 items-start justify-between gap-3 px-3 py-3">
        <div className="min-w-0 space-y-1">
          <p className="wrap-break-word text-body-sm font-semibold text-foreground">{item.title}</p>
          {item.subtitle ? (
            <div className="line-clamp-2 text-body-xs text-muted-foreground">
              <MathText as="span">{item.subtitle}</MathText>
            </div>
          ) : null}
          {item.metaKind && item.metaCount !== undefined ? (
            <p className="text-body-xs text-muted-foreground">
              {t(`courseReview.${item.metaKind === "cards" ? "cardsCount" : "itemsCount"}`, { count: item.metaCount })}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {bucket !== "published" ? (
            <StatusBadge tone={statusTone(item.status)}>{t(`materials.status.${item.status}`)}</StatusBadge>
          ) : null}
          <span className="text-body-xs tabular-nums text-muted-foreground">
            <FormattedDate date={item.updatedAt} options={{ dateStyle: "medium" }} />
          </span>
        </div>
      </div>
    </>
  );

  if (onSelect) {
    return (
      <button type="button" onClick={() => onSelect(item)} className="block w-full text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        {content}
      </button>
    );
  }
  return (
    <Link href={href} className="block transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
      {content}
    </Link>
  );
}

function LegacyPendingSection({
  bundles,
  onMigrate,
}: {
  bundles: LegacyPendingBundle[];
  onMigrate: (bundle: LegacyPendingBundle) => Promise<boolean> | boolean;
}) {
  const t = useTranslations("adminAcademic");
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function migrate(bundle: LegacyPendingBundle) {
    if (pendingId) return;
    setPendingId(bundle.importId);
    try {
      const ok = await onMigrate(bundle);
      if (ok) toast.success(t("courseReview.migrateLegacyDone"));
      else toast.error(t("courseReview.migrateLegacyFailed"));
    } catch {
      toast.error(t("courseReview.migrateLegacyFailed"));
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section className="space-y-2 rounded-xl border border-border bg-muted/30 p-3">
      <div className="space-y-1">
        <h2 className="text-body-sm font-semibold text-foreground">{t("courseReview.legacyPendingTitle")}</h2>
        <p className="text-body-xs text-muted-foreground">{t("courseReview.legacyPendingDescription")}</p>
      </div>
      <div className="divide-y divide-border/60 border-y border-border/60 bg-background">
        {bundles.map((bundle) => (
          <div key={bundle.importId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <div className="min-w-0">
              <p className="wrap-break-word text-body-sm font-semibold">{bundle.title}</p>
              <p className="text-body-xs text-muted-foreground">
                {t(bundle.bundleType === "idea" ? "courseReview.legacyIdea" : "courseReview.legacyProduct")} ·{" "}
                <FormattedDate date={bundle.updatedAt} options={{ dateStyle: "medium" }} />
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pendingId !== null}
              onClick={() => void migrate(bundle)}
            >
              {t("courseReview.migrateLegacy")}
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}

function DetailView({
  slug,
  detail,
  previous,
  next,
  previousHref,
  nextHref,
  listHref,
  onSelectItem,
  onStatusChange,
  onAfterStatusChange,
}: {
  slug: string;
  detail: CourseReviewDetail;
  previous: CourseReviewItem | null;
  next: CourseReviewItem | null;
  previousHref?: string | null;
  nextHref?: string | null;
  listHref: string;
  onSelectItem?: (item: CourseReviewItem | null) => void;
  onStatusChange?: (detail: CourseReviewDetail, status: StatusTarget) => Promise<boolean> | boolean;
  onAfterStatusChange: () => void;
}) {
  useHideMobileBottomNav(true);
  const t = useTranslations("adminAcademic");
  const solutionT = useTranslations("learning.solutionCollection");
  const [saving, setSaving] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"draft" | "withdraw" | null>(null);
  const isPublished = detail.status === "published";
  const isWithdrawn = courseReviewStatusBucket(detail.status) === "withdrawn";

  async function applyStatus(status: StatusTarget) {
    if (saving) return;
    setSaving(true);
    try {
      const ok = onStatusChange
        ? await onStatusChange(detail, status)
        : await (async () => {
            const result = await setCourseReviewItemStatusAction({
              slug,
              kind: detail.kind,
              id: detail.id,
              revision: detail.revision,
              status,
            });
            if (!result.success) {
              toast.error(result.code === "REVISION_CONFLICT" ? t("courseReview.revisionConflict") : t("courseReview.statusFailed"));
              return false;
            }
            return true;
          })();
      if (ok) {
        toast.success(t("courseReview.statusSaved"));
        if (!onStatusChange) onAfterStatusChange();
      }
    } catch {
      toast.error(t("courseReview.statusFailed"));
    } finally {
      setSaving(false);
      setConfirmAction(null);
    }
  }

  const editHref =
    detail.kind === "article" || detail.kind === "diktat"
      ? `/admin/courses/${encodeURIComponent(slug)}/documents/${encodeURIComponent(detail.id)}`
      : detail.kind === "flashcard"
        ? `/admin/courses/${encodeURIComponent(slug)}/flashcards`
        : null;

  const withdrawLabel = detail.kind === "flashcard" ? t("courseReview.retire") : t("courseReview.withdraw");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {onSelectItem ? (
          <Button type="button" size="sm" variant="ghost" onClick={() => onSelectItem(null)} className="-ml-2">
            <ArrowLeft className="size-4" />
            {t("courseReview.backToList")}
          </Button>
        ) : (
          <Button asChild size="sm" variant="ghost" className="-ml-2">
            <Link href={listHref}>
              <ArrowLeft className="size-4" />
              {t("courseReview.backToList")}
            </Link>
          </Button>
        )}
        <div className="flex items-center gap-2">
          {previous ? (
            onSelectItem ? (
              <Button type="button" size="sm" variant="outline" onClick={() => onSelectItem(previous)} aria-label={t("courseReview.previousItem")}>
                <ChevronLeft className="size-4" />
                <span className="hidden sm:inline">{t("courseReview.previousItem")}</span>
              </Button>
            ) : (
              <Button asChild size="sm" variant="outline">
                <Link href={previousHref ?? `/admin/courses/${encodeURIComponent(slug)}/review?kind=${detail.kind}&item=${encodeURIComponent(previous.id)}`} aria-label={t("courseReview.previousItem")}>
                  <ChevronLeft className="size-4" />
                  <span className="hidden sm:inline">{t("courseReview.previousItem")}</span>
                </Link>
              </Button>
            )
          ) : null}
          {next ? (
            onSelectItem ? (
              <Button type="button" size="sm" variant="outline" onClick={() => onSelectItem(next)} aria-label={t("courseReview.nextItem")}>
                <span className="hidden sm:inline">{t("courseReview.nextItem")}</span>
                <ChevronRight className="size-4" />
              </Button>
            ) : (
              <Button asChild size="sm" variant="outline">
                <Link href={nextHref ?? `/admin/courses/${encodeURIComponent(slug)}/review?kind=${detail.kind}&item=${encodeURIComponent(next.id)}`} aria-label={t("courseReview.nextItem")}>
                  <span className="hidden sm:inline">{t("courseReview.nextItem")}</span>
                  <ChevronRight className="size-4" />
                </Link>
              </Button>
            )
          ) : null}
        </div>
      </div>

      <header className="space-y-2 border-b border-border pb-3">
        <h2 className="wrap-break-word font-heading text-h5 text-foreground">{detail.title}</h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-xs text-muted-foreground">
          <StatusBadge tone={statusTone(detail.status)}>{t(`materials.status.${detail.status}`)}</StatusBadge>
          {detail.chapterLabel ? <span>{detail.chapterLabel}</span> : null}
          <span>
            {t("courseReview.updated")} <FormattedDate date={detail.updatedAt} />
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {!isPublished ? (
            <Button type="button" size="sm" disabled={saving} onClick={() => void applyStatus("published")}>
              <Check className="size-4" />
              {t("courseReview.publish")}
            </Button>
          ) : null}
          {isPublished ? (
            <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setConfirmAction("draft")}>
              {t("courseReview.unpublish")}
            </Button>
          ) : null}
          {!isWithdrawn ? (
            <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => setConfirmAction("withdraw")} className="text-status-error">
              <Archive className="size-4" />
              {withdrawLabel}
            </Button>
          ) : null}
          {editHref ? (
            <Button asChild size="sm" variant="ghost">
              <Link href={editHref}>
                <SquarePen className="size-4" />
                {detail.kind === "flashcard" ? t("courseReview.openInFlashcards") : t("courseReview.openInDocuments")}
              </Link>
            </Button>
          ) : null}
        </div>
      </header>

      {detail.kind === "idea" ? <IdeaReader detail={detail} /> : null}
      {detail.kind === "article" ? <ArticleReader detail={detail} /> : null}
      {detail.kind === "diktat" ? <DiktatReader detail={detail} /> : null}
      {detail.kind === "flashcard" ? <FlashcardReader detail={detail} /> : null}
      {detail.kind === "solution" ? <SolutionReader detail={detail} solutionT={solutionT} /> : null}

      <AdminConfirmDialog
        open={confirmAction !== null}
        onOpenChange={(open) => { if (!open) setConfirmAction(null); }}
        title={confirmAction === "draft" ? t("courseReview.confirmUnpublishTitle") : detail.kind === "flashcard" ? t("courseReview.confirmRetireTitle") : t("courseReview.confirmWithdrawTitle")}
        description={(confirmAction === "draft" ? t("courseReview.confirmUnpublishDescription", { title: detail.title }) : detail.kind === "flashcard" ? t("courseReview.confirmRetireDescription", { title: detail.title }) : t("courseReview.confirmWithdrawDescription", { title: detail.title }))}
        confirmLabel={confirmAction === "draft" ? t("courseReview.unpublish") : withdrawLabel}
        destructive
        loading={saving}
        onConfirm={() => { if (confirmAction) void applyStatus(confirmAction === "draft" ? "draft" : "withdrawn"); }}
      />
    </div>
  );
}

function IdeaReader({ detail }: { detail: Extract<CourseReviewDetail, { kind: "idea" }> }) {
  const t = useTranslations("adminAcademic");
  return (
    <article className="max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge tone="muted">{t(`materials.taxonomy.knowledge.${detail.knowledgeKind}`)}</StatusBadge>
        <StatusBadge tone="muted">{t(`materials.taxonomy.role.${detail.instructionalRole}`)}</StatusBadge>
      </div>
      <div className="space-y-2">
        <div className="border-l-2 border-border py-1 pl-3">
          <MathText as="div" className="text-body-base leading-relaxed text-foreground">{detail.statement}</MathText>
        </div>
      </div>
      <div className="space-y-2 border-t border-border pt-3">
        <MathText as="div" className="whitespace-pre-wrap text-body-sm leading-relaxed text-foreground">{detail.explanation}</MathText>
      </div>
      {detail.latex ? (
        <div className="flex justify-center bg-muted/30 py-3">
          <MathText bareMath as="div">{detail.latex}</MathText>
        </div>
      ) : null}
      {detail.english.length ? (
        <div lang="en" className="space-y-2 border-t border-border pt-3">
          {detail.english.map((text, index) => (
            <MathText key={index} as="div" className="whitespace-pre-wrap text-body-sm leading-relaxed text-muted-foreground">{text}</MathText>
          ))}
        </div>
      ) : null}
      {detail.provenance.length ? (
        <section className="space-y-2 border-t border-border pt-4">
          <h3 className="flex items-center gap-2 text-body-sm font-semibold">
            <NotebookText className="size-4 text-muted-foreground" aria-hidden />
            {t("courseReview.sourceEvidence")} ({detail.provenance.length})
          </h3>
          <div className="divide-y divide-border">
            {detail.provenance.map((proof) => (
              <div key={proof.id} className="space-y-1 py-3">
                <p className="text-body-sm font-semibold">{proof.title}{proof.pageNumber ? ` · ${proof.pageNumber}` : ""}</p>
                <MarkdownRenderer content={proof.excerpt} density="compact" />
              </div>
            ))}
          </div>
        </section>
      ) : null}
      {detail.relations.length ? (
        <section className="space-y-2 border-t border-border pt-4">
          <h3 className="flex items-center gap-2 text-body-sm font-semibold">
            <Layers className="size-4 text-muted-foreground" aria-hidden />
            {t("courseReview.relations")} ({detail.relations.length})
          </h3>
          <div className="divide-y divide-border">
            {detail.relations.map((relation) => (
              <div key={relation.id} className="space-y-1 py-2">
                <p className="flex flex-wrap items-center gap-x-2 text-body-sm">
                  <span className="font-semibold">{relation.sourceCode}</span>
                  <StatusBadge tone="muted">{t(`materials.taxonomy.relation.${relation.type}`)}</StatusBadge>
                  <span className="font-semibold">{relation.targetCode}</span>
                </p>
                {relation.explanation ? <MathText as="div" className="text-body-sm text-muted-foreground">{relation.explanation}</MathText> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
    </article>
  );
}

function ArticleReader({ detail }: { detail: Extract<CourseReviewDetail, { kind: "article" }> }) {
  if (detail.sections.length === 0 && detail.contentMarkdown) {
    return (
      <article className="max-w-3xl">
        <MarkdownRenderer content={detail.contentMarkdown} />
      </article>
    );
  }
  return (
    <article className="max-w-3xl space-y-8">
      {detail.sections.map((section) => (
        <section key={section.id} className="space-y-4">
          {section.title ? <h3 className="font-heading text-body-base font-bold">{section.title}</h3> : null}
          {section.learningObjective ? (
            <p className="text-body-sm text-muted-foreground">{section.learningObjective}</p>
          ) : null}
          {section.blocks.map((block) => (
            <div key={block.id} className="space-y-2">
              {block.title ? <h4 className="text-body-sm font-semibold">{block.title}</h4> : null}
              {block.parts?.length ? <Parts parts={block.parts} /> : <MarkdownRenderer content={block.content} />}
            </div>
          ))}
        </section>
      ))}
    </article>
  );
}

function DiktatReader({ detail }: { detail: Extract<CourseReviewDetail, { kind: "diktat" }> }) {
  const t = useTranslations("adminAcademic");
  return (
    <article className="max-w-3xl space-y-4">
      {detail.contentMarkdown.trim() ? (
        <MarkdownRenderer content={detail.contentMarkdown} />
      ) : null}
      {detail.fileKey ? (
        <p>
          <Button asChild size="sm" variant="outline">
            <a href={`/api/storage/file/${detail.fileKey.split("/").map(encodeURIComponent).join("/")}`} target="_blank" rel="noreferrer">
              {t("documents.pdfPreview")}
            </a>
          </Button>
        </p>
      ) : null}
    </article>
  );
}

function FlashcardReader({ detail }: { detail: Extract<CourseReviewDetail, { kind: "flashcard" }> }) {
  return (
    <div className="max-w-3xl divide-y divide-border border-y border-border">
      {detail.cards.map((card, index) => (
        <article key={card.id} className="grid gap-3 py-4 md:grid-cols-2">
          <div className="min-w-0 space-y-1">
            <p className="text-body-xs font-semibold tabular-nums text-muted-foreground">{index + 1}</p>
            <MathText as="div" className="whitespace-pre-wrap text-body-sm leading-relaxed">{card.front}</MathText>
          </div>
          <div className="min-w-0 space-y-2">
            <MathText as="div" className="whitespace-pre-wrap text-body-sm leading-relaxed text-muted-foreground">{card.back}</MathText>
            {card.explanation ? (
              <MathText as="div" className="whitespace-pre-wrap text-body-xs leading-relaxed text-muted-foreground">{card.explanation}</MathText>
            ) : null}
          </div>
        </article>
      ))}
    </div>
  );
}

function SolutionReader({
  detail,
  solutionT,
}: {
  detail: Extract<CourseReviewDetail, { kind: "solution" }>;
  solutionT: ReturnType<typeof useTranslations<"learning.solutionCollection">>;
}) {
  return (
    <article className="max-w-3xl space-y-8">
      {detail.items.map((item, index) => (
        <section key={item.id} className="space-y-4 border-b border-border pb-6 last:border-0">
          <h3 className="font-heading text-body-base font-bold">
            <span className="tabular-nums text-muted-foreground">{index + 1}. </span>
            {item.title}
          </h3>
          <div className="space-y-1">
            <p className="text-body-xs font-semibold text-muted-foreground">{solutionT("question")}</p>
            <Parts parts={item.prompt} />
          </div>
          {item.options.length ? (
            <div className="space-y-1">
              <p className="text-body-xs font-semibold text-muted-foreground">{solutionT("answerOptions")}</p>
              <ol className="space-y-1">
                {item.options.map((option, optionIndex) => (
                  <li key={option.id} className="flex gap-2 text-body-sm">
                    <span className="font-semibold">{String.fromCharCode(65 + optionIndex)}.</span>
                    <Parts parts={option.parts} />
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          <div className="space-y-1">
            <p className="text-body-xs font-semibold text-muted-foreground">{solutionT("answer")}</p>
            <Parts parts={item.answer.parts} />
          </div>
          <div className="space-y-1">
            <p className="text-body-xs font-semibold text-muted-foreground">{solutionT("strategy")}</p>
            <Parts parts={item.strategy} />
          </div>
          <div className="space-y-3">
            <p className="text-body-xs font-semibold text-muted-foreground">{solutionT("explanationSteps")}</p>
            <ol className="space-y-3">
              {item.steps.map((step, stepIndex) => (
                <li key={step.id} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-body-xs font-semibold tabular-nums">{stepIndex + 1}</span>
                  <div className="min-w-0 space-y-1">
                    <MarkdownRenderer content={step.operationMarkdown} density="compact" />
                    <MarkdownRenderer content={step.reasonMarkdown} density="compact" />
                    {step.parts?.length ? <Parts parts={step.parts} /> : null}
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="space-y-1">
            <p className="text-body-xs font-semibold text-muted-foreground">{solutionT("verification")}</p>
            <Parts parts={item.verification} />
          </div>
        </section>
      ))}
    </article>
  );
}

