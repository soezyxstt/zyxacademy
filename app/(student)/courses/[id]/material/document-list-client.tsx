"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import {
  BookOpen,
  BookOpenCheck,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Download,
  ExternalLink,
  Eye,
  FileCode,
  FileText,
  Filter,
  GraduationCap,
  LayoutGrid,
  List,
  LockKeyhole,
  MoreVertical,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SearchBar } from "@/components/ui/search-bar";
import {
  useMobileChrome,
  useMobileTopNavSearch,
} from "@/components/navigation/mobile-chrome-context";
import { useViewportMode } from "@/hooks/use-viewport-mode";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { AdminUploadDocumentDialog } from "@/components/admin/course-detail/admin-upload-document-dialog";
import { AdminConfirmDialog } from "@/components/admin/confirm-dialog";
import { PdfViewerModal } from "@/components/course/pdf-viewer-modal";
import { updateMaterialProgress } from "@/app/(student)/dashboard/actions";
import { getViewablePdfUrl, isMobileOrTablet } from "@/lib/pdf-utils";
import { deleteCourseMaterial } from "@/app/(admin)/admin/(academic)/courses/actions";
import { toast } from "@/components/ui/toast";
import { useUrlTab } from "@/hooks/use-url-tab";
import { cn } from "@/lib/utils";
import type { CourseMaterial, DocCategory } from "@/lib/student-course-fixtures";
import { getSubcategoryLabel, type CourseMaterialSubcategory } from "@/lib/course-materials";
import { materialMatchesDocumentFilters, type DocumentFilterState } from "@/lib/document-filters";
import { saveAuthorizedFile } from "@/lib/native/files";
import { useTranslations } from "@/lib/i18n/client";
import { createDocumentChapterResolver, sortDocumentsByChapter, type DocumentChapter } from "@/lib/document-order";

type TabKey = "materi" | "diktat" | "pdf" | "bank_soal";

type DocumentListClientProps = {
  courseId: string;
  courseSlug?: string;
  courseTitle?: string;
  materials: CourseMaterial[];
  chapters: DocumentChapter[];
  defaultTab?: string;
  forcePageNavigation?: boolean;
  isAdmin?: boolean;
  accessTier?: "free" | "standard";
  lockedMaterialCount?: number;
  tabsSlot?: React.ReactNode;
  onResetAdminView?: () => void;
};

const tabConfig: Array<{ key: TabKey; label: string; icon: typeof FileText }> = [
  { key: "materi", label: "material" , icon: FileText },
  { key: "diktat", label: "handbook", icon: BookOpen },
  { key: "pdf", label: "pdf", icon: FileText },
  { key: "bank_soal", label: "questionBank", icon: ClipboardList },
];

function displayFileSizeLabel(value: string, t: ReturnType<typeof useTranslations>): string {
  const trimmed = value.trim();
  const readingMinutesMatch = trimmed.match(/^(\d+)\s+menit baca$/i);
  if (readingMinutesMatch) {
    return t("documents.readingMinutes", { count: Number(readingMinutesMatch[1]) });
  }
  const labels: Record<string, string> = {
    "PDF Diktat": "diktatPdf",
    "Rangkuman Materi": "materialSummary",
    "Pembahasan Soal": "questionExplanation",
    "Lembar Soal": "questionSheet",
    "Berkas PDF ITB": "itbPdfFile",
    "PDF File": "pdfFile",
    "Disusun otomatis": "autoPrepared",
  };
  const key = labels[trimmed];
  return key ? t(`documents.fileLabels.${key}`) : value;
}

const emptyFilters = (): DocumentFilterState => ({
  categories: new Set(),
  subcategories: new Set(),
  chapters: new Set(),
  years: new Set(),
});

function parseMaterialTitle(rawTitle: string, courseTitle?: string) {
  let cleaned = rawTitle.trim();
  if (courseTitle && cleaned.toLowerCase().startsWith(courseTitle.toLowerCase())) {
    cleaned = cleaned.slice(courseTitle.length).replace(/^[\s:,-]+/, "").trim();
  }
  const babMatch = cleaned.match(/^(Bab\s+\d+)[:\s,-]+(.*)$/i);
  if (babMatch) {
    return {
      babBadge: babMatch[1],
      title: babMatch[2].trim() || cleaned,
    };
  }
  return {
    babBadge: null,
    title: cleaned,
  };
}

function normalizeTabKey(tab?: string | null): TabKey {
  if (tab === "diktat") return "diktat";
  if (tab === "pdf") return "pdf";
  if (tab === "bank_soal" || tab === "bank-soal") return "bank_soal";
  return "materi";
}

function resolveTabGroup(material: CourseMaterial): TabKey {
  if (material.tabGroup) return material.tabGroup;
  if (material.docCategory === "diktat") return "diktat";
  if (
    material.docCategory === "soal" ||
    material.docCategory === "solusi" ||
    material.kind === "quiz" ||
    material.kind === "tryout"
  ) {
    return "bank_soal";
  }
  if (material.kind === "pdf") return "pdf";
  return "materi";
}

function DocumentHeaderIcon({
  kind,
  docCategory,
  subcategory,
}: {
  kind?: string;
  docCategory?: DocCategory;
  subcategory?: string | null;
}) {
  if (kind === "solution_collection") return <BookOpenCheck className="size-4 shrink-0 text-primary" aria-hidden />;
  if (kind === "quiz" || subcategory === "kuis") {
    return <ClipboardList className="size-4 shrink-0 text-amber-500" aria-hidden />;
  }
  if (kind === "tryout" || subcategory === "tryout") {
    return <GraduationCap className="size-4 shrink-0 text-purple-500" aria-hidden />;
  }
  if (docCategory === "solusi") {
    return <CheckCircle2 className="size-4 shrink-0 text-emerald-500" aria-hidden />;
  }
  if (docCategory === "soal") {
    return <FileCode className="size-4 shrink-0 text-amber-500" aria-hidden />;
  }
  if (docCategory === "diktat") {
    return <BookOpen className="size-4 shrink-0 text-indigo-500" aria-hidden />;
  }
  if (kind === "pdf") {
    return <FileText className="size-4 shrink-0 text-[#ea4335]" aria-hidden />;
  }
  return <FileText className="size-4 shrink-0 text-blue-500" aria-hidden />;
}

function DocumentPlaceholder({
  kind,
  docCategory,
  subcategory,
  isLoading,
}: {
  kind?: string;
  docCategory?: DocCategory;
  subcategory?: string | null;
  isLoading?: boolean;
}) {
  const t = useTranslations("learning");
  let badgeText = "DOC";
  let badgeColor = "bg-blue-500";

  if (kind === "quiz" || subcategory === "kuis") {
    badgeText = t("documents.badges.quiz");
    badgeColor = "bg-amber-500";
  } else if (kind === "tryout" || subcategory === "tryout") {
    badgeText = t("documents.badges.tryout");
    badgeColor = "bg-purple-600";
  } else if (docCategory === "solusi") {
    badgeText = t("documents.badges.solution");
    badgeColor = "bg-emerald-500";
  } else if (docCategory === "soal") {
    badgeText = t("documents.badges.question");
    badgeColor = "bg-amber-500";
  } else if (docCategory === "diktat") {
    badgeText = t("documents.badges.handbook");
    badgeColor = "bg-indigo-500";
  } else if (kind === "pdf") {
    badgeText = "PDF";
    badgeColor = "bg-[#ea4335]";
  }

  return (
    <div className="flex size-full items-center justify-center p-4">
      <div
        className={cn(
          "flex h-11 min-w-14 items-center justify-center rounded-lg px-3 shadow-xs transition-opacity",
          badgeColor,
          isLoading && "animate-pulse opacity-80"
        )}
      >
        <span className="font-heading text-body-xs font-bold tracking-wider text-white">
          {badgeText}
        </span>
      </div>
    </div>
  );
}

const MAX_THUMBNAIL_RETRIES = 4;

function useDocumentThumbnail(baseUrl: string) {
  const [state, setState] = useState({ baseUrl, attempt: 0, failed: false });
  const current = state.baseUrl === baseUrl ? state : { baseUrl, attempt: 0, failed: false };
  const isEndpoint = baseUrl.includes("/thumbnail");

  useEffect(() => {
    if (!isEndpoint || !current.failed || current.attempt >= MAX_THUMBNAIL_RETRIES) return;
    const timer = setTimeout(() => {
      setState((previous) => previous.baseUrl === baseUrl
        ? { baseUrl, attempt: previous.attempt + 1, failed: false }
        : previous);
    }, 2000 * 2 ** current.attempt);
    return () => clearTimeout(timer);
  }, [baseUrl, isEndpoint, current.failed, current.attempt]);

  return {
    src: current.attempt > 0 ? `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}retry=${current.attempt}` : baseUrl,
    failed: current.failed,
    isEndpoint,
    onError: () => setState({ ...current, failed: true }),
  };
}

function DocumentPreview({ material }: { material: CourseMaterial }) {
  const t = useTranslations("learning");
  const [imageLoaded, setImageLoaded] = useState(false);
  const baseThumbnailUrl = material.thumbnailUrl ?? "";
  const thumbnail = useDocumentThumbnail(baseThumbnailUrl);
  const hasThumbnail = Boolean(baseThumbnailUrl) && !thumbnail.failed;

  useEffect(() => {
    setImageLoaded(false);
  }, [thumbnail.src]);

  return (
    <div className="relative flex aspect-[16/10] w-full items-center justify-center overflow-hidden bg-muted/15 select-none sm:aspect-[4/3]">
      <div
        aria-hidden={imageLoaded || undefined}
        className={cn(
          "absolute inset-0 z-0 flex items-center justify-center transition-opacity duration-200",
          imageLoaded && "pointer-events-none opacity-0"
        )}
      >
        <DocumentPlaceholder
          kind={material.kind}
          docCategory={material.docCategory}
          subcategory={material.subcategory}
          isLoading={hasThumbnail && !imageLoaded}
        />
      </div>

      {hasThumbnail && (
        <div className="relative z-10 size-full p-2.5">
          <div className="relative size-full overflow-hidden rounded-xs bg-white shadow-xs ring-1 ring-black/5 dark:ring-white/10">
            <Image
              key={thumbnail.src}
              src={thumbnail.src}
              alt={t("documents.previewNamed", { title: material.title })}
              fill
              unoptimized={thumbnail.isEndpoint}
              sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
              className={cn(
                "object-contain object-center transition-all duration-200 group-hover:scale-[1.015]",
                imageLoaded ? "opacity-100" : "opacity-0"
              )}
              onLoad={() => setImageLoaded(true)}
              onError={thumbnail.onError}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function CompactDocumentRowThumbnail({ material }: { material: CourseMaterial }) {
  const baseThumbnailUrl = material.thumbnailUrl ?? "";
  const thumbnail = useDocumentThumbnail(baseThumbnailUrl);
  if (!baseThumbnailUrl || thumbnail.failed) {
    return (
      <div className="flex size-full items-center justify-center bg-muted/40 text-muted-foreground">
        <DocumentHeaderIcon
          kind={material.kind}
          docCategory={material.docCategory}
          subcategory={material.subcategory}
        />
      </div>
    );
  }
  return (
    <div className="relative size-full overflow-hidden bg-white dark:bg-zinc-900">
      <Image
        key={thumbnail.src}
        src={thumbnail.src}
        alt=""
        onError={thumbnail.onError}
        fill
        unoptimized={thumbnail.isEndpoint}
        sizes="(max-width: 640px) 96px, 128px"
        className="object-cover object-top"
      />
    </div>
  );
}

function FilterGroup({
  label,
  options,
  selected,
  onToggle,
}: {
  label: string;
  options: Array<{ value: string; label: string; count?: number }>;
  selected: Set<string>;
  onToggle: (value: string) => void;
}) {
  if (options.length === 0) return null;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-body-xs font-semibold text-muted-foreground">{label}</legend>
      <div className="grid max-h-36 gap-1 overflow-y-auto pr-1">
        {options.map((option) => (
          <label
            key={option.value}
            className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-body-sm hover:bg-muted/60"
          >
            <Checkbox
              checked={selected.has(option.value)}
              onCheckedChange={() => onToggle(option.value)}
            />
            <MiddleTruncate className="min-w-0 flex-1" text={option.label} />
            {typeof option.count === "number" ? (
              <span className="text-body-xs text-muted-foreground">{option.count}</span>
            ) : null}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function isPageNavigationMaterial(material: CourseMaterial): boolean {
  // Articles and Diktats keep navigating to the dedicated material reader page
  if (material.kind === "article" || material.kind === "solution_collection") return true;
  if (material.docCategory === "diktat" || material.tabGroup === "diktat") return true;
  // Interactive quizzes and tryouts have their own interactive test pages
  if (material.kind === "quiz" || material.kind === "tryout") return true;
  return false;
}

function DocumentItemWrapper({
  material,
  itemHref,
  isPageNav,
  onSelectPdf,
  onMarkPdfProgress,
  children,
  className,
}: {
  material: CourseMaterial;
  itemHref: string;
  isPageNav: boolean;
  onSelectPdf: (m: CourseMaterial) => void;
  onMarkPdfProgress?: (materialId: string) => void;
  children: React.ReactNode;
  className: string;
}) {
  const isPdf = material.kind === "pdf" && Boolean(material.url);
  const viewPdfUrl = isPdf ? getViewablePdfUrl(material.url) : null;

  const handleMobilePdf = (e: React.MouseEvent) => {
    if (material.locked) return false;
    if (isPdf && viewPdfUrl && isMobileOrTablet()) {
      e.preventDefault();
      if (onMarkPdfProgress) {
        onMarkPdfProgress(material.id);
      } else {
        void updateMaterialProgress(material.id, "in_progress").catch(() => {});
      }
      window.open(viewPdfUrl, "_blank", "noopener,noreferrer");
      return true;
    }
    return false;
  };

  return (
    <div className={cn(className, "relative w-full")}>
      {isPageNav ? (
        <Link prefetch={false}
          href={itemHref}
          onClick={handleMobilePdf}
          aria-label={material.title}
          className="absolute inset-0 z-10 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        />
      ) : (
        <button
          type="button"
          aria-label={material.title}
          onClick={(e) => {
            if (!handleMobilePdf(e)) onSelectPdf(material);
          }}
          className="absolute inset-0 z-10 cursor-pointer rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        />
      )}
      <div className="contents [&_a]:relative [&_a]:z-20 [&_button]:relative [&_button]:z-20">
        {children}
      </div>
    </div>
  );
}

export function DocumentListClient({
  courseId,
  courseSlug,
  courseTitle,
  materials,
  chapters,
  defaultTab = "materi",
  forcePageNavigation = false,
  isAdmin = false,
  accessTier,
  lockedMaterialCount = 0,
  tabsSlot,
  onResetAdminView,
}: DocumentListClientProps) {
  const t = useTranslations("learning");
  const common = useTranslations("common");
  const tSearch = useTranslations("search");
  const router = useRouter();
  const initialDefaultTab = normalizeTabKey(defaultTab);
  const [urlTab, setUrlTab] = useUrlTab("tab", initialDefaultTab);
  const activeTab: TabKey = normalizeTabKey(urlTab);
  const tabLabel = t(`documents.categories.${tabConfig.find((tab) => tab.key === activeTab)?.label ?? "material"}`);
  const searchLabel = t("documents.searchPlaceholder", { category: tabLabel.toLowerCase() });
  const [viewMode, setViewMode] = useState<"grid" | "list">("list");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchExpanded, setSearchExpanded] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const viewportMode = useViewportMode();
  const { isTopNavActive } = useMobileChrome();
  const delegateSearchToTopNav = viewportMode === "mobile" && isTopNavActive;

  useMobileTopNavSearch(
    delegateSearchToTopNav
      ? {
          value: searchQuery,
          onChange: setSearchQuery,
          onClear: () => setSearchQuery(""),
          placeholder: searchLabel,
          ariaLabel: searchLabel,
        }
      : null
  );
  const [filters, setFilters] = useState<DocumentFilterState>(emptyFilters);
  const [selectedPdf, setSelectedPdf] = useState<CourseMaterial | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<CourseMaterial | null>(null);
  const [downloadingMaterialId, setDownloadingMaterialId] = useState<string | null>(null);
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

  const handleDownloadMaterial = async (material: CourseMaterial) => {
    if (!material.url || downloadingMaterialId) return;
    setDownloadingMaterialId(material.id);
    try {
      const result = await saveAuthorizedFile({
        url: material.url,
        fileName: `${material.title}.pdf`,
        title: material.title,
      });
      if (!result.ok && !result.cancelled) {
        toast.error(common(result.error === "unauthorized" ? "files.unauthorized" : "files.saveFailed"));
      }
    } finally {
      setDownloadingMaterialId(null);
    }
  };

  const closeSearch = (restoreFocus = false) => {
    setSearchQuery("");
    setSearchExpanded(false);
    if (restoreFocus) {
      requestAnimationFrame(() => {
        const trigger = searchInputRef.current
          ?.closest('[data-slot="search-bar"]')
          ?.querySelector<HTMLButtonElement>("button[aria-expanded]");
        trigger?.focus({ preventScroll: true });
      });
    }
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

  // Sync filter and search state when tab changes (including browser back/forward)
  const prevTabRef = useRef(activeTab);
  useEffect(() => {
    if (prevTabRef.current !== activeTab) {
      prevTabRef.current = activeTab;
      setFilters(emptyFilters());
      setSearchQuery("");
      setSearchExpanded(false);
    }
  }, [activeTab]);

  const tabMaterials = useMemo(
    () => sortDocumentsByChapter(
      materials.filter((material) => resolveTabGroup(material) === activeTab),
      chapters,
    ),
    [materials, activeTab, chapters],
  );

  // Contextual options for active tab
  const years = useMemo(() => {
    const ySet = new Set<number>();
    for (const m of tabMaterials) {
      if (typeof m.year === "number") ySet.add(m.year);
    }
    return Array.from(ySet).sort((a, b) => b - a);
  }, [tabMaterials]);

  const subcategories = useMemo(() => {
    const values = new Set<string>();
    for (const m of tabMaterials) {
      if (m.subcategory) values.add(m.subcategory);
    }
    return Array.from(values).sort((a, b) =>
      (getSubcategoryLabel(a) ?? a).localeCompare(getSubcategoryLabel(b) ?? b, "id")
    );
  }, [tabMaterials]);

  const filteredMaterials = useMemo(() => {
    const chapterFilters = new Set(filters.chapters);
    for (const chapter of chapters) {
      if (!filters.chapters.has(chapter.id)) continue;
      if (chapter.canonicalId) chapterFilters.add(chapter.canonicalId);
      if (chapter.legacyChapterId) chapterFilters.add(chapter.legacyChapterId);
    }
    const resolvedFilters = { ...filters, chapters: chapterFilters };
    const resolveChapter = chapterFilters.size > 0 ? createDocumentChapterResolver(chapters) : undefined;
    return tabMaterials.filter((material) =>
      materialMatchesDocumentFilters(material, resolvedFilters, searchQuery, resolveChapter)
    );
  }, [chapters, tabMaterials, filters, searchQuery]);

  const activeFilterCount =
    filters.categories.size +
    filters.subcategories.size +
    filters.chapters.size +
    filters.years.size;

  const allowDownload = isAdmin || accessTier === "standard";

  const toggleFilter = (group: keyof DocumentFilterState, value: string) => {
    setFilters((current) => {
      const next = new Set(current[group]);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return { ...current, [group]: next };
    });
  };

  const handleTabChange = (tab: TabKey) => {
    setUrlTab(tab);
    setFilters(emptyFilters());
    setSearchQuery("");
  };

  return (
    <div className="@container/documents space-y-3 font-sans">
      {accessTier === "free" && lockedMaterialCount > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand-primary/25 bg-brand-primary/5 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2 text-body-xs text-muted-foreground">
            <LockKeyhole className="size-4 shrink-0 text-brand-primary" aria-hidden />
            <span>{t("documents.lockedMaterialNotice")}</span>
          </div>
          <Button asChild variant="outline" size="sm" className="h-8 shrink-0 rounded-md text-body-sm">
            <Link prefetch={false} href="/plans">{t("documents.activateAccess")}</Link>
          </Button>
        </div>
      ) : null}
      {tabsSlot ?? (
        <Tabs value={activeTab} onValueChange={(value) => handleTabChange(normalizeTabKey(value))}>
          <TabsList aria-label={t("documents.categoryLabel")}>
            {tabConfig.map((tab) => {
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
      )}

      {/* Unified Toolbar: SearchBar, Filter Popover, Grid/List Toggle */}
      <div className="group/document-toolbar flex flex-wrap items-center justify-end gap-2">

        <div className="flex min-w-0 flex-1 items-center justify-end gap-1">
          {delegateSearchToTopNav ? null : (
            <SearchBar
              ref={searchInputRef}
              size="sm"
              variant="bordered"
              collapsible
              expanded={searchExpanded}
              onExpandedChange={setSearchExpanded}
              containerClassName="max-w-sm"
              mobileTopNav={false}
              value={searchQuery}
              onSearch={setSearchQuery}
              onClear={() => closeSearch(true)}
              onBlur={(event) => {
                if (!searchQuery.trim() && !event.currentTarget.parentElement?.contains(event.relatedTarget as Node | null)) {
                  setSearchExpanded(false);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.stopPropagation();
                  if (searchExpanded || searchQuery.length > 0) {
                    closeSearch(true);
                  }
                }
              }}
              rightSection={
                searchQuery.length === 0 && searchExpanded ? (
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          tabIndex={searchExpanded ? 0 : -1}
                          data-search-close=""
                          aria-label={tSearch("closeSearch")}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => closeSearch(true)}
                        >
                          <X aria-hidden />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>{tSearch("closeSearch")}</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                ) : undefined
              }
              aria-label={searchLabel}
              placeholder={searchLabel}
            />
          )}

          {/* Filter Popover */}
          <TooltipProvider>
            <div className="flex shrink-0 items-center gap-1">
              {(subcategories.length > 0 || chapters.length > 0 || years.length > 0) && (
                <Popover>
                  <Tooltip>
                    <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                      <Button
                      type="button"
                      variant={activeFilterCount ? "secondary" : "ghost"}
                      size="icon-lg"
                      aria-label={activeFilterCount ? `${t("documents.filter")}, ${t("documents.activeFilters", { count: activeFilterCount })}` : t("documents.filter")}
                    >
                      <Filter className="size-3.5" aria-hidden />
                      {activeFilterCount > 0 ? (
                        <Badge aria-hidden className="absolute -right-0.5 -top-0.5 rounded-md px-1 py-0 text-body-2xs">
                          {activeFilterCount}
                        </Badge>
                      ) : null}
                      </Button>
                    </PopoverTrigger>
                    </TooltipTrigger>
                    <TooltipContent>{t("documents.filter")}</TooltipContent>
                  </Tooltip>
                  <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] space-y-4 p-3">
                    <div className="flex items-center justify-between">
                      <p className="font-heading text-body-sm font-bold">{t("documents.filterTitle")}</p>
                      {activeFilterCount > 0 ? (
                          <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setFilters(emptyFilters())}
                          className="h-7 px-2 text-body-xs"
                        >
                          {t("documents.reset")}
                          </Button>
                      ) : null}
                    </div>
                    {subcategories.length > 0 && (
                      <FilterGroup
                        label={t("documents.subcategory")}
                        selected={filters.subcategories}
                        onToggle={(value) => toggleFilter("subcategories", value)}
                        options={subcategories.map((value) => ({
                          value,
                          label: getSubcategoryLabel(value as CourseMaterialSubcategory) ?? value,
                          count: tabMaterials.filter((m) => m.subcategory === value).length,
                        }))}
                      />
                    )}
                    {chapters.length > 0 && (
                      <FilterGroup
                        label={t("documents.chapter")}
                        selected={filters.chapters}
                        onToggle={(value) => toggleFilter("chapters", value)}
                        options={chapters.map((chapter) => ({
                          value: chapter.id,
                          label: `Bab ${chapter.orderIndex}: ${chapter.title}`,
                        }))}
                      />
                    )}
                    {years.length > 0 && (
                      <FilterGroup
                        label={t("documents.year")}
                        selected={filters.years}
                        onToggle={(value) => toggleFilter("years", value)}
                        options={years.map((year) => ({
                          value: String(year),
                          label: String(year),
                          count: tabMaterials.filter((m) => m.year === year).length,
                        }))}
                      />
                    )}
                  </PopoverContent>
                </Popover>
              )}

              {/* View Mode Toggle */}
              <div className="flex shrink-0 items-center group-has-[[data-search-expanded=true]]/document-toolbar:hidden @min-[40rem]/documents:group-has-[[data-search-expanded=true]]/document-toolbar:flex">
                <Tooltip>
                  <TooltipTrigger asChild>
                  <Button
                  type="button"
                  size="icon-lg"
                  variant={viewMode === "grid" ? "secondary" : "ghost"}
                  onClick={() => setViewMode("grid")}
                  aria-label={t("documents.gridView")}
                  aria-pressed={viewMode === "grid"}
                >
                    <LayoutGrid className="size-4" />
                  </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("documents.gridView")}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                  <Button
                  type="button"
                  size="icon-lg"
                  variant={viewMode === "list" ? "secondary" : "ghost"}
                  onClick={() => setViewMode("list")}
                  aria-label={t("documents.listView")}
                  aria-pressed={viewMode === "list"}
                >
                    <List className="size-4" />
                  </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("documents.listView")}</TooltipContent>
                </Tooltip>
              </div>

              {/* Upload Button at the far right for Admin */}
              {isAdmin ? (
                <Tooltip><TooltipTrigger asChild><Button
                  type="button"
                  size="icon-lg"
                  onClick={() => setUploadOpen(true)}
                  className="group-has-[[data-search-expanded=true]]/document-toolbar:hidden @min-[40rem]/documents:group-has-[[data-search-expanded=true]]/document-toolbar:inline-flex"
                  aria-label={t("documents.uploadPdf")}
                >
                  <Plus className="size-4" />
                  </Button></TooltipTrigger><TooltipContent>{t("documents.uploadPdf")}</TooltipContent></Tooltip>
              ) : null}
            </div>
          </TooltipProvider>
        </div>
      </div>

      {/* Grid View Mode */}
      {viewMode === "grid" ? (
        <div className="grid grid-cols-1 gap-3 @min-[29rem]/documents:grid-cols-2 @min-[44rem]/documents:grid-cols-3 @min-[59rem]/documents:grid-cols-4 @min-[74rem]/documents:grid-cols-5">
          {filteredMaterials.map((material) => {
            const itemHref = material.href ?? `/courses/${courseId}/material/${material.id}`;
            const isPageNav = forcePageNavigation || isPageNavigationMaterial(material);
            const { babBadge, title: cleanTitle } = parseMaterialTitle(material.title, courseTitle);

            return (
              <DocumentItemWrapper
                key={material.id}
                material={material}
                itemHref={itemHref}
                isPageNav={isPageNav}
                onSelectPdf={setSelectedPdf}
                onMarkPdfProgress={handleMarkPdfProgress}
                className="group flex flex-col self-start min-w-0 border-t border-border/60 transition-colors hover:bg-muted/20 focus-visible:outline-2 focus-visible:outline-ring text-left"
              >
                {/* Header */}
                <div className="px-3.5 py-3">
                  <div className="flex min-h-7 items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <DocumentHeaderIcon
                        kind={material.kind}
                        docCategory={material.docCategory}
                        subcategory={material.subcategory}
                      />
                      {babBadge && (
                        <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-body-2xs font-semibold text-foreground/80 ring-1 ring-border">
                          {babBadge}
                        </span>
                      )}
                    </div>
                  {isAdmin ? (
                    <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {material.status ? (
                        <Badge
                          variant={material.status === "published" ? "default" : "secondary"}
                          className={cn(
                            "rounded-md px-1.5 py-0 text-body-2xs uppercase font-semibold",
                            material.status === "published"
                              ? "bg-status-success/15 text-status-success border-status-success/30"
                              : "bg-muted text-muted-foreground border-border"
                          )}
                        >
                          {material.status === "published" ? t("documents.status.published") : t("documents.status.draft")}
                        </Badge>
                      ) : null}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                            aria-label={t("documents.documentActions")}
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
                          {material.source === "legacy-pdf" ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => setDeleteTarget(material)}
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
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {material.locked ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-body-2xs font-semibold text-amber-600 dark:text-amber-400 ring-1 ring-amber-500/20">
                          <LockKeyhole className="size-2.5" />
                          {t("documents.locked")}
                        </span>
                      ) : material.completed ? (
                        <CheckCircle2
                          className="size-4 shrink-0 text-status-success"
                          aria-label={t("documents.markAsRead")}
                        />
                      ) : null}
                      {material.url && allowDownload && !material.locked ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
                          title={t("documents.downloadPdf")}
                          aria-label={`${t("documents.downloadPdf")} ${material.title}`}
                          disabled={downloadingMaterialId === material.id}
                          onClick={() => void handleDownloadMaterial(material)}
                        >
                          <Download className="size-3.5" aria-hidden />
                        </Button>
                      ) : (
                        !material.completed && !material.locked && (
                          <MoreVertical
                            className="size-3.5 shrink-0 text-muted-foreground/35 transition-colors group-hover:text-muted-foreground/70"
                            aria-hidden
                          />
                        )
                      )}
                    </div>
                  )}
                  </div>
                  <MiddleTruncate
                    as="p"
                    text={cleanTitle}
                    lines={3}
                    title={material.title}
                    className="mt-1 break-words text-body-sm font-medium leading-tight text-foreground group-hover:text-primary"
                  />
                </div>

                {/* Body (Preview or Placeholder) */}
                {material.kind !== "solution_collection" ? <div className="border-t border-border/40">
                  <DocumentPreview material={material} />
                </div> : null}
              </DocumentItemWrapper>
            );
          })}
        </div>
      ) : (
        /* List View Mode with Compact Thumbnails */
        <ul className="divide-y divide-border/60 border-t border-border/60">
          {filteredMaterials.map((material) => {
            const itemHref = material.href ?? `/courses/${courseId}/material/${material.id}`;
            const isPageNav = forcePageNavigation || isPageNavigationMaterial(material);
            const subcategoryLabel = material.kind === "solution_collection"
              ? t("documents.materialTypes.solution_collection")
              : material.subcategory
                ? getSubcategoryLabel(material.subcategory as CourseMaterialSubcategory) ?? material.subcategory
                : null;
            const rawFileSize = material.fileSize?.trim();
            const fileSizeLabel =
              rawFileSize &&
              !/^(diktat(\s+resmi|\s+canonical)?|pdf|artikel|materi|berkas\s+pdf(\s+itb)?)$/i.test(rawFileSize)
                ? displayFileSizeLabel(rawFileSize, t)
                : null;
            const metaItems = [
              subcategoryLabel,
              material.year ? String(material.year) : null,
              fileSizeLabel,
            ].filter((val): val is string => Boolean(val));
            const { babBadge, title: cleanTitle } = parseMaterialTitle(material.title, courseTitle);

            return (
              <li key={material.id}>
                <DocumentItemWrapper
                  material={material}
                  itemHref={itemHref}
                  isPageNav={isPageNav}
                  onSelectPdf={setSelectedPdf}
                  onMarkPdfProgress={handleMarkPdfProgress}
                  className="flex min-h-[80px] items-center justify-between gap-3 py-2.5 transition-colors hover:bg-muted/30 sm:min-h-[100px]"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="relative aspect-[16/10] h-[60px] w-24 shrink-0 overflow-hidden rounded-md border border-border/60 bg-muted/20 sm:h-20 sm:w-32">
                      <CompactDocumentRowThumbnail material={material} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {babBadge && (
                          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-body-2xs font-semibold text-foreground/80 ring-1 ring-border">
                            {babBadge}
                          </span>
                        )}
                        <span
                          className="min-w-0 break-words text-body-sm font-medium leading-snug"
                          title={material.title}
                        >
                          {cleanTitle}
                        </span>
                      </div>
                      <p className="mt-0.5 min-h-4 truncate text-body-xs text-muted-foreground">
                        {metaItems.join(" · ")}
                      </p>
                    </div>
                  </div>
                  {isAdmin ? (
                    <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {material.status ? (
                        <Badge
                          variant={material.status === "published" ? "default" : "secondary"}
                          className={cn(
                            "rounded-md px-1.5 py-0 text-body-2xs uppercase font-semibold",
                            material.status === "published"
                              ? "bg-status-success/15 text-status-success border-status-success/30"
                              : "bg-muted text-muted-foreground border-border"
                          )}
                        >
                          {material.status === "published" ? t("documents.status.published") : t("documents.status.draft")}
                        </Badge>
                      ) : null}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-7 rounded-md text-muted-foreground hover:text-foreground"
                            aria-label={t("documents.documentActions")}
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
                          {material.source === "legacy-pdf" ? (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => setDeleteTarget(material)}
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
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {material.locked ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-amber-500/10 px-1.5 py-0.5 text-body-2xs font-semibold text-amber-600 dark:text-amber-400 ring-1 ring-amber-500/20">
                          <LockKeyhole className="size-2.5" />
                          {t("documents.locked")}
                        </span>
                      ) : null}
                      <span className="flex w-5 shrink-0 items-center justify-center">
                        {!material.locked && material.completed ? (
                          <CheckCircle2
                            className="size-4 text-status-success"
                            aria-label={t("documents.markAsRead")}
                          />
                        ) : null}
                      </span>
                      {allowDownload ? (
                        <span className="flex w-7 shrink-0 items-center justify-center">
                          {material.url && !material.locked ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-7 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
                              title={t("documents.downloadPdf")}
                              aria-label={`${t("documents.downloadPdf")} ${material.title}`}
                              disabled={downloadingMaterialId === material.id}
                              onClick={() => void handleDownloadMaterial(material)}
                            >
                              <Download className="size-3.5" aria-hidden />
                            </Button>
                          ) : null}
                        </span>
                      ) : null}
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground/60" aria-hidden />
                    </div>
                  )}
                </DocumentItemWrapper>
              </li>
            );
          })}
        </ul>
      )}

      {/* Empty State when tab has no items */}
      {tabMaterials.length === 0 ? (
        <div className="flex flex-col items-center py-5 text-center">
          {(() => {
            const ActiveIcon = tabConfig.find((t) => t.key === activeTab)?.icon ?? FileText;
            return <ActiveIcon className="size-6 text-muted-foreground" aria-hidden />;
          })()}
          <h2 className="mt-3 font-heading text-body-sm font-bold">
            {t("documents.emptyForCategory", { category: t(`documents.categories.${tabConfig.find((tab) => tab.key === activeTab)?.label ?? "material"}`).toLowerCase() })}
          </h2>
          <p className="mt-1 text-body-xs text-muted-foreground">
            {t(`documents.empty.${activeTab}`)}
          </p>
          {onResetAdminView ? (
            <Button type="button" size="sm" variant="outline" className="mt-3" onClick={onResetAdminView}>
              {t("documents.viewAll")}
            </Button>
          ) : null}
        </div>
      ) : filteredMaterials.length === 0 ? (
        /* Empty State when search or filter returns no results */
        <div className="flex flex-col items-center py-5 text-center">
          <FileText className="size-6 text-muted-foreground" aria-hidden />
          <h2 className="mt-3 font-heading text-body-sm font-bold">{t("documents.noResultsTitle")}</h2>
          <p className="mt-1 text-body-xs text-muted-foreground">
            {t("documents.noResultsDescription")}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4 rounded-md text-body-sm"
            onClick={() => {
              setFilters(emptyFilters());
              setSearchQuery("");
            }}
          >
            {t("documents.resetSearch")}
          </Button>
        </div>
      ) : null}

      <PdfViewerModal
        material={selectedPdf}
        onClose={() => setSelectedPdf(null)}
        allowDownload={allowDownload}
      />

      {/* Upload Dialog for Admin */}
      {isAdmin ? (
        <AdminUploadDocumentDialog
          open={uploadOpen}
          onOpenChange={setUploadOpen}
          courseId={courseId}
          courseTitle={courseTitle || t("courseCatalog.genericCourse")}
          chapters={chapters}
          existingTitles={materials.map((m) => m.title)}
        />
      ) : null}

      {/* Delete Confirm Dialog for Admin */}
      {isAdmin && deleteTarget ? (
        <AdminConfirmDialog
          open={Boolean(deleteTarget)}
          onOpenChange={(open) => !open && setDeleteTarget(null)}
          title={t("documents.deleteTitle")}
          description={t("documents.deleteDescription", { title: deleteTarget.title })}
          confirmLabel={t("documents.delete")}
          loading={deleteMaterialMutation.isPending}
          onConfirm={handleDeleteConfirm}
        />
      ) : null}
    </div>
  );
}
