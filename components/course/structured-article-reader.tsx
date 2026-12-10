"use client";

import { prefersAppReducedMotion } from "@/components/appearance-preferences";
import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import dynamic from "next/dynamic";
import { useSearchParams, useRouter } from "next/navigation";
import {
  BookOpen,
  CheckCircle2,
  Circle,
  ChevronLeft,
  ChevronRight,
  PanelRightClose,
  PanelRight,
  X,
  Award,
  LineChart,
  List,
  ListOrdered,
  Menu,
  Maximize2,
  Minimize2,
  MessageSquareText,
  PenLine,
  Search,
  Send,
} from "lucide-react";
import {
  MobileTopNavActionButton,
  useHideMobileBottomNav,
  useMobileTopNav,
} from "@/components/navigation";
import { useViewportMode } from "@/hooks/use-viewport-mode";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Button as SdkButton } from "@/components/ui-sdk/button";
import { SearchBar } from "@/components/ui/search-bar";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { canUseMiddleTruncate } from "@/lib/text-truncate";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useTutor } from "@/components/course/tutor-drawer";
import { ZyraLauncher } from "@/components/course/zyra-launcher";
import { useReaderToc } from "@/hooks/use-reader-toc";
import { isZyraSelectionAskEnabled } from "@/lib/zyra/murid";
import { extractZyraSelection, type ZyraSelectionContext } from "@/lib/zyra/selection-serializer";
import { ZyraSelectionToolbar } from "@/components/course/zyra-selection-toolbar";
import type { InlineZyraQuote, InlineZyraRequest } from "@/components/course/inline-zyra-conversation";

const InlineZyraConversation = dynamic(
  () => import("@/components/course/inline-zyra-conversation").then((module) => module.InlineZyraConversation),
  { ssr: false },
);

function createInlineUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
import {
  type PublicArticleReadModel,
  type PublicSectionReadModel,
  resolveActiveSection,
  searchArticleContent,
} from "@/lib/articles/structured-read-model";
import { ArticleCodingProvider } from "@/components/coding/article-coding";
import { MathText } from "@/components/course/math-text";
import { InteractiveDocumentArticle } from "@/components/course/interactive-document-context";
import { formatReaderTocTitle } from "@/lib/materials/reader-toc";
import { isLearnerReaderMode, type MaterialReaderMode } from "@/lib/materials/reader-mode";
import { useTranslations } from "@/lib/i18n/client";
import { hasDisplayedSectionCompletion } from "@/lib/articles/progress-contract";
import { useArticleReadingProgress } from "@/hooks/use-article-reading-progress";
import { useQueryAccountCurrent } from "@/hooks/use-query-account";
import { OfflineReadingActions, useOfflineReadingActions } from "@/components/offline/offline-reading-actions";
import { useOfflineReadingVisit } from "@/components/offline/use-offline-reading-visit";
import { ShareLinkButton } from "@/components/share-link-button";
import { MaterialReaderContentSkeleton } from "@/components/course/course-skeletons";
import {
  buildOfflineReadingKey,
  computeScrollRatio,
  loadLatestOfflineReadingPosition,
  restoreOfflineReadingScroll,
  saveOfflineReadingPosition,
} from "@/lib/offline/reading-position";
import { StructuredArticleSectionContent, getBlockTitle } from "./structured-article-section-content";

export interface MaterialNavigationItem {
  id: string;
  title: string;
  href: string;
}

export interface StructuredArticleReaderProps {
  article: PublicArticleReadModel;
  studentId?: string;
  course?: { id?: string; title: string } | null;
  mode?: MaterialReaderMode;
  pythonBrowserOnly?: boolean;
  backHref?: string;
  prevMaterial?: MaterialNavigationItem | null;
  nextMaterial?: MaterialNavigationItem | null;
  isTocOpen?: boolean;
  onToggleToc?: () => void;
  isMobileSheetOpen?: boolean;
  onToggleMobileSheet?: (open: boolean) => void;
  /** Isolated reader actions, used when private student services are unavailable. */
  adapter?: { onComplete: () => void; completed: boolean; ready: boolean };
}

export { StructuredArticleSectionContent } from "./structured-article-section-content";

export function StructuredArticleReader(props: StructuredArticleReaderProps) {
  const currentAccount = useQueryAccountCurrent(props.studentId ?? "");
  const offlineUserId = currentAccount && !props.adapter && isLearnerReaderMode(props.mode ?? "learner") ? props.studentId : undefined;
  useOfflineReadingVisit(offlineUserId, props.article.courseId, props.article.id, "article");
  if (props.studentId && !props.adapter && !currentAccount) return <MaterialReaderContentSkeleton />;
  return <StructuredArticleReaderContent key={JSON.stringify([props.studentId ?? "preview", props.article.id, props.article.version])} {...props} />;
}

function StructuredArticleReaderContent({
  article,
  studentId,
  course,
  mode = "learner",
  pythonBrowserOnly = false,
  backHref,
  prevMaterial,
  nextMaterial,
  isTocOpen: controlledTocOpen,
  onToggleToc: controlledToggleToc,
  isMobileSheetOpen: controlledMobileSheetOpen,
  onToggleMobileSheet: controlledToggleMobileSheet,
  adapter,
}: StructuredArticleReaderProps) {
  const t = useTranslations("studentCourse");
  const tSearch = useTranslations("search");
  const learnerMode = isLearnerReaderMode(mode);
  const isV4 = article.sections.some(section => section.blocks.some(block => block.parts?.length));
  const [revokedReading, setRevokedReading] = useState<typeof article>();
  const revokeReading = useCallback(() => setRevokedReading(article), [article]);
  const offlineReadingActions = useOfflineReadingActions({ userId: learnerMode && !adapter ? studentId : undefined, courseId: article.courseId, materialId: article.id, kind: "article", onRevoked: revokeReading });
  const [readingPosition, setReadingPosition] = useState(0);
  const [showSectionContext, setShowSectionContext] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);
  const [checkpointResults, setCheckpointResults] = useState<Record<string, boolean>>({});
  const searchParams = useSearchParams();
  const router = useRouter();

  // Active section resolution
  const requestedSlug = searchParams.get("section");
  const offlineReadingKey =
    studentId && learnerMode ? buildOfflineReadingKey(studentId, article.courseId, article.id) : null;

  // Capture the mount-time deep link for this material (article.id) before
  // scroll trackers write their own replaceState section values into the
  // live URL. Restoration logic reads this ref, not the live requestedSlug.
  // The offline restore is settled immediately when an explicit section was
  // requested, and unsuppressed when there is no offline restore to wait for.
  const initialRequestedSlugRef = useRef<string | null>(requestedSlug);
  const offlineRestoreSettledRef = useRef(Boolean(requestedSlug) || !offlineReadingKey);

  // Initialize from server-known inputs only, so the first client render
  // matches SSR. Any offline reading position is restored post-mount by the
  // loadLatestOfflineReadingPosition effect below, which defers to an
  // explicit ?section= request.
  const [activeSectionSlug, setActiveSectionSlug] = useState<string>(() => {
    if (requestedSlug) return requestedSlug;
    return article.progress?.lastSectionSlug || article.sections[0]?.slug || "";
  });
  const activeSectionSlugRef = useRef(activeSectionSlug);
  useEffect(() => {
    activeSectionSlugRef.current = activeSectionSlug;
  }, [activeSectionSlug]);

  const activeSection = useMemo(() => {
    return (
      resolveActiveSection(
        article.sections,
        activeSectionSlug || requestedSlug,
        article.progress?.lastSectionSlug,
      ) ??
      article.sections[0] ??
      null
    );
  }, [article.sections, activeSectionSlug, requestedSlug, article.progress?.lastSectionSlug]);

  // TOC sidebar & mobile sheet states
  const { isOpen: isTutorOpen } = useTutor();
  const [internalTocOpen, setInternalTocOpen] = useReaderToc(isTutorOpen);
  const [internalMobileSheetOpen, setInternalMobileSheetOpen] = useState(false);

  const isTocOpen = controlledTocOpen !== undefined ? controlledTocOpen : internalTocOpen;
  const isMobileSheetOpen =
    controlledMobileSheetOpen !== undefined ? controlledMobileSheetOpen : internalMobileSheetOpen;
  const setIsMobileSheetOpen = controlledToggleMobileSheet ?? setInternalMobileSheetOpen;

  const viewportMode = useViewportMode();
  const isMobile = viewportMode === "mobile";
  useHideMobileBottomNav(learnerMode);

  const mobileTopNavConfig = useMemo(() => {
    if (!learnerMode || !isMobile) return null;
    const fallbackCourseId = course?.id ?? article.courseId;
    const resolvedBackHref =
      backHref ??
      (fallbackCourseId
        ? `/courses/${encodeURIComponent(fallbackCourseId)}/material`
        : undefined);
    return {
      hideTopNav: true,
      title: article.title,
      backHref: resolvedBackHref,
      rightActions: (
        <MobileTopNavActionButton
          label={t("articleReader.openContents")}
          onClick={() => setIsMobileSheetOpen(true)}
        >
          <List className="size-4" aria-hidden="true" />
        </MobileTopNavActionButton>
      ),
    };
  }, [article.courseId, article.title, backHref, course?.id, isMobile, learnerMode, setIsMobileSheetOpen, t]);
  useMobileTopNav(mobileTopNavConfig);

  const [searchQuery, setSearchQuery] = useState("");
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchTriggerRef = useRef<HTMLButtonElement>(null);
  const [temporaryHighlight, setTemporaryHighlight] = useState<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (isMobileSearchOpen) {
      mobileSearchInputRef.current?.focus();
    }
  }, [isMobileSearchOpen]);

  useEffect(() => {
    if (!isMobile && isMobileSearchOpen) {
      setIsMobileSearchOpen(false);
    }
  }, [isMobile, isMobileSearchOpen]);

  const closeMobileSearch = useCallback((restoreFocus = false) => {
    setIsMobileSearchOpen(false);
    setSearchQuery("");
    if (restoreFocus) {
      requestAnimationFrame(() => mobileSearchTriggerRef.current?.focus());
    }
  }, []);

  // Focus mode state & refs
  const [isFocusMode, setIsFocusMode] = useState(false);
  const focusButtonRef = useRef<HTMLButtonElement | null>(null);
  const exitFocusButtonRef = useRef<HTMLButtonElement | null>(null);

  const enterFocusMode = useCallback(() => {
    setIsFocusMode(true);
    setTimeout(() => {
      exitFocusButtonRef.current?.focus();
    }, 50);
  }, []);

  const exitFocusMode = useCallback(() => {
    setIsFocusMode(false);
    setTimeout(() => {
      focusButtonRef.current?.focus();
    }, 50);
  }, []);

  useEffect(() => {
    if (!isFocusMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        exitFocusMode();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isFocusMode, exitFocusMode]);

  const { sectionProgressMap, contentContainerRef, completeRemaining, history, hydrated } = useArticleReadingProgress({
    article,
    studentId,
    courseId: course?.id,
    activeSection,
    enabled: learnerMode && !adapter,
  });

  // The finish button must render the same disabled state on the server and
  // during hydration. Adapter readiness and reading progress only become
  // client-known after mount, so keep the button disabled until then.
  const [readerMounted, setReaderMounted] = useState(false);
  useEffect(() => {
    setReaderMounted(true);
  }, []);

  const historyResume = useRef<string | null>(null);
  useEffect(() => {
    if (!hydrated || !history || requestedSlug || historyResume.current === article.id) return;
    historyResume.current = article.id;
    const active = article.sections.find(section => section.slug === activeSectionSlugRef.current);
    if (!active || !hasDisplayedSectionCompletion(sectionProgressMap[active.id], history.sections[active.id])) return;
    const outstanding = article.sections.find(section => !hasDisplayedSectionCompletion(sectionProgressMap[section.id], history.sections[section.id]));
    if (!outstanding) return;
    setActiveSectionSlug(outstanding.slug);
    window.requestAnimationFrame(() => {
      document.getElementById(`section-${outstanding.slug}`)?.scrollIntoView({ behavior: "auto", block: "start" });
    });
  }, [article.id, article.sections, history, hydrated, requestedSlug, sectionProgressMap]);

  // Zyra selection hooks & state
  const selectionAskEnabled = isZyraSelectionAskEnabled();
  const [inlineThreads, setInlineThreads] = useState<Record<string, { quote: InlineZyraQuote; request: InlineZyraRequest; open: boolean }>>({});
  const [pendingScrollTarget, setPendingScrollTarget] = useState<{ blockId: string; requestId: string } | null>(null);
  const [selectionContext, setSelectionContext] = useState<ZyraSelectionContext | null>(null);
  const [mobileAskContext, setMobileAskContext] = useState<ZyraSelectionContext | null>(null);
  const [mobileCustomInput, setMobileCustomInput] = useState("");
  const [selectionCoords, setSelectionCoords] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const [isSelectionToolbarOpen, setIsSelectionToolbarOpen] = useState(false);
  const [isMobileSelection, setIsMobileSelection] = useState(false);
  const selectionActionPressedRef = useRef(false);

  const validBlockIds = useMemo(
    () => new Set(article.sections.flatMap((section) => section.blocks.map((block) => block.id).filter(Boolean))),
    [article.sections],
  );

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767.98px), (pointer: coarse)");
    const update = () => setIsMobileSelection(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!pendingScrollTarget) return;
    const targetId = `inline-zyra-${article.id}-${pendingScrollTarget.blockId}`;
    let frame = requestAnimationFrame(() => {
      const el = document.getElementById(targetId);
      if (el) {
        const rect = el.getBoundingClientRect();
        const inView = rect.top >= 64 && rect.bottom <= window.innerHeight - 24;
        if (!inView) {
          el.scrollIntoView({ block: "center", behavior: prefersAppReducedMotion() ? "auto" : "smooth" });
        }
      }
      setPendingScrollTarget((current) => (current?.requestId === pendingScrollTarget.requestId ? null : current));
    });
    return () => cancelAnimationFrame(frame);
  }, [article.id, pendingScrollTarget]);

  useEffect(() => {
    if (!learnerMode || !selectionAskEnabled || !isMobileSelection || isTutorOpen) return;
    let frame = 0;
    const handleSelectionChange = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // A touch can collapse native selection before the button receives its click.
        if (selectionActionPressedRef.current) return;
        const selection = window.getSelection();
        const container = contentContainerRef.current;
        const selectionElement = selection?.anchorNode instanceof Element ? selection.anchorNode : selection?.anchorNode?.parentElement;
        const valid = selection && !selection.isCollapsed && !selectionElement?.closest('[data-inline-zyra], input, textarea, [role="textbox"], [contenteditable]:not([contenteditable="false"])') &&
          container?.contains(selection.anchorNode) && container.contains(selection.focusNode);
        const extracted = valid ? extractZyraSelection(selection, article.title) : null;
        const context = extracted && extracted.cleanText.length >= 2 ? extracted : null;
        setSelectionContext(context);
        setIsSelectionToolbarOpen(Boolean(context));
      });
    };
    document.addEventListener("selectionchange", handleSelectionChange);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("selectionchange", handleSelectionChange);
    };
  }, [learnerMode, selectionAskEnabled, isMobileSelection, isTutorOpen, article.title, contentContainerRef]);

  // Smooth scroll to section
  const navigateToSection = useCallback(
    (section: PublicSectionReadModel) => {
      setActiveSectionSlug(section.slug);
      setIsMobileSheetOpen(false);
      const el = document.getElementById(`section-${section.slug}`);
      if (el) {
        const reduceMotion = prefersAppReducedMotion();
        el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      }
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("section", section.slug);
        window.history.replaceState(null, "", url.toString());
      } catch {}
    },
    [setIsMobileSheetOpen],
  );

  const navigateToBlock = useCallback(
    (blockId: string) => {
      setIsMobileSheetOpen(false);
      const el = document.getElementById(`block-${blockId}`);
      if (el) {
        const reduceMotion = prefersAppReducedMotion();
        el.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
      }
    },
    [setIsMobileSheetOpen],
  );

  // Initial scroll effect if a specific section was opened via URL (or non-learner fallback)
  const initialScrolledRef = useRef(false);
  useEffect(() => {
    if (initialScrolledRef.current) return;
    // When offlineReadingKey is active and no explicit ?section= was requested
    // at mount, defer initial scroll to the offline reading position restore
    // effect below. The mount-time capture, not the live param, decides this,
    // since the scroll tracker can write a section param of its own.
    const initialRequestedSlug = initialRequestedSlugRef.current;
    if (!initialRequestedSlug && offlineReadingKey) return;
    const targetSlug = initialRequestedSlug || article.progress?.lastSectionSlug;
    if (targetSlug) {
      const el = document.getElementById(`section-${targetSlug}`);
      if (el) {
        initialScrolledRef.current = true;
        setTimeout(() => {
          el.scrollIntoView({ behavior: prefersAppReducedMotion() ? "auto" : "smooth", block: "start" });
        }, 80);
      }
    }
  }, [offlineReadingKey, article.progress?.lastSectionSlug]);

  // Restore saved reading position (localStorage + native offline store) before enabling persistence.
  // This post-mount effect is the only place the offline section slug is
  // applied, and it skips that slug when an explicit ?section= was requested.
  useEffect(() => {
    if (!offlineReadingKey) {
      offlineRestoreSettledRef.current = true;
      return;
    }
    // Suppress mount-time tracker writes until this restore settles, unless an
    // explicit deep link was present at mount, in which case there is no
    // offline position to protect.
    offlineRestoreSettledRef.current = Boolean(initialRequestedSlugRef.current);
    let cancelled = false;
    let restorationReady = false;
    let raf1 = 0;
    let raf2 = 0;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;

    const persist = () => {
      if (!restorationReady || typeof window === "undefined") return;
      const slug = activeSectionSlugRef.current || null;
      const sectionIndex = Math.max(
        0,
        article.sections.findIndex((s) => s.slug === slug),
      );
      const scrollY = Math.max(0, Math.round(window.scrollY || document.documentElement.scrollTop || 0));
      const scrollHeight = Math.max(
        document.documentElement.scrollHeight || 0,
        document.body.scrollHeight || 0,
      );
      saveOfflineReadingPosition({
        key: offlineReadingKey,
        sectionSlug: slug,
        sectionIndex,
        scrollY,
        scrollRatio: computeScrollRatio(scrollY, scrollHeight, window.innerHeight),
        scope: "document",
        updatedAt: Date.now(),
      });
    };

    void loadLatestOfflineReadingPosition(offlineReadingKey).then((saved) => {
      if (cancelled) return;
      // Decide from the mount-time capture. The live requestedSlug may by now
      // hold a section the mount-time tracker wrote into the URL itself.
      const hasInitialRequestedSection = Boolean(initialRequestedSlugRef.current);
      if (!hasInitialRequestedSection && saved) {
        if (saved.sectionSlug && article.sections.some((s) => s.slug === saved.sectionSlug)) {
          activeSectionSlugRef.current = saved.sectionSlug;
          setActiveSectionSlug(saved.sectionSlug);
        }
        initialScrolledRef.current = true;
        raf1 = window.requestAnimationFrame(() => {
          raf2 = window.requestAnimationFrame(() => {
            if (cancelled) return;
            restoreOfflineReadingScroll(saved, contentContainerRef.current);
            restorationReady = true;
            offlineRestoreSettledRef.current = true;
          });
        });
        return;
      }

      if (!hasInitialRequestedSection && !initialScrolledRef.current && article.progress?.lastSectionSlug) {
        const el = document.getElementById(`section-${article.progress.lastSectionSlug}`);
        if (el) {
          initialScrolledRef.current = true;
          fallbackTimer = setTimeout(() => {
            if (cancelled) return;
            el.scrollIntoView({ behavior: prefersAppReducedMotion() ? "auto" : "smooth", block: "start" });
            restorationReady = true;
            offlineRestoreSettledRef.current = true;
          }, 80);
          return;
        }
      }

      restorationReady = true;
    }).finally(() => {
      // The two async restore paths above settle the ref only after their
      // scroll has run. Every other outcome settles here, so the tracker
      // always activates once restoration finishes or fails.
      if (!raf1 && !fallbackTimer) offlineRestoreSettledRef.current = true;
    });

    const onScroll = () => {
      if (!restorationReady) return;
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(() => {
        scrollTimer = null;
        persist();
      }, 300);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") persist();
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", persist);
    return () => {
      cancelled = true;
      offlineRestoreSettledRef.current = true;
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (scrollTimer) clearTimeout(scrollTimer);
      if (restorationReady) persist();
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", persist);
    };
  }, [offlineReadingKey, article.sections, article.progress?.lastSectionSlug, contentContainerRef]);

  // Track the section at the reading line, including inside very tall sections.
  useEffect(() => {
    const sections = article.sections.map(section => document.getElementById(`section-${section.slug}`)).filter((element): element is HTMLElement => Boolean(element));
    if (!sections.length) return;
    let frame = 0;
    const update = () => {
      // Until the offline restore settles, answering from the mount-time
      // position at the top would write the first section into the URL and
      // defeat that restore.
      if (!offlineRestoreSettledRef.current) return;
      setReadingPosition(Math.round(computeScrollRatio(window.scrollY, document.documentElement.scrollHeight, window.innerHeight) * 100));
      let current = sections[0];
      for (const section of sections) {
        // Allow two pixels of rounding around the 64px section scroll margin.
        if (section.getBoundingClientRect().top <= 66) current = section;
        else break;
      }
      if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) current = sections[sections.length - 1];
      const headerBottom = headerRef.current?.getBoundingClientRect().bottom ?? 52;
      const heading = current.querySelector("h2");
      setShowSectionContext(Boolean(heading && heading.getBoundingClientRect().bottom <= headerBottom));
      const slug = current.dataset.sectionSlug;
      if (!slug || slug === activeSectionSlugRef.current) return;
      activeSectionSlugRef.current = slug;
      setActiveSectionSlug(slug);
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("section", slug);
        window.history.replaceState(null, "", url.toString());
      } catch {}
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); };
    window.addEventListener("scroll", schedule, { passive: true, capture: true });
    window.addEventListener("resize", schedule);
    const observer = new ResizeObserver(schedule);
    sections.forEach(section => observer.observe(section));
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
    };
  }, [article.sections]);

  const openSearchResult = useCallback(
    (section: PublicSectionReadModel, query: string, blockId?: string, elementId?: string) => {
      navigateToSection(section);
      if (elementId) {
        setTimeout(() => document.getElementById(elementId)?.scrollIntoView({ behavior: "auto", block: "start" }), 150);
      } else if (blockId) {
        setTimeout(() => navigateToBlock(blockId), 150);
      }
      setTemporaryHighlight(query);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = setTimeout(() => setTemporaryHighlight(null), 3000);
    },
    [navigateToSection, navigateToBlock],
  );

  useEffect(() => () => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
  }, []);

  // Selection listener for selection-to-Zyra toolbar using mouseup and keyup
  useEffect(() => {
    if (!learnerMode || !selectionAskEnabled || isMobileSelection) return;

    const handleMouseUp = (e: MouseEvent) => {
      // If clicking inside the popover itself, do not recalculate or close
      const target = e.target as HTMLElement | null;
      if (
        target?.closest('[data-slot="popover-content"]') ||
        target?.closest('[data-slot="zyra-selection-anchor"]')
      ) {
        return;
      }

      // Defer slightly so browser finalizes the range selection
      requestAnimationFrame(() => {
        const selection = window.getSelection();
        if (!selection || selection.isCollapsed) return;

        const rawText = selection.toString().trim();
        if (!rawText || rawText.length < 2) return;

        const anchorNode = selection.anchorNode;
        if (!anchorNode || !contentContainerRef.current?.contains(anchorNode) || !contentContainerRef.current.contains(selection.focusNode)) {
          return;
        }
        const selectedElement = anchorNode instanceof Element ? anchorNode : anchorNode.parentElement;
        if (selectedElement?.closest('[data-inline-zyra], input, textarea, [role="textbox"], [contenteditable]:not([contenteditable="false"])')) return;

        const extracted = extractZyraSelection(selection, article.title);
        if (!extracted || extracted.cleanText.length < 2) return;

        try {
          const range = selection.getRangeAt(0);
          const rect = range.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            setSelectionCoords({
              top: rect.top,
              left: rect.left,
              width: rect.width,
              height: rect.height,
            });
            setSelectionContext(extracted);
            setIsSelectionToolbarOpen(true);
          }
        } catch {
          // Safe fallback
        }
      });
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift" || e.key.startsWith("Arrow")) {
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed) {
          const fakeEvent = new MouseEvent("mouseup");
          handleMouseUp(fakeEvent);
        }
      }
    };

    const container = contentContainerRef.current;
    if (container) {
      container.addEventListener("mouseup", handleMouseUp);
      container.addEventListener("keyup", handleKeyUp);
    }

    return () => {
      if (container) {
        container.removeEventListener("mouseup", handleMouseUp);
        container.removeEventListener("keyup", handleKeyUp);
      }
    };
  }, [learnerMode, selectionAskEnabled, article.title, isMobileSelection, contentContainerRef]);

  const handleToolbarOpenChange = (open: boolean) => {
    setIsSelectionToolbarOpen(open);
    if (!open) {
      setSelectionCoords(null);
      setSelectionContext(null);
    }
  };

  const handleAskZyra = (intent: string, customQuestion?: string, overrideContext?: ZyraSelectionContext | null) => {
    const currentContext = overrideContext ?? selectionContext;
    if (!learnerMode || !currentContext) return;

    // Close the toolbar popover / mobile sheet and clear selection
    handleToolbarOpenChange(false);
    setMobileAskContext(null);
    setMobileCustomInput("");
    window.getSelection()?.removeAllRanges();

    const sectionTitle = currentContext.sectionTitle || activeSection?.title || "";
    let questionText = customQuestion?.trim();
    if (!questionText && intent !== "ask") {
      if (intent === "example") {
        questionText = t("articleReader.zyraPrompts.example");
      } else if (intent === "step_by_step") {
        questionText = t("articleReader.zyraPrompts.stepByStep");
      } else if (intent === "rationale") {
        questionText = t("articleReader.zyraPrompts.rationale");
      } else if (intent === "intuition") {
        questionText = t("articleReader.zyraPrompts.intuition");
      } else if (intent === "define") {
        questionText = t("articleReader.zyraPrompts.define");
      } else if (intent === "simplify") {
        questionText = t("inlineZyra.paraphrasePrompt");
      } else if (intent === "visualize") {
        questionText = t("inlineZyra.visualizePrompt");
      } else {
        questionText = t("inlineZyra.explainPrompt");
      }
    }

    const quotedContext: InlineZyraQuote = {
      chapterTitle: article.title,
      sectionTitle,
      snippet: currentContext.cleanText,
      blockType: currentContext.blockType,
      surroundingText: currentContext.surroundingText,
      intent,
    };
    const resolvedBlockId =
      (currentContext.blockId && validBlockIds.has(currentContext.blockId) ? currentContext.blockId : undefined) ||
      activeSection?.blocks[0]?.id ||
      article.sections.find((section) => section.blocks.length > 0)?.blocks[0]?.id;
    if (!resolvedBlockId) return;
    const requestId = createInlineUuid();
    setInlineThreads(previous => ({ ...previous, [resolvedBlockId]: {
      quote: quotedContext,
      open: true,
      request: { id: requestId, ...(questionText ? { question: questionText } : {}), quote: quotedContext },
    } }));
    setPendingScrollTarget({ blockId: resolvedBlockId, requestId });
  };

  // Compute live search matches
  const searchResults = useMemo(() => {
    return searchArticleContent(article.sections, searchQuery);
  }, [article.sections, searchQuery]);

  // Overall reading progress calculation
  const totalSections = article.sections.length || 1;
  const completedCount = useMemo(() => {
    if (adapter?.completed) return article.sections.length;
    return article.sections.filter((s) => {
      const p = sectionProgressMap[s.id];
      return hasDisplayedSectionCompletion(p, history?.sections[s.id]);
    }).length;
  }, [article.sections, sectionProgressMap, history, adapter?.completed]);

  const overallPercent = Math.min(100, Math.round((completedCount / totalSections) * 100));

  const finishArticleDisabled = adapter
    ? !readerMounted || !adapter.ready || adapter.completed
    : !readerMounted || !hydrated || overallPercent >= 100;

  const handleFinishArticle = () => {
    if (adapter) {
      if (adapter.ready) adapter.onComplete();
      return;
    }
    completeRemaining();
  };

  const handleNextMaterial = () => {
    if (!history) completeRemaining();
    if (nextMaterial?.href) {
      router.push(nextMaterial.href);
    }
  };

  const handlePrevMaterial = () => {
    if (!history) completeRemaining();
    if (prevMaterial?.href) {
      router.push(prevMaterial.href);
    }
  };

  const courseTitle = course?.title || t("articleReader.courseMaterial");
  const headerTitle =
    showSectionContext && activeSection
      ? `${activeSection.sectionNumber.padStart(2, "0")} ${formatReaderTocTitle(activeSection.title)}`
      : article.title || courseTitle;

  const tocSearch = (
    <SearchBar
      collapsible
      size="sm"
      type="search"
      aria-label={t("articleReader.searchArticle")}
      placeholder={t("articleReader.searchArticle")}
      value={searchQuery}
      onSearch={setSearchQuery}
      containerClassName="min-w-0 flex-1"
    />
  );

  const renderTocContent = () => (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* List items: Search results or TOC list */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        {searchQuery.trim().length >= 2 ? (
          <div>
            <p className="px-2 py-1 text-body-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {t("articleReader.searchResults", { count: searchResults.length })}
            </p>
            {searchResults.length === 0 ? (
              <p className="text-body-xs text-muted-foreground px-2 py-3 text-center">
                {t("articleReader.noSearchResults", { query: searchQuery })}
              </p>
            ) : (
              <div className="space-y-1.5 mt-1">
                {searchResults.map((res, idx) => {
                  const targetSec = article.sections.find((s) => s.id === res.sectionId);
                  const isCurrent = activeSection?.id === res.sectionId;
                  const resultTitle = formatReaderTocTitle(res.sectionTitle);
                  return (
                    <button
                      key={`${res.sectionId}-${idx}`}
                      type="button"
                      onClick={() => targetSec && openSearchResult(targetSec, searchQuery, undefined, res.elementId)}
                      className={cn(
                        "w-full text-left p-2.5 rounded-lg border transition-colors text-body-xs",
                        isCurrent
                          ? "border-primary/40 bg-primary/10 text-primary font-medium"
                          : "border-border/60 hover:bg-muted/60 text-foreground",
                      )}
                    >
                      {canUseMiddleTruncate(resultTitle) ? (
                        <MiddleTruncate as="p" text={resultTitle} className="font-semibold normal-case" />
                      ) : (
                        <p className="font-semibold line-clamp-1" title={resultTitle}>
                          <MathText className="normal-case">{resultTitle}</MathText>
                        </p>
                      )}
                      <p className="mt-0.5 line-clamp-2 text-body-xs font-normal text-muted-foreground">
                        {res.snippet}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div>
            <div className="mb-1 flex items-center justify-end px-2 py-1">
              <span className="text-body-xs font-semibold text-muted-foreground">
                {t("articleReader.sectionsComplete", { completed: completedCount, total: totalSections })}
              </span>
            </div>

            <div className="space-y-1">
              {article.sections.map((section) => {
                const isCurrent = activeSectionSlug === section.slug;
                const prog = sectionProgressMap[section.id];
                const isDone = adapter ? adapter.completed : hasDisplayedSectionCompletion(prog,history?.sections[section.id]);
                const checks = section.blocks.filter(block => block.formativeCheck);
                const checkpointsDone = checks.length > 0 && checks.every(block => checkpointResults[block.id]);
                const subheadings = section.blocks.filter(block => block.blockType === "worked_example" || block.formativeCheck || block.parts?.some(part => part.kind === "worked_example" || part.kind === "coding_exercise")).map(block => ({ block, title: getBlockTitle(block, section.title, t) })).filter(item => item.title);

                return (
                  <div key={section.id} className={cn("space-y-0.5", section.parentSectionId && "ml-4 border-l border-border/60 pl-2")}>
                    <button
                      type="button"
                      onClick={() => navigateToSection(section)}
                      aria-current={isCurrent ? "location" : undefined}
                      className={cn(
                        "w-full text-left border-l-2 border-transparent px-2.5 py-2 transition-colors flex items-start gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                        isCurrent
                          ? "bg-primary/10 text-primary border-primary"
                          : "hover:bg-muted/60 text-foreground",
                      )}
                    >
                      <TooltipProvider><Tooltip><TooltipTrigger asChild><span aria-label={t("articleReader.readingCompletion")} className="mt-0.5 shrink-0">
                        {isDone ? (
                          <CheckCircle2 className="size-4 text-status-success" />
                        ) : isCurrent ? (
                          <Circle className="size-4 text-primary fill-primary/20" />
                        ) : (
                          <Circle className="size-4 text-muted-foreground/50" />
                        )}
                      </span></TooltipTrigger><TooltipContent>{t("articleReader.readingCompletion")}</TooltipContent></Tooltip></TooltipProvider>
                      <div className="min-w-0 flex-1 py-0.5">
                        <p className="text-body-sm font-semibold break-words leading-snug">
                          <span className="mr-2 font-mono text-body-xs text-muted-foreground">{section.sectionNumber.padStart(2, "0")}</span><MathText className="normal-case">{formatReaderTocTitle(section.title)}</MathText>
                        </p>
                      </div>
                      {checks.length > 0 ? <TooltipProvider><Tooltip><TooltipTrigger asChild><span aria-label={checkpointsDone ? t("articleReader.checkpointDone") : t("articleReader.checkpointPending")} className={cn("mt-1.5 size-2 shrink-0 rounded-full", checkpointsDone ? "bg-status-success" : "bg-muted-foreground/40")} /></TooltipTrigger><TooltipContent>{checkpointsDone ? t("articleReader.checkpointDone") : t("articleReader.checkpointPending")}</TooltipContent></Tooltip></TooltipProvider> : null}
                    </button>

                    {/* Subheadings / Key blocks expanded only for active section */}
                    {isCurrent && subheadings.length > 0 ? (
                      <div className="ml-6 pl-2.5 border-l border-primary/25 space-y-0.5 py-1">
                        {subheadings.map(({ block: b, title }) => (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => navigateToBlock(b.id)}
                              className="block w-full break-words py-1 text-left text-body-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            >
                              <MathText className="normal-case">{title}</MathText>
                            </button>
                          ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (revokedReading === article) return null;

  return (
    <ArticleCodingProvider value={{ courseId: article.courseId, articleId: article.id, articleVersion: article.version, enabled: learnerMode && !adapter, browserOnly: pythonBrowserOnly }}>
    <InteractiveDocumentArticle value={learnerMode && !adapter ? { courseId: article.courseId, articleId: article.id, articleVersion: article.version } : null}>
    <div className="min-h-svh w-full min-w-0 flex-1 bg-background text-foreground flex flex-col">
      {/* Sticky Reader Header / Focus Header - only rendered in learner mode */}
      {learnerMode &&
        (isFocusMode ? (
          <header ref={headerRef} className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-sm">
            <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-3 px-4 py-2 sm:px-8 lg:px-10">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="rounded-md bg-primary/10 px-2 py-0.5 text-body-2xs font-semibold text-primary uppercase tracking-wider shrink-0">
                  {t(isV4 ? "articleReader.readingFocus" : "articleReader.focusMode")}
                </span>
                {canUseMiddleTruncate(headerTitle) ? (
                  <MiddleTruncate
                    as="h1"
                    text={headerTitle}
                    className="text-body-sm font-bold text-foreground font-heading leading-tight normal-case"
                  />
                ) : (
                  <h1 className="text-body-sm font-bold text-foreground truncate font-heading leading-tight" title={headerTitle}>
                    <MathText className="normal-case">{headerTitle}</MathText>
                  </h1>
                )}
              </div>
              <Button
                ref={exitFocusButtonRef}
                variant="outline"
                size="sm"
                onClick={exitFocusMode}
                className="gap-1.5 text-body-xs font-semibold shrink-0"
                aria-label={t("articleReader.exitFocusMode")}
              >
                <Minimize2 className="size-3.5" />
                <span className="hidden sm:inline">{t("articleReader.exitFocus")}</span>
                <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-body-2xs font-mono text-muted-foreground">
                  Esc
                </kbd>
              </Button>
            </div>
            <div className="h-0.5 bg-border/40" role="progressbar" aria-label={t("articleReader.readingPosition")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={readingPosition}><div className="h-full w-full origin-left bg-primary" style={{ transform: `scaleX(${readingPosition / 100})` }} /></div>
          </header>
        ) : (
          <header ref={headerRef} className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-sm">
            {isMobileSearchOpen && isMobile ? (
              <div className="md:hidden">
                <div className="mx-auto flex w-full max-w-6xl items-center gap-1.5 px-3 py-1.5 sm:px-6">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => closeMobileSearch(true)}
                    className="shrink-0 rounded-lg text-muted-foreground hover:text-foreground"
                    aria-label={tSearch("closeSearch")}
                  >
                    <ChevronLeft className="size-4" aria-hidden />
                  </Button>
                  <SearchBar
                    ref={mobileSearchInputRef}
                    expandable={false}
                    mobileTopNav={false}
                    size="sm"
                    variant="bordered"
                    value={searchQuery}
                    onSearch={setSearchQuery}
                    onClear={() => setSearchQuery("")}
                    onKeyDown={(event) => {
                      if (event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        event.stopPropagation();
                        closeMobileSearch(true);
                      }
                    }}
                    aria-label={t("articleReader.searchArticle")}
                    placeholder={t("articleReader.searchArticle")}
                    containerClassName="min-w-0 flex-1"
                  />
                </div>
                {searchQuery.trim().length >= 2 ? (
                  <div className="max-h-[55dvh] overflow-y-auto border-t border-border/60 bg-background px-4 py-2 shadow-sm">
                    <p className="px-1 py-1 text-body-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {t("articleReader.searchResults", { count: searchResults.length })}
                    </p>
                    {searchResults.length === 0 ? (
                      <p className="px-1 py-3 text-center text-body-xs text-muted-foreground">
                        {t("articleReader.noSearchResults", { query: searchQuery })}
                      </p>
                    ) : (
                      <div className="mt-1 space-y-1.5">
                        {searchResults.map((res, idx) => {
                          const targetSec = article.sections.find((s) => s.id === res.sectionId);
                          const isCurrent = activeSection?.id === res.sectionId;
                          const resultTitle = formatReaderTocTitle(res.sectionTitle);
                          return (
                            <button
                              key={`${res.sectionId}-${idx}`}
                              type="button"
                              onClick={() => {
                                if (!targetSec) return;
                                openSearchResult(targetSec, searchQuery, undefined, res.elementId);
                                closeMobileSearch(false);
                              }}
                              className={cn(
                                "w-full rounded-lg border p-2.5 text-left text-body-xs transition-colors",
                                isCurrent
                                  ? "border-primary/40 bg-primary/10 font-medium text-primary"
                                  : "border-border/60 text-foreground hover:bg-muted/60",
                              )}
                            >
                              {canUseMiddleTruncate(resultTitle) ? (
                                <MiddleTruncate as="p" text={resultTitle} className="font-semibold normal-case" />
                              ) : (
                                <p className="line-clamp-1 font-semibold" title={resultTitle}>
                                  <MathText className="normal-case">{resultTitle}</MathText>
                                </p>
                              )}
                              <p className="mt-0.5 line-clamp-2 text-body-xs font-normal text-muted-foreground">
                                {res.snippet}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : (
            <TooltipProvider delayDuration={150}>
              <div className="reader-header-row flex w-full items-center justify-between gap-3 py-2" data-reader-toc-open={isTocOpen || undefined}>
                {/* Left: Chapter Title or Sticky Section Context */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="min-w-0">
                    {canUseMiddleTruncate(headerTitle) ? (
                      <MiddleTruncate
                        as="h1"
                        text={headerTitle}
                        className="text-body-sm font-bold text-foreground font-heading leading-tight normal-case"
                      />
                    ) : (
                      <h1 className="text-body-sm font-bold text-foreground truncate font-heading leading-tight" title={headerTitle}>
                        <MathText className="normal-case">{headerTitle}</MathText>
                      </h1>
                    )}
                  </div>
                </div>

                {/* Right: Progress + Action controls */}
                <div className="flex items-center gap-2 shrink-0">
                  {learnerMode && !adapter && <OfflineReadingActions {...offlineReadingActions} />}
                  <ShareLinkButton
                    title={article.title}
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground hover:text-foreground rounded-lg"
                  />

                  {/* Mobile inline Search Trigger */}
                  <Button
                    ref={mobileSearchTriggerRef}
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setIsMobileSearchOpen(true)}
                    className="md:hidden text-muted-foreground hover:text-foreground rounded-lg"
                    aria-label={t("articleReader.searchArticle")}
                    aria-expanded={false}
                  >
                    <Search className="size-4" aria-hidden />
                  </Button>

                  <ZyraLauncher variant="reader-header" />

                  {/* Focus Mode Trigger (desktop only, icon with tooltip) */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        ref={focusButtonRef}
                        variant="ghost"
                        size="icon-sm"
                        onClick={enterFocusMode}
                        className="hidden md:inline-flex text-muted-foreground hover:text-foreground rounded-lg"
                        aria-label={t(isV4 ? "articleReader.readingFocus" : "articleReader.enterFocusMode")}
                      >
                        <Maximize2 className="size-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      <span>{t(isV4 ? "articleReader.readingFocus" : "articleReader.focusMode")}</span>
                    </TooltipContent>
                  </Tooltip>

                  {/* Mobile Sheet Trigger (fallback when not using MobileTopNavbar) */}
                  <>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setIsMobileSheetOpen(true)}
                      className="md:hidden text-muted-foreground hover:text-foreground rounded-lg"
                      aria-label={t("articleReader.openContents")}
                    >
                      <Menu className="size-4" />
                    </Button>
                  </>

                  {/* Desktop TOC Toggle (icon only with tooltip) */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        onClick={controlledToggleToc ?? (() => setInternalTocOpen(!internalTocOpen))}
                        className={cn(
                          "hidden md:flex rounded-lg transition-colors",
                          isTocOpen
                            ? "text-primary bg-primary/10 hover:bg-primary/15"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                        aria-label={isTocOpen ? t("articleReader.hideContents") : t("articleReader.openContents")}
                      >
                        {isTocOpen ? (
                          <PanelRightClose className="size-4" />
                        ) : (
                          <PanelRight className="size-4" />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" align="end">
                      <span>{isTocOpen ? t("articleReader.hideContents") : t("articleReader.openContents")}</span>
                    </TooltipContent>
                  </Tooltip>
                </div>
              </div>
            </TooltipProvider>
            )}

            {/* Bottom progress track */}
            <div className="w-full h-0.5 bg-border/40" role="progressbar" aria-label={t("articleReader.readingPosition")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={readingPosition}>
              <div
                className="h-full w-full origin-left bg-primary transition-transform duration-300 ease-[var(--ease-out)] motion-reduce:transition-none"
                style={{ transform: `scaleX(${readingPosition / 100})` }}
              />
            </div>
          </header>
        ))}

      {/* Mobile Sheet for TOC & Search */}
      <Sheet open={isMobileSheetOpen} onOpenChange={setIsMobileSheetOpen}>
        <SheetContent
          side={isMobile ? "bottom" : "right"}
          className={
            isMobile
              ? "max-h-[80dvh] rounded-t-2xl gap-0 pb-[env(safe-area-inset-bottom)]"
              : "gap-0"
          }
          aria-describedby={undefined}
        >
          <SheetHeader className="group/toc min-h-14 flex-row items-center gap-2 border-b border-border/80 py-2 pl-3 pr-14">
            <SheetTitle className="min-w-0 flex-1 text-body-sm group-has-[[data-search-expanded=true]]/toc:sr-only">{t("articleReader.thisChapter")}</SheetTitle>
            {tocSearch}
          </SheetHeader>
          {renderTocContent()}
        </SheetContent>
      </Sheet>

      {/* Main Layout Body */}
      <div className="flex w-full flex-1">
        {/* Main reading content */}
        <main className="min-w-0 flex-1 pt-3.5 pb-28 sm:pt-6 sm:pb-32">
          {article.sections.length > 0 ? (
            <div
              ref={contentContainerRef}
              id="article-reading-content"
              className={cn(
                "article-editorial mx-auto w-full max-w-4xl px-4 sm:px-8 lg:px-10",
                isV4 && isFocusMode && String.raw`[&_[data-article-exercise]]:hidden [&_[data-part-kind=coding\_exercise]]:hidden`,
                temporaryHighlight && "ring-2 ring-status-warning/60 ring-offset-4 ring-offset-background",
              )}
            >
              {temporaryHighlight ? (
                <div role="status" className="mb-4 rounded-lg border border-status-warning/40 bg-status-warning/10 px-4 py-3 text-body-sm text-foreground">
                  {t.rich("articleReader.searchHighlight", {
                    query: temporaryHighlight,
                    term: (chunks) => <span className="font-semibold">{chunks}</span>,
                  })}
                </div>
              ) : null}

              {history && <aside className="mb-6 rounded-lg border border-border px-4 py-3 text-body-sm text-muted-foreground" aria-label={t("articleReader.previousEditionTitle")}>
                <p className="font-medium text-foreground">{t("articleReader.previousEditionTitle")}</p>
                <p>{t("articleReader.previousEditionSummary", { count: history.completedSections, unchanged: history.unchangedCompletedSections })}</p>
                {history.retiredSections?.length ? <details className="mt-2">
                  <summary>{t("articleReader.previousEditionRetired")}</summary>
                  <ul className="list-disc pl-5">{history.retiredSections.map(row=><li key={row.key}>{row.title} ({row.maxReadPercent}%)</li>)}</ul>
                </details> : null}
              </aside>}
              {article.sections.map((sec, sectionIndex) => {
                const earlier = history?.sections[sec.id];
                const isSecDone = hasDisplayedSectionCompletion(sectionProgressMap[sec.id], earlier);
                const deferOffscreenLayout = sectionIndex >= 2 && sec.slug !== activeSectionSlug;
                return (
                  <article
                    key={sec.id}
                    id={`section-${sec.slug}`}
                    data-section-slug={sec.slug}
                    className={cn(
                      "scroll-mt-16 space-y-3.5 sm:space-y-6 [&+article]:mt-7 [&+article]:border-t [&+article]:border-border/40 [&+article]:pt-4 md:[&+article]:mt-14 md:[&+article]:pt-5",
                      deferOffscreenLayout && "[content-visibility:auto] [contain-intrinsic-size:auto_480px] print:[content-visibility:visible] print:[contain-intrinsic-size:none]",
                    )}
                  >
                    {earlier?.completed && <p className="text-body-sm text-muted-foreground">
                      {t(earlier.relation === "unchanged" ? "articleReader.previousEditionUnchanged" : "articleReader.previousEditionChanged")}
                    </p>}
                    <StructuredArticleSectionContent
                      section={sec}
                      articleId={article.id}
                      articleVersion={article.version}
                      completed={adapter ? adapter.completed : isSecDone}
                      interactiveChecks
                      collapsedChecks={isV4}
                      renderBlockAfter={learnerMode && selectionAskEnabled ? (blockId) => {
                        const thread = inlineThreads[blockId];
                        return thread ? <div id={`inline-zyra-${article.id}-${blockId}`} hidden={!thread.open} className="scroll-mt-20 py-2">
                          <InlineZyraConversation
                            courseId={article.courseId}
                            scopeKey={JSON.stringify([studentId ?? "preview", article.id, article.version, blockId])}
                            quote={thread.quote}
                            initialRequest={thread.request}
                            open={thread.open}
                            onOpenChange={open => {
                              setInlineThreads(previous => previous[blockId] ? { ...previous, [blockId]: { ...previous[blockId], open } } : previous);
                            }}
                            presets={[
                              { id: "explain", label: t("inlineZyra.explain"), question: t("inlineZyra.explainPrompt") },
                              { id: "steps", label: t("selectionToolbar.steps"), question: t("selectionToolbar.stepsPrompt") },
                              { id: "visual", label: t("inlineZyra.visualize"), question: t("inlineZyra.visualizePrompt") },
                              { id: "paraphrase", label: t("inlineZyra.paraphrase"), question: t("inlineZyra.paraphrasePrompt") },
                            ]}
                            onClose={() => {
                              setInlineThreads(previous => previous[blockId] ? { ...previous, [blockId]: { ...previous[blockId], open: false } } : previous);
                              const block = document.getElementById(`block-${blockId}`);
                              if (block) { block.tabIndex = -1; block.focus({ preventScroll: true }); }
                            }}
                          />
                        </div> : null;
                      } : undefined}
                      onCheckpointChange={(blockId, correct) => setCheckpointResults(previous => ({ ...previous, [blockId]: correct }))}
                    />
                  </article>
                );
              })}

              {/* End of chapter card */}
              <div className="mt-(--reading-section-gap) rounded-xl border border-border bg-card p-(--panel-padding) sm:p-(--section-gap) text-center space-y-(--related-gap) shadow-sm">
                <div className="mx-auto flex size-12 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Award className="size-6" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-heading text-h5 font-bold text-foreground">
                    {t((adapter ? adapter.completed : overallPercent >= 100) ? "articleReader.chapterComplete" : "articleReader.chapterEnd")}
                  </h2>
                  {nextMaterial && (
                    <p className="text-body-xs text-muted-foreground pt-1">
                      {t("articleReader.nextMaterialLabel")} <span className="font-semibold text-foreground"><MathText className="normal-case">{nextMaterial.title}</MathText></span>
                    </p>
                  )}
                </div>
                <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                  {prevMaterial && (
                    <Button
                      variant="outline"
                      size="default"
                      onClick={handlePrevMaterial}
                      className="rounded-lg font-semibold gap-1.5"
                    >
                      <ChevronLeft className="size-4" />
                      <span>{t("articleReader.previousMaterial")}</span>
                    </Button>
                  )}

                  {nextMaterial ? (
                    <Button
                      variant="default"
                      size="default"
                      onClick={handleNextMaterial}
                      className="rounded-lg bg-primary hover:bg-primary/95 text-primary-foreground font-semibold gap-1.5"
                    >
                      <span>{t("articleReader.nextMaterial")}: <MathText>{nextMaterial.title}</MathText></span>
                      <ChevronRight className="size-4" />
                    </Button>
                  ) : (
                    <Button
                      variant={learnerMode && (backHref || course?.id) ? "outline" : "default"}
                      size="default"
                      onClick={handleFinishArticle}
                      disabled={finishArticleDisabled}
                      className="rounded-lg font-semibold gap-1.5"
                    >
                      <CheckCircle2 className="size-4" />
                      <span>{t((adapter ? adapter.completed : overallPercent >= 100) ? "articleReader.readComplete" : "articleReader.markComplete")}</span>
                    </Button>
                  )}
                  {!nextMaterial && learnerMode && (backHref || course?.id) ? (
                    <Button variant="default" asChild><a href={backHref || `/courses/${course!.id}/material`}>{t("articleReader.browseMaterials")}<ChevronRight className="size-4" /></a></Button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : (
            <div className="max-w-[68ch] mx-auto text-center px-4 py-16 space-y-4">
              <BookOpen className="size-12 text-muted-foreground mx-auto" />
              <h2 className="text-body-lg font-bold">{t("articleReader.noSectionContent")}</h2>
              <p className="text-body-sm text-muted-foreground">
                {t("articleReader.noPublishedSections")}
              </p>
            </div>
          )}
        </main>

        {/* Desktop Collapsible Table of Contents */}
        {!isFocusMode && isTocOpen && !isMobile && (
          <aside className="hidden md:flex flex-col w-64 lg:w-68 shrink-0 border-l border-border/60 h-[calc(100svh-49px)] sticky top-[49px] overflow-hidden">
            <div className="group/toc flex items-center gap-2 border-b border-border/60 px-3 py-1.5">
              <h2 className="min-w-0 flex-1 text-body-sm font-semibold group-has-[[data-search-expanded=true]]/toc:sr-only">{t("articleReader.thisChapter")}</h2>
              {tocSearch}
            </div>
            {renderTocContent()}
          </aside>
        )}
      </div>

      {/* Mobile docked Prev / Next / Complete action bar */}
      {learnerMode && isMobile && !isFocusMode && article.sections.length > 0 && (
        <nav
          aria-label={t("articleReader.thisChapter")}
          className="sticky bottom-0 z-20 flex items-center justify-between gap-2 border-t border-border/80 bg-background/95 px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden"
        >
          {prevMaterial ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handlePrevMaterial}
              className="min-h-10 gap-1 rounded-lg text-body-sm font-semibold"
            >
              <ChevronLeft className="size-4" aria-hidden />
              <span>{t("articleReader.previousMaterial")}</span>
            </Button>
          ) : (
            <span />
          )}

          {nextMaterial ? (
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={handleNextMaterial}
              className="min-h-10 gap-1 rounded-lg text-body-sm font-semibold"
            >
              <span>{t("articleReader.nextMaterial")}</span>
              <ChevronRight className="size-4" aria-hidden />
            </Button>
          ) : (
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={handleFinishArticle}
              disabled={finishArticleDisabled}
              className="min-h-10 gap-1.5 rounded-lg text-body-sm font-semibold"
            >
              <CheckCircle2 className="size-4" aria-hidden />
              <span>{t("articleReader.readComplete")}</span>
            </Button>
          )}
        </nav>
      )}

      {/* Selection actions open the conversation beside the source block. */}
      {learnerMode && selectionAskEnabled && isMobileSelection && !isTutorOpen && isSelectionToolbarOpen && selectionContext && !mobileAskContext && (
        <div
          data-slot="zyra-mobile-selection"
          className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center justify-between gap-2 rounded-full border border-border bg-card/95 px-3 py-2 shadow-lg backdrop-blur-sm"
        >
          <button
            type="button"
            className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left text-body-xs font-semibold text-foreground"
            onPointerDown={(event) => {
              selectionActionPressedRef.current = true;
              event.preventDefault();
            }}
            onPointerCancel={() => { selectionActionPressedRef.current = false; }}
            onPointerUp={() => {
              setTimeout(() => { selectionActionPressedRef.current = false; }, 0);
            }}
            onClick={() => {
              selectionActionPressedRef.current = false;
              setMobileAskContext(selectionContext);
              handleToolbarOpenChange(false);
            }}
          >
            <MessageSquareText className="size-4 shrink-0 text-brand-primary" aria-hidden />
            <span className="shrink-0 text-brand-primary">{t("selectionToolbar.askZyra")}</span>
            <span className="truncate font-normal text-muted-foreground">
              {selectionContext.cleanText}
            </span>
          </button>
          <SdkButton type="button" variant="ghost" size="icon-lg" className="size-8 shrink-0 rounded-full text-muted-foreground hover:text-foreground"
            aria-label={t("articleReader.closeAskZyra")} title={t("articleReader.close")}
            onClick={() => handleToolbarOpenChange(false)}>
            <X className="size-3.5" aria-hidden />
          </SdkButton>
        </div>
      )}
      {learnerMode && selectionAskEnabled && (
        <Sheet
          open={Boolean(mobileAskContext)}
          onOpenChange={(open) => {
            if (!open) {
              setMobileAskContext(null);
              setMobileCustomInput("");
            }
          }}
        >
          <SheetContent
            side="bottom"
            closeLabel={t("articleReader.closeAskZyra")}
            className="mx-auto w-full max-w-lg overflow-y-auto rounded-t-2xl border-border bg-card px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 text-foreground"
          >
            {mobileAskContext && (() => {
              const shortSelection = mobileAskContext.wordCount <= 4 && !mobileAskContext.hasMath;
              const mobilePresets = [
                {
                  intent: shortSelection ? "define" : "clarify",
                  label: t(shortSelection ? "selectionToolbar.define" : "inlineZyra.explain"),
                  icon: BookOpen,
                  question: shortSelection ? undefined : t("inlineZyra.explainPrompt"),
                },
                {
                  intent: "step_by_step",
                  label: t("selectionToolbar.steps"),
                  icon: ListOrdered,
                  question: t("selectionToolbar.stepsPrompt"),
                },
                {
                  intent: "visualize",
                  label: t("inlineZyra.visualize"),
                  icon: LineChart,
                  question: t("inlineZyra.visualizePrompt"),
                },
                {
                  intent: "simplify",
                  label: t("inlineZyra.paraphrase"),
                  icon: PenLine,
                  question: t("inlineZyra.paraphrasePrompt"),
                },
              ];
              return (
                <div className="space-y-3" data-slot="zyra-mobile-ask-sheet">
                  <div className="min-w-0 space-y-0.5 pr-8">
                    <SheetTitle className="flex items-center gap-1.5 text-body-sm font-bold">
                      <MessageSquareText className="size-4 shrink-0 text-brand-primary" aria-hidden />
                      {t("selectionToolbar.askZyra")}
                    </SheetTitle>
                    <SheetDescription className="line-clamp-2 text-body-xs">
                      {mobileAskContext.cleanText}
                    </SheetDescription>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {mobilePresets.map((preset) => (
                        <Button
                          key={preset.intent}
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleAskZyra(preset.intent, preset.question, mobileAskContext)}
                          className="h-8 gap-1.5 px-2.5 text-body-xs"
                        >
                          <preset.icon className="size-3.5 text-brand-primary" aria-hidden />
                          <span>{preset.label}</span>
                        </Button>
                      ))}
                    </div>

                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        const trimmed = mobileCustomInput.trim();
                        if (!trimmed) return;
                        handleAskZyra("ask", trimmed, mobileAskContext);
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <Input
                        value={mobileCustomInput}
                        onChange={(event) => setMobileCustomInput(event.target.value)}
                        placeholder={t("inlineZyra.placeholder")}
                        className="h-9 bg-background text-body-sm"
                        aria-label={t("inlineZyra.question")}
                      />
                      <Button
                        type="submit"
                        size="icon"
                        disabled={!mobileCustomInput.trim()}
                        aria-label={t("inlineZyra.send")}
                        className="size-9 shrink-0"
                      >
                        <Send className="size-3.5" aria-hidden />
                      </Button>
                    </form>
                  </div>
                </div>
              );
            })()}
          </SheetContent>
        </Sheet>
      )}
      {learnerMode && selectionAskEnabled && !isMobileSelection && selectionCoords && selectionContext && (
        <ZyraSelectionToolbar
          courseId={article.courseId}
          selectionContext={selectionContext}
          coords={selectionCoords}
          open={isSelectionToolbarOpen}
          onOpenChange={handleToolbarOpenChange}
          onAskZyra={handleAskZyra}
        />
      )}
    </div>
    </InteractiveDocumentArticle>
    </ArticleCodingProvider>
  );
}
