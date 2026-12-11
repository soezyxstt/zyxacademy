"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import {
  BookOpen,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  Eye,
  FileText,
  Lock,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { DocumentListClient } from "./document-list-client";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { AdminUploadDocumentDialog } from "@/components/admin/course-detail/admin-upload-document-dialog";
import { AdminConfirmDialog } from "@/components/admin/confirm-dialog";
import { deleteCourseMaterial } from "@/app/(admin)/admin/(academic)/courses/actions";
import { updateMaterialProgress } from "@/app/(student)/dashboard/actions";
import { getViewablePdfUrl, isMobileOrTablet } from "@/lib/pdf-utils";
import { toast } from "@/components/ui/toast";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useUrlTab } from "@/hooks/use-url-tab";
import { cn } from "@/lib/utils";
import { courseListRowClass } from "@/components/course/course-surfaces";
import { useTranslations } from "@/lib/i18n/client";
import {
  createDocumentChapterResolver,
  getDocumentExam,
  prioritizeAuthoredDocuments,
  type DocumentChapter,
} from "@/lib/document-order";
import type { CourseMaterial } from "@/lib/student-course-fixtures";
import {
  cleanDocTitle,
  getMaterialHierarchyTier,
  isSoalMaterial,
  type MaterialHierarchyTier,
} from "@/lib/student/material-hierarchy";
import { getSubcategoryLabel, type CourseMaterialSubcategory } from "@/lib/course-materials";
import { isCanonicalProductMaterial, normalizeViewKey } from "@/lib/course-documents-view";

export { isCanonicalProductMaterial, isProductMaterial, normalizeViewKey } from "@/lib/course-documents-view";

type TabKey = "all" | "materi" | "diktat" | "bank_soal" | "pdf";

type CourseDocumentsClientProps = {
  courseId: string;
  courseSlug?: string;
  courseTitle?: string;
  materials: CourseMaterial[];
  chapters: DocumentChapter[];
  defaultTab?: string;
  defaultView?: string;
  accessTier?: "free" | "standard";
  lockedMaterialCount?: number;
  forcePageNavigation?: boolean;
  isAdmin?: boolean;
};

const tabs: Array<{ key: TabKey; label: string; icon: typeof FileText }> = [
  { key: "all", label: "all", icon: FileText },
  { key: "materi", label: "material", icon: FileText },
  { key: "diktat", label: "handbook", icon: BookOpen },
  { key: "bank_soal", label: "questions", icon: ClipboardList },
  { key: "pdf", label: "pdfMaterial", icon: FileText },
];

function normalizeTabKey(tab?: string | null): TabKey {
  if (tab === "materi") return "materi";
  if (tab === "diktat") return "diktat";
  if (tab === "pdf") return "pdf";
  if (tab === "bank_soal" || tab === "bank-soal") return "bank_soal";
  return "all";
}

export { cleanDocTitle, getMaterialHierarchyTier, type MaterialHierarchyTier };

export const HIERARCHY_TIER_STYLES: Record<
  MaterialHierarchyTier,
  {
    label: string;
    textColor: string;
    borderAccent: string;
    icon: typeof FileText;
    iconColor: string;
  }
> = {
  solution_collection: {
    label: "Pembahasan soal",
    textColor: "text-primary font-medium",
    borderAccent: "border-l-primary",
    icon: BookOpenCheck,
    iconColor: "text-primary",
  },
  article: {
    label: "Artikel",
    textColor: "text-blue-600 dark:text-blue-400 font-medium",
    borderAccent: "border-l-blue-500",
    icon: FileText,
    iconColor: "text-blue-500",
  },
  diktat: {
    label: "Diktat",
    textColor: "text-purple-600 dark:text-purple-400 font-medium",
    borderAccent: "border-l-purple-500",
    icon: BookOpen,
    iconColor: "text-purple-500",
  },
  materi_pdf: {
    label: "Materi PDF",
    textColor: "text-rose-600 dark:text-rose-400 font-medium",
    borderAccent: "border-l-rose-500",
    icon: FileText,
    iconColor: "text-rose-500",
  },
  soal_pdf: {
    label: "Soal PDF",
    textColor: "text-amber-600 dark:text-amber-400 font-medium",
    borderAccent: "border-l-amber-500",
    icon: ClipboardList,
    iconColor: "text-amber-500",
  },
};

function getDocumentSecondaryMeta(material: CourseMaterial, t: ReturnType<typeof useTranslations>): string[] {
  const subcategory = material.subcategory
    ? getSubcategoryLabel(material.subcategory as CourseMaterialSubcategory) ?? material.subcategory
    : null;

  const rawFileSize = material.fileSize?.trim();
  const fileLabelKeys: Record<string, string> = {
    "PDF Diktat": "diktatPdf",
    "Rangkuman Materi": "materialSummary",
    "Pembahasan Soal": "questionExplanation",
    "Lembar Soal": "questionSheet",
    "Berkas PDF ITB": "itbPdfFile",
    "PDF File": "pdfFile",
    "Disusun otomatis": "autoPrepared",
  };
  const readingMinutesMatch = rawFileSize?.match(/^(\d+)\s+menit baca$/i);
  const translatedFileSize = readingMinutesMatch
    ? t("documents.readingMinutes", { count: Number(readingMinutesMatch[1]) })
    : rawFileSize && fileLabelKeys[rawFileSize]
      ? t(`documents.fileLabels.${fileLabelKeys[rawFileSize]}`)
      : rawFileSize;
  const isRedundantFileSize =
    !rawFileSize ||
    /^diktat(\s+resmi|\s+canonical)?$/i.test(rawFileSize) ||
    /^(pdf|artikel|materi|berkas\s+pdf(\s+itb)?)$/i.test(rawFileSize);

  return [
    subcategory,
    material.year ? String(material.year) : null,
    isRedundantFileSize ? null : translatedFileSize,
  ].filter((val): val is string => Boolean(val));
}

function HierarchyDocumentCard({
  material,
  courseId,
  courseSlug,
  courseTitle,
  isAdmin,
  onDelete,
  onMarkPdfProgress,
}: {
  material: CourseMaterial;
  courseId: string;
  courseSlug?: string;
  courseTitle?: string;
  isAdmin?: boolean;
  onDelete?: (m: CourseMaterial) => void;
  onMarkPdfProgress: (materialId: string) => void;
}) {
  const t = useTranslations("learning");
  const [failedThumbnail, setFailedThumbnail] = useState<string | null>(null);
  const tier = getMaterialHierarchyTier(material);
  const tierStyle = HIERARCHY_TIER_STYLES[tier];
  const itemHref =
    isAdmin && courseSlug
      ? `/admin/courses/${encodeURIComponent(courseSlug)}/documents/${material.id}`
      : material.href ?? `/courses/${courseId}/material/${material.id}`;
  const isLocked = Boolean(material.locked);
  const isPdf = material.kind === "pdf" && Boolean(material.url);
  const viewPdfUrl = isPdf ? getViewablePdfUrl(material.url) : null;
  const secondaryMeta = getDocumentSecondaryMeta(material, t);
  const FallbackIcon = tierStyle.icon;

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (isLocked) return;
    if (isPdf && viewPdfUrl && !isAdmin && isMobileOrTablet()) {
      e.preventDefault();
      onMarkPdfProgress(material.id);
      window.open(viewPdfUrl, "_blank", "noopener,noreferrer");
    }
  };

  return (
    <Link prefetch={false}
      href={itemHref}
      onClick={handleClick}
      className={isAdmin
        ? "group flex min-h-[80px] min-w-0 items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 sm:min-h-[90px]"
        : courseListRowClass("min-h-[70px] items-center justify-between px-2.5 py-2.5 text-left sm:min-h-[90px] sm:px-3.5")}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {/* Document Thumbnail Preview */}
        <div
          className={cn(
            "relative aspect-[16/10] h-[50px] w-20 shrink-0 overflow-hidden rounded-lg border border-border/60 bg-muted/30 shadow-2xs transition-colors group-hover:border-border sm:h-[70px] sm:w-28",
            isAdmin && cn("h-[60px] w-24 rounded-md border-l-[3px] sm:h-[70px] sm:w-28", tierStyle.borderAccent)
          )}
        >
          {material.thumbnailUrl && failedThumbnail !== material.thumbnailUrl ? (
            <Image
              src={material.thumbnailUrl}
              unoptimized
              alt=""
              onError={() => setFailedThumbnail(material.thumbnailUrl ?? null)}
              fill
              sizes="(max-width: 640px) 80px, 112px"
              className="object-cover object-top"
            />
          ) : (
            <div className="flex size-full flex-col items-center justify-center bg-muted/40">
              <FallbackIcon className={cn("size-5 sm:size-6", tierStyle.iconColor)} aria-hidden />
            </div>
          )}
        </div>

        {/* Full-width Title and Meta Line */}
        <div className="min-w-0 flex-1">
          <p
            className="wrap-break-word text-body-sm font-semibold leading-snug text-foreground transition-colors group-hover:text-primary"
            title={material.title}
          >
            {cleanDocTitle(material.title, courseTitle, tier)}
          </p>
          <p className="mt-1 min-h-4 break-words text-body-xs leading-tight text-muted-foreground">
            <span className={isAdmin ? tierStyle.textColor : "font-medium text-foreground/75"}>{t(`documents.materialTypes.${tier}`)}</span>
            {secondaryMeta.length > 0 && <span> · {secondaryMeta.join(" · ")}</span>}
          </p>
        </div>
      </div>

      {isAdmin ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-7 rounded-md text-muted-foreground hover:text-foreground shrink-0"
              aria-label={t("documents.documentActions")}
              onClick={(e: React.MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            >
              <MoreVertical className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem asChild>
              <Link prefetch={false} href={`${itemHref}?mode=edit`}>
                <Pencil className="size-3.5 mr-2" />
                {t("documents.editDocument")}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link prefetch={false} href={itemHref}>
                <Eye className="size-3.5 mr-2" />
                {t("documents.preview")}
              </Link>
            </DropdownMenuItem>
            {material.url ? (
              <DropdownMenuItem asChild>
                <a href={material.url} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="size-3.5 mr-2" />
                  {t("documents.openPdf")}
                </a>
              </DropdownMenuItem>
            ) : null}
            {material.source === "legacy-pdf" || material.kind === "pdf" ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-destructive focus:text-destructive"
                  onClick={(e: React.MouseEvent) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onDelete?.(material);
                  }}
                >
                  <Trash2 className="size-3.5 mr-2" />
                  {t("documents.delete")}
                </DropdownMenuItem>
              </>
            ) : null}
            {material.source === "canonical-article" || material.source === "canonical-diktat" ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link prefetch={false} href={`/admin/courses/${encodeURIComponent(courseSlug || courseId)}/review?kind=${material.source === "canonical-diktat" ? "diktat" : "article"}&item=${encodeURIComponent(material.id)}`}>
                    <BookOpenCheck className="size-3.5 mr-2" />
                    {t("documents.manageReview")}
                  </Link>
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : isLocked ? (
        <span className="shrink-0 self-center text-muted-foreground">
          <Lock className="size-4" aria-hidden />
          <span className="sr-only">{t("documents.locked")}</span>
        </span>
      ) : material.completed ? (
        <CheckCircle2 className="size-4 shrink-0 self-center text-status-success" aria-label={t("documents.markAsRead")} />
      ) : (
        <ChevronRight className="size-4 shrink-0 self-center text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" aria-hidden />
      )}
    </Link>
  );
}

const HIERARCHY_TIER_RANK: Record<MaterialHierarchyTier, number> = {
  solution_collection: 2,
  article: 1,
  diktat: 2,
  materi_pdf: 3,
  soal_pdf: 4,
};

/** Pins authored article/diktat, then preserves the pedagogical hierarchy and date order. */
function sortMaterials(items: CourseMaterial[]): CourseMaterial[] {
  return prioritizeAuthoredDocuments([...items].sort((a, b) => {
    const tierA = HIERARCHY_TIER_RANK[getMaterialHierarchyTier(a)];
    const tierB = HIERARCHY_TIER_RANK[getMaterialHierarchyTier(b)];
    if (tierA !== tierB) {
      return tierA - tierB;
    }
    if (a.year !== b.year) {
      if (a.year == null) return 1;
      if (b.year == null) return -1;
      return b.year - a.year;
    }
    return a.title.localeCompare(b.title, "id");
  }));
}

/** Collapsible accordion row presenting a grouped document collection with uniform badge and title. */
function CollapsibleDocumentSection({
  badge,
  title,
  materials,
  courseId,
  courseSlug,
  courseTitle,
  isAdmin,
  onDelete,
  onMarkPdfProgress,
  open,
  onOpenChange,
}: {
  badge: string;
  title: string;
  materials: CourseMaterial[];
  courseId: string;
  courseSlug?: string;
  courseTitle?: string;
  isAdmin?: boolean;
  onDelete?: (m: CourseMaterial) => void;
  onMarkPdfProgress: (materialId: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("learning");
  const hasDocuments = materials.length > 0;
  const [interacted, setInteracted] = useState(false);

  return (
    <Collapsible
      open={open && hasDocuments}
      onOpenChange={(nextOpen) => {
        setInteracted(true);
        onOpenChange(nextOpen);
      }}
      className={cn("border-b last:border-b-0", isAdmin ? "border-border/45" : "border-border/35")}
    >
      <CollapsibleTrigger
        disabled={!hasDocuments}
        className="group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-3 text-left transition-colors hover:bg-muted/40 disabled:cursor-default disabled:hover:bg-transparent sm:gap-3 sm:px-3.5"
      >
        {(isAdmin || badge.trim().toLowerCase() !== title.trim().toLowerCase()) && (
          <span className="shrink-0 rounded-md bg-muted/80 px-2 py-0.5 text-body-xs font-semibold tabular-nums text-muted-foreground">
            {badge}
          </span>
        )}
        <span className={cn("min-w-0 flex-1 wrap-break-word text-body-sm font-semibold", hasDocuments || isAdmin ? "text-foreground" : "text-muted-foreground")}>
          {title}
        </span>
        {(hasDocuments || isAdmin) && (
          <>
            <span className="shrink-0 text-body-xs tabular-nums text-muted-foreground">{t("documents.documentCount", { count: materials.length })}</span>
            <ChevronDown
              className={cn(
                "size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-data-[state=open]:rotate-180",
                !hasDocuments && "opacity-30"
              )}
              aria-hidden
            />
          </>
        )}
      </CollapsibleTrigger>
      {hasDocuments ? (
        <CollapsibleContent style={interacted ? undefined : { animation: "none" }}>
          <div className={isAdmin ? "divide-y divide-border/40 border-t border-border/40 bg-card/25" : "divide-y divide-border/25 pb-1.5"}>
            {materials.map((material) => (
              <HierarchyDocumentCard
                key={material.id}
                material={material}
                courseId={courseId}
                courseSlug={courseSlug}
                courseTitle={courseTitle}
                isAdmin={isAdmin}
                onDelete={onDelete}
                onMarkPdfProgress={onMarkPdfProgress}
              />
            ))}
          </div>
        </CollapsibleContent>
      ) : null}
    </Collapsible>
  );
}

/** Renders the course documents client interface with tabbed views and structured collapsible sections. */
export function CourseDocumentsClient({
  courseId,
  courseSlug,
  courseTitle,
  materials,
  chapters,
  defaultTab,
  defaultView,
  accessTier,
  lockedMaterialCount = 0,
  forcePageNavigation = false,
  isAdmin = false,
}: CourseDocumentsClientProps) {
  const t = useTranslations("learning");
  const router = useRouter();
  const [deleteTarget, setDeleteTarget] = useState<CourseMaterial | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const deleteMaterialMutation = useMutation({
    mutationKey: queryKeys.materials.mutation("delete-course-material", courseId),
    mutationFn: (materialId: string) => deleteCourseMaterial(materialId),
    retry: false,
    networkMode: "always",
  });
  const updateProgressMutation = useMutation({
    mutationKey: queryKeys.materials.mutation("update-progress", courseId),
    mutationFn: ({ materialId, status }: { materialId: string; status: "in_progress" | "completed" }) =>
      updateMaterialProgress(materialId, status),
    retry: false,
    networkMode: "always",
  });
  const handleMarkPdfProgress = (materialId: string) => {
    updateProgressMutation.mutateAsync({ materialId, status: "in_progress" }).catch(() => {});
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      const res = await deleteMaterialMutation.mutateAsync(deleteTarget.id);
      if (res.success) {
        toast.success(t("documents.deleted"));
        setDeleteTarget(null);
        router.refresh();
      } else {
        toast.error(t("documents.deleteFailed"));
      }
    } catch {
      toast.error(t("documents.networkError"));
    }
  };

  const initialTab = normalizeTabKey(defaultTab);
  const [urlTab, setUrlTab] = useUrlTab("tab", "all", initialTab);
  const activeTab = normalizeTabKey(urlTab);
  const [urlView, setUrlView] = useUrlTab("view", "all", normalizeViewKey(defaultView));
  const activeView = normalizeViewKey(urlView);
  const visibleMaterials = useMemo(() => {
    if (!isAdmin || activeView === "all") return materials;
    return materials.filter((material) => (activeView === "product" ? isCanonicalProductMaterial(material) : !isCanonicalProductMaterial(material)));
  }, [materials, isAdmin, activeView]);

  const orderedChapters = useMemo(
    () => [...chapters].sort((a, b) => a.orderIndex - b.orderIndex),
    [chapters],
  );

  const {
    chapterGroups,
    utsMaterials,
    uasMaterials,
    upMaterials,
    soalLainnyaMaterials,
    lainLainMaterials,
  } = useMemo(() => {
    const exams = { uts: [] as CourseMaterial[], uas: [] as CourseMaterial[], up: [] as CourseMaterial[] };
    const soalLainnya: CourseMaterial[] = [];
    const lainLain: CourseMaterial[] = [];

    const chapterMaterialMap = new Map<string, CourseMaterial[]>();
    for (const chapter of orderedChapters) {
      chapterMaterialMap.set(chapter.id, []);
    }
    const resolveChapter = createDocumentChapterResolver(orderedChapters);

    for (const material of visibleMaterials) {
      const exam = getDocumentExam(material);
      if (exam) {
        exams[exam].push(material);
        continue;
      }

      const { chapter } = resolveChapter(material);
      if (chapter) {
        chapterMaterialMap.get(chapter.id)?.push(material);
      } else if (isSoalMaterial(material)) {
        soalLainnya.push(material);
      } else {
        lainLain.push(material);
      }
    }

    return {
      chapterGroups: orderedChapters.map((chapter) => ({
        chapter,
        materials: sortMaterials(chapterMaterialMap.get(chapter.id) ?? []),
      })),
      utsMaterials: sortMaterials(exams.uts),
      uasMaterials: sortMaterials(exams.uas),
      upMaterials: sortMaterials(exams.up),
      soalLainnyaMaterials: sortMaterials(soalLainnya),
      lainLainMaterials: sortMaterials(lainLain),
    };
  }, [orderedChapters, visibleMaterials]);

  const firstPopulatedSectionKey = useMemo(() => {
    const firstChapter = chapterGroups.find(({ materials: chMats }) => chMats.length > 0);
    if (firstChapter) return `chapter:${firstChapter.chapter.id}`;
    if (utsMaterials.length > 0) return "special:uts";
    if (uasMaterials.length > 0) return "special:uas";
    if (upMaterials.length > 0) return "special:up";
    if (soalLainnyaMaterials.length > 0) return "special:soal_lainnya";
    if (lainLainMaterials.length > 0) return "special:lain_lain";
    return null;
  }, [chapterGroups, utsMaterials.length, uasMaterials.length, upMaterials.length, soalLainnyaMaterials.length, lainLainMaterials.length]);

  const [openSection, setOpenSection] = useState<string | null>(firstPopulatedSectionKey);

  const hasLockedNotice = accessTier === "free" && lockedMaterialCount > 0;

  const categoryTabs = (
    <Tabs value={activeTab} onValueChange={(value) => setUrlTab(normalizeTabKey(value))}>
      <TabsList
        flush={!hasLockedNotice}
        className={isAdmin ? undefined : "[&_[data-state=active][data-slot=tabs-trigger]]:after:bg-foreground [&_[data-active=true][data-slot=tabs-more-trigger]]:after:bg-foreground"}
        aria-label={t("documents.courseCategoryLabel")}
        trailing={isAdmin ? (
          <>
            <Select value={activeView} onValueChange={(value) => setUrlView(normalizeViewKey(value))}>
              <SelectTrigger variant="inline" className="max-w-40 shrink-0" aria-label={t("documents.viewLabel")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("documents.viewAll")}</SelectItem>
                <SelectItem value="source">{t("documents.viewSource")}</SelectItem>
                <SelectItem value="product">{t("documents.viewProduct")}</SelectItem>
              </SelectContent>
            </Select>
            {activeTab === "all" ? (
              <Button
                type="button"
                size="icon"
                className="shadow-xs"
                onClick={() => setUploadOpen(true)}
                aria-label={t("documents.uploadPdf")}
                title={t("documents.uploadPdf")}
              >
                <Plus className="size-4" />
              </Button>
            ) : null}
          </>
        ) : undefined}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <TabsTrigger key={tab.key} value={tab.key}>
              <Icon className="size-3.5 shrink-0" />
              <span>{t(`documents.categories.${tab.label}`)}</span>
            </TabsTrigger>
          );
        })}
      </TabsList>
    </Tabs>
  );

  return (
    <div className="space-y-3 font-sans">
      {activeTab === "all" && accessTier === "free" && lockedMaterialCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/30 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2 text-body-xs text-muted-foreground">
            <span>{t("documents.lockedArticleNotice")}</span>
          </div>
          <Link prefetch={false} href="/plans" className="shrink-0 rounded-md border border-border bg-card px-2.5 py-1.5 text-body-sm font-semibold text-foreground hover:bg-muted">
            {t("documents.activateAccess")}
          </Link>
        </div>
      ) : null}

      {activeTab === "all" ? (
        <>
          {categoryTabs}

          {visibleMaterials.length > 0 ? (
          <div>
            {chapterGroups
              .filter(({ materials: chapterMaterials }) => isAdmin || chapterMaterials.length > 0)
              .map(({ chapter, materials: chapterMaterials }) => {
              const sectionKey = `chapter:${chapter.id}`;
              return (
                <CollapsibleDocumentSection
                  key={chapter.id}
                  badge={`Bab ${chapter.orderIndex}`}
                  title={chapter.title}
                  materials={chapterMaterials}
                  courseId={courseId}
                  courseSlug={courseSlug}
                  courseTitle={courseTitle}
                  isAdmin={isAdmin}
                  onDelete={setDeleteTarget}
                  onMarkPdfProgress={handleMarkPdfProgress}
                  open={openSection === sectionKey}
                  onOpenChange={(nextOpen) => setOpenSection(nextOpen ? sectionKey : null)}
                />
              );
            })}
            {(isAdmin || utsMaterials.length > 0) && (
              <CollapsibleDocumentSection
                badge={t("documents.examBadges.midterm")}
                title={t("documents.examSections.midterm")}
                materials={utsMaterials}
                courseId={courseId}
                courseSlug={courseSlug}
                courseTitle={courseTitle}
                isAdmin={isAdmin}
                onDelete={setDeleteTarget}
                onMarkPdfProgress={handleMarkPdfProgress}
                open={openSection === "special:uts"}
                onOpenChange={(nextOpen) => setOpenSection(nextOpen ? "special:uts" : null)}
              />
            )}
            {(isAdmin || uasMaterials.length > 0) && (
              <CollapsibleDocumentSection
                badge={t("documents.examBadges.final")}
                title={t("documents.examSections.final")}
                materials={uasMaterials}
                courseId={courseId}
                courseSlug={courseSlug}
                courseTitle={courseTitle}
                isAdmin={isAdmin}
                onDelete={setDeleteTarget}
                onMarkPdfProgress={handleMarkPdfProgress}
                open={openSection === "special:uas"}
                onOpenChange={(nextOpen) => setOpenSection(nextOpen ? "special:uas" : null)}
              />
            )}
            {upMaterials.length > 0 && (
              <CollapsibleDocumentSection
                badge="UP"
                title={t("documents.examSections.remedial")}
                materials={upMaterials}
                courseId={courseId}
                courseSlug={courseSlug}
                courseTitle={courseTitle}
                isAdmin={isAdmin}
                onDelete={setDeleteTarget}
                onMarkPdfProgress={handleMarkPdfProgress}
                open={openSection === "special:up"}
                onOpenChange={(nextOpen) => setOpenSection(nextOpen ? "special:up" : null)}
              />
            )}
            {(isAdmin || soalLainnyaMaterials.length > 0) && (
              <CollapsibleDocumentSection
                badge={t("documents.categories.questions")}
                title={t("documents.examSections.moreQuestions")}
                materials={soalLainnyaMaterials}
                courseId={courseId}
                courseSlug={courseSlug}
                courseTitle={courseTitle}
                isAdmin={isAdmin}
                onDelete={setDeleteTarget}
                onMarkPdfProgress={handleMarkPdfProgress}
                open={openSection === "special:soal_lainnya"}
                onOpenChange={(nextOpen) => setOpenSection(nextOpen ? "special:soal_lainnya" : null)}
              />
            )}
            {(isAdmin || lainLainMaterials.length > 0) && (
              <CollapsibleDocumentSection
                badge={t("documents.other")}
                title={t("documents.examSections.other")}
                materials={lainLainMaterials}
                courseId={courseId}
                courseSlug={courseSlug}
                courseTitle={courseTitle}
                isAdmin={isAdmin}
                onDelete={setDeleteTarget}
                onMarkPdfProgress={handleMarkPdfProgress}
                open={openSection === "special:lain_lain"}
                onOpenChange={(nextOpen) => setOpenSection(nextOpen ? "special:lain_lain" : null)}
              />
            )}
          </div>
        ) : isAdmin && activeView !== "all" && materials.length > 0 ? (
          <div className="flex flex-col items-center py-5 text-center">
            <h2 className="font-heading text-body-sm font-bold">{t("documents.viewEmpty")}</h2>
            <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => setUrlView("all")}>
              {t("documents.viewAll")}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center py-5 text-center">
            <FileText className="size-6 text-muted-foreground" aria-hidden />
            <h2 className="mt-3 font-heading text-body-sm font-bold">{t("documents.noCourseDocuments")}</h2>
            <p className="mt-1 text-body-xs text-muted-foreground">{t("documents.noCourseDocumentsDescription")}</p>
          </div>
        )}
        </>
      ) : (
        <DocumentListClient
          courseId={courseId}
          courseSlug={courseSlug}
          courseTitle={courseTitle}
          materials={visibleMaterials}
          chapters={orderedChapters}
          defaultTab={activeTab}
          accessTier={accessTier}
          lockedMaterialCount={lockedMaterialCount}
          forcePageNavigation={forcePageNavigation}
          isAdmin={isAdmin}
          tabsSlot={categoryTabs}
          onResetAdminView={isAdmin && activeView !== "all" ? () => setUrlView("all") : undefined}
        />
      )}

      {isAdmin ? (
        <>
          <AdminUploadDocumentDialog
            open={uploadOpen}
            onOpenChange={setUploadOpen}
            courseId={courseId}
            courseTitle={courseTitle || t("courseCatalog.genericCourse")}
            chapters={orderedChapters}
            existingTitles={materials.map((m) => m.title)}
          />
          {deleteTarget ? (
            <AdminConfirmDialog
              open={Boolean(deleteTarget)}
              onOpenChange={(open: boolean) => !open && setDeleteTarget(null)}
              title={t("documents.deleteTitle")}
              description={t("documents.deleteDescription", { title: deleteTarget.title })}
              confirmLabel={t("documents.delete")}
              loading={deleteMaterialMutation.isPending}
              onConfirm={handleDeleteConfirm}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}
