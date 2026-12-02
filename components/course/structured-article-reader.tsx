"use client";

import { prefersAppReducedMotion } from "@/components/appearance-preferences";
import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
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
  List,
  Menu,
  Maximize2,
  Minimize2,
  MessageSquareText,
  Search,
} from "lucide-react";
import {
  MobileTopNavActionButton,
  useHideMobileBottomNav,
  useMobileTopNav,
} from "@/components/navigation";
import { useViewportMode } from "@/hooks/use-viewport-mode";
import { Button } from "@/components/ui/button";
import { Button as SdkButton } from "@/components/ui-sdk/button";
import { SearchBar } from "@/components/ui/search-bar";
import {
  Sheet,
  SheetContent,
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
import { isZyraSelectionAskEnabled } from "@/lib/zyra/murid";
import { extractZyraSelection, type ZyraSelectionContext } from "@/lib/zyra/selection-serializer";
import { ZyraSelectionToolbar } from "@/components/course/zyra-selection-toolbar";
import { InlineZyraConversation, type InlineZyraQuote, type InlineZyraRequest } from "@/components/course/inline-zyra-conversation";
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
import {
  buildOfflineReadingKey,
  computeScrollRatio,
  loadLatestOfflineReadingPosition,
  loadOfflineReadingPosition,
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
  if (props.studentId && !props.adapter && !currentAccount) return null;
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

  const [activeSectionSlug, setActiveSectionSlug] = useState<string>(() => {
    if (requestedSlug) return requestedSlug;
    if (offlineReadingKey) {
      const saved = loadOfflineReadingPosition(offlineReadingKey);
      if (saved?.sectionSlug && article.sections.some((s) => s.slug === saved.sectionSlug)) {
        return saved.sectionSlug;
      }
    }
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
  const [internalTocOpen, setInternalTocOpen] = useState(true);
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
  const { isOpen: isTutorOpen } = useTutor();
  const selectionAskEnabled = isZyraSelectionAskEnabled();
  const [inlineThreads, setInlineThreads] = useState<Record<string, { quote: InlineZyraQuote; request: InlineZyraRequest; open: boolean }>>({});
  const [selectionContext, setSelectionContext] = useState<ZyraSelectionContext | null>(null);
  const [selectionCoords, setSelectionCoords] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const [isSelectionToolbarOpen, setIsSelectionToolbarOpen] = useState(false);
  const [isMobileSelection, setIsMobileSelection] = useState(false);
  const selectionActionPressedRef = useRef(false);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobileSelection(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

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

  // Auto-collapse TOC ("BAB INI") on laptop screens when Zyra panel opens
  const tocWasOpenBeforeTutorRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (isTutorOpen) {
      const isConstrained = typeof window !== "undefined" && window.innerWidth < 1440;
      if (isConstrained && internalTocOpen) {
        tocWasOpenBeforeTutorRef.current = true;
        setInternalTocOpen(false);
      }
    } else if (tocWasOpenBeforeTutorRef.current) {
      setInternalTocOpen(true);
      tocWasOpenBeforeTutorRef.current = null;
    }
  }, [isTutorOpen, internalTocOpen]);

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
    // When offlineReadingKey is active and no explicit ?section= was requested,
    // defer initial scroll to the offline reading position restore effect below.
    if (!requestedSlug && offlineReadingKey) return;
    const targetSlug = requestedSlug || article.progress?.lastSectionSlug;
    if (targetSlug) {
      const el = document.getElementById(`section-${targetSlug}`);
      if (el) {
        initialScrolledRef.current = true;
        setTimeout(() => {
          el.scrollIntoView({ behavior: prefersAppReducedMotion() ? "auto" : "smooth", block: "start" });
        }, 80);
      }
    }
  }, [requestedSlug, offlineReadingKey, article.progress?.lastSectionSlug]);

  // Restore saved reading position (localStorage + native offline store) before enabling persistence.
  useEffect(() => {
    if (!offlineReadingKey) return;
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
      if (!requestedSlug && saved) {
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
          });
        });
        return;
      }

      if (!requestedSlug && !initialScrolledRef.current && article.progress?.lastSectionSlug) {
        const el = document.getElementById(`section-${article.progress.lastSectionSlug}`);
        if (el) {
          initialScrolledRef.current = true;
          fallbackTimer = setTimeout(() => {
            if (cancelled) return;
            el.scrollIntoView({ behavior: prefersAppReducedMotion() ? "auto" : "smooth", block: "start" });
            restorationReady = true;
          }, 80);
          return;
        }
      }

      restorationReady = true;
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
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (scrollTimer) clearTimeout(scrollTimer);
      if (restorationReady) persist();
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", persist);
    };
  }, [offlineReadingKey, requestedSlug, article.sections, article.progress?.lastSectionSlug, contentContainerRef]);

  // Track the section at the reading line, including inside very tall sections.
  useEffect(() => {
    const sections = article.sections.map(section => document.getElementById(`section-${section.slug}`)).filter((element): element is HTMLElement => Boolean(element));
    if (!sections.length) return;
    let frame = 0;
    const update = () => {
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

  const handleAskZyra = (intent: string, customQuestion?: string) => {
    if (!learnerMode || !selectionContext) return;
    const currentContext = selectionContext;

    // Close the toolbar popover and clear selection
    handleToolbarOpenChange(false);
    if (!isMobileSelection) window.getSelection()?.removeAllRanges();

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
    const anchorBlockId = currentContext.blockId || activeSection?.blocks[0]?.id;
    if (!anchorBlockId) return;
    setInlineThreads(previous => ({ ...previous, [anchorBlockId]: {
      quote: quotedContext,
      open: true,
      request: { id: crypto.randomUUID(), ...(questionText ? { question: questionText } : {}), quote: quotedContext },
    } }));
    requestAnimationFrame(() => document.getElementById(`inline-zyra-${article.id}-${anchorBlockId}`)?.scrollIntoView({ block: "nearest", behavior: prefersAppReducedMotion() ? "auto" : "smooth" }));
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
                      <p className="font-semibold line-clamp-1">
                        <MathText className="normal-case">{formatReaderTocTitle(res.sectionTitle)}</MathText>
                      </p>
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
    <div className="min-h-screen w-full min-w-0 flex-1 bg-background text-foreground flex flex-col">
      {/* Sticky Reader Header / Focus Header - only rendered in learner mode */}
      {learnerMode &&
        (isFocusMode ? (
          <header ref={headerRef} className="sticky top-0 z-30 border-b border-border/80 bg-background/95 backdrop-blur-sm">
            <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="rounded-md bg-primary/10 px-2 py-0.5 text-body-2xs font-semibold text-primary uppercase tracking-wider shrink-0">
                  {t(isV4 ? "articleReader.readingFocus" : "articleReader.focusMode")}
                </span>
                <h1 className="text-body-sm font-bold text-foreground truncate font-heading leading-tight">
                  <MathText className="normal-case">{showSectionContext && activeSection ? `${activeSection.sectionNumber.padStart(2, "0")} ${formatReaderTocTitle(activeSection.title)}` : article.title || courseTitle}</MathText>
                </h1>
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
            <div className="h-0.5 bg-border/40" role="progressbar" aria-label={t("articleReader.readingPosition")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={readingPosition}><div className="h-full bg-primary" style={{ width: `${readingPosition}%` }} /></div>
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
                              <p className="line-clamp-1 font-semibold">
                                <MathText className="normal-case">{formatReaderTocTitle(res.sectionTitle)}</MathText>
                              </p>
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
              <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-2 sm:px-6 lg:px-8">
                {/* Left: Chapter Title or Sticky Section Context */}
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="min-w-0">
                    <h1 className="text-body-sm font-bold text-foreground truncate font-heading leading-tight">
                      <MathText className="normal-case">{showSectionContext && activeSection ? `${activeSection.sectionNumber.padStart(2, "0")} ${formatReaderTocTitle(activeSection.title)}` : article.title || courseTitle}</MathText>
                    </h1>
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
                className="h-full bg-primary transition-all duration-300 motion-reduce:transition-none"
                style={{ width: `${readingPosition}%` }}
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
      <div className={cn("mx-auto flex w-full flex-1", isFocusMode ? "max-w-3xl" : "max-w-6xl")}>
        {/* Main reading content */}
        <main className="flex-1 min-w-0 px-3.5 sm:px-6 lg:px-8 pt-3.5 sm:pt-6 pb-28 sm:pb-32">
          {article.sections.length > 0 ? (
            <div
              ref={contentContainerRef}
              id="article-reading-content"
              className={cn(
                "article-editorial max-w-[66ch]",
                (isFocusMode || !isTocOpen) && "mx-auto",
                isV4 && isFocusMode && String.raw`[&_[data-article-exercise]]:hidden [&_[data-part-kind=coding\_exercise]]:hidden`,
                temporaryHighlight && "ring-2 ring-status-warning/60 ring-offset-4 ring-offset-background",
              )}
            >
              {temporaryHighlight ? (
                <div role="status" className="mb-4 rounded-lg border border-status-warning/40 bg-status-warning/10 px-4 py-3 text-body-sm text-foreground">
                  Menampilkan hasil untuk <span className="font-semibold">{temporaryHighlight}</span>. Sorotan akan hilang otomatis.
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
              {article.sections.map((sec) => {
                const earlier = history?.sections[sec.id];
                const isSecDone = hasDisplayedSectionCompletion(sectionProgressMap[sec.id], earlier);
                return (
                  <article
                    key={sec.id}
                    id={`section-${sec.slug}`}
                    data-section-slug={sec.slug}
                    className="scroll-mt-16 space-y-3.5 sm:space-y-6 [&+article]:mt-7 [&+article]:border-t [&+article]:border-border/40 [&+article]:pt-4 md:[&+article]:mt-14 md:[&+article]:pt-5"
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
                      disabled={adapter ? (!adapter.ready || adapter.completed) : (!hydrated || overallPercent >= 100)}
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
            <div className="max-w-[68ch] mx-auto text-center py-16 space-y-4">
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
          <aside className="hidden md:flex flex-col w-64 lg:w-68 shrink-0 border-l border-border/60 h-[calc(100vh-49px)] sticky top-[49px] overflow-hidden">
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
              disabled={adapter ? !adapter.ready || adapter.completed : (!hydrated || overallPercent >= 100)}
              className="min-h-10 gap-1.5 rounded-lg text-body-sm font-semibold"
            >
              <CheckCircle2 className="size-4" aria-hidden />
              <span>{t("articleReader.readComplete")}</span>
            </Button>
          )}
        </nav>
      )}

      {/* Selection actions open the conversation beside the source block. */}
      {learnerMode && selectionAskEnabled && isMobileSelection && !isTutorOpen && isSelectionToolbarOpen && selectionContext && (
        <div
          data-slot="zyra-mobile-selection"
          className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 flex items-center gap-2 rounded-xl border border-border bg-card p-2 shadow-lg md:hidden"
        >
          <SdkButton
            type="button"
            className="min-h-11 flex-1 text-body-sm"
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
              handleAskZyra("ask");
            }}
          >
            <MessageSquareText className="size-4" />
            {t("selectionToolbar.askZyra")}
          </SdkButton>
          <SdkButton type="button" variant="ghost" size="icon-lg" className="size-11"
            aria-label={t("articleReader.closeAskZyra")} title={t("articleReader.close")}
            onClick={() => handleToolbarOpenChange(false)}>
            <X className="size-4" />
          </SdkButton>
        </div>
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
