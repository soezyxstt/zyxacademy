"use client";

import { ZyraChatComposer, ZyraChatHeader, ZyraChatHistory, ZyraSendButton } from "./zyra-chat-frame";
import { useDialogHistory } from "@/hooks/use-dialog-history";
import { usePanelViewport } from "@/hooks/use-panel-viewport";
import { useHideMobileBottomNav } from "@/components/navigation/mobile-chrome-context";
import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui-sdk/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui-sdk/tooltip";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { TutorAssistantSurface, TutorAssistantLabel, TutorStudentMessage } from "@/components/course/tutor-message-frame";
import type { Followup } from "@/lib/zyra/followups";
import {
  readPersistedZyraDrawerDraft,
  savePersistedZyraDrawerDraft,
} from "@/lib/zyra/drawer-persistence";
import {
  Compass,
  AlertTriangle,
  Loader2,
  Check,
  X,
  ArrowRight,
  RefreshCw,
  FileQuestion,
  Maximize2,
  Minimize2,
  Copy,
  Trash2,
  HelpCircle,
  Camera,
  Paperclip,
  Plus,
  ChevronDown,
  Quote,
} from "lucide-react";
import type { ZyraQuotedContext } from "./tutor-drawer";
import {
  explainConceptAction,
  analyzeMistakeAction,
  buildStudyPlanAction,
  saveTutorMessagesAction,
  loadTutorHistoryAction,
  clearTutorHistoryAction,
  getTutorCourseContextAction,
  listTutorSessionsAction,
} from "@/app/actions/tutor";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import {
  ArticleParts,
  ProductLearningVisual,
  ProductWorkedExample,
  type PublicVisualSpec,
  type PublicWorkedExamplePayload,
} from "@/components/course/article-parts";
import type { ArticlePart } from "@/lib/materials/article-parts";
import { MathText } from "@/components/course/math-text";
import { MiddleTruncate } from "@/components/ui/middle-truncate";
import { canUseMiddleTruncate } from "@/lib/text-truncate";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { clampTutorPanelWidth, DEFAULT_TUTOR_PANEL_WIDTH, MAX_TUTOR_PANEL_WIDTH, MIN_TUTOR_PANEL_WIDTH } from "@/lib/tutor-panel-layout";
import { normalizeTutorMathMarkdown } from "@/lib/tutor/math-markdown";
import { sanitizeAnswer } from "@/lib/tutor/answer-sanitizer";
import { getTutorCapabilities } from "@/lib/tutor-capabilities";
import {
  ZyraAttachmentComposer,
  type ZyraAttachmentComposerHandle,
} from "@/components/course/zyra-attachment-composer";
import { ZyraAllowanceSummary } from "@/components/course/zyra-allowance-summary";
import { ZyraMathPalette } from "@/components/course/zyra-math-palette";
import { ZyraComposerInput, type ZyraComposerInputHandle } from "@/components/course/zyra-composer-input";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { getPlaygroundBridge, subscribePlaygroundBridge } from "@/components/coding/playground-bridge";
import { PythonPresets, pythonPresets, type PythonPreset } from "@/components/coding/python-presets";
import { pythonReply } from "@/lib/coding/python-reply";
import { composerMathRanges } from "@/components/course/zyra-composer-math";
import { AiMessageRenderer } from "@/components/course/ai-message-renderer";
import type { AssessmentUiSpec } from "@/lib/assessment-ui-sdk/schema";
import type { CanvasSpec } from "@/lib/zyra/canvas";
import { handleZyraImagePasteEvent } from "@/lib/zyra/images/composer";
import type { ZyraMessageAttachment } from "@/lib/zyra/images/contracts";
import { ZyraMessageAttachments } from "@/components/course/zyra-message-attachments";
import { consumeZyraStream } from "@/lib/zyra/stream-consumer";
import {
  createZyraResponseLanguageState,
  withZyraResponseLanguage,
  zyraInterfaceLocaleChanged,
  zyraResponseLanguageConversationChanged,
  zyraResponseLanguageResolved,
} from "@/lib/zyra/chat-language-contract";
import { useTranslations } from "@/lib/i18n/client";
import { useAppLocale } from "@/lib/i18n/client";
import { StudentAccountBoundary } from "@/components/student-account-boundary";
import { useStudentExperience } from "@/components/student-experience-provider";

export type TutorMode = "explain" | "mistake" | "study-plan" | "chat" | null;
type ActiveAction = "none" | "flashcards" | "practice-quiz";

interface ChatMessage {
  id: string;
  role: "student" | "ai";
  content: string;
  followups?: Followup[];
  quotedContext?: ZyraQuotedContext | null;
  sources?: Array<{ type: string; id: string; label: string; href: string }>;
  canvasSpec?: CanvasSpec | null;
  uiSpec?: AssessmentUiSpec | null;
  attachments?: ZyraMessageAttachment[];
  sessionId?: string | null;
  parts?: ArticlePart[];
  visuals?: PublicVisualSpec[];
  workedExample?: PublicWorkedExamplePayload | null;
  isError?: boolean;
  persisted?: boolean;
  pendingPython?: { code: string; apply: (code: string, force?: boolean) => string };
  pythonStatus?: string;
  failedPayload?: {
    question: string;
    quotedContext?: ZyraQuotedContext | null;
    intent: PythonPreset["intent"] | "hint" | "generate";
    attachmentIds: string[];
    attachments: ZyraMessageAttachment[];
    courseId: string | null;
    sessionId: string | null;
    conversationEpoch: number;
  };
}

const MIN_SIDEBAR_WIDTH = MIN_TUTOR_PANEL_WIDTH;
const DEFAULT_SIDEBAR_WIDTH = DEFAULT_TUTOR_PANEL_WIDTH;
const MAX_SIDEBAR_WIDTH = MAX_TUTOR_PANEL_WIDTH;
const STORAGE_KEY_WIDTH = "zyra_tutor_sidebar_width";

function WaitDuration({ locale }: { locale: string }) {
  const [seconds, setSeconds] = React.useState(0);
  React.useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return seconds > 1 ? <span aria-hidden className="tabular-nums">{seconds} {locale === "en" ? "s" : "dtk"}</span> : null;
}

function safeText(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function formatSessionDate(isoString: string, locale: "id" | "en", labels: { justNow: string; minutes: string; hours: string; days: string }): string {
  try {
    const date = new Date(isoString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return labels.justNow;
    if (diffMins < 60) return labels.minutes.replace("{count}", String(diffMins));
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return labels.hours.replace("{count}", String(diffHours));
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return labels.days.replace("{count}", String(diffDays));
    return date.toLocaleDateString(locale === "en" ? "en-US" : "id-ID", { day: "numeric", month: "short" });
  } catch {
    return "";
  }
}

function FollowUpChipIcon({ name }: { name: "example" | "help" | "compass" | "refresh" | "arrow" }) {
  if (name === "example") return <FileQuestion className="size-3 text-brand-primary" />;
  if (name === "compass") return <Compass className="size-3 text-brand-primary" />;
  if (name === "refresh") return <RefreshCw className="size-3 text-brand-secondary" />;
  if (name === "arrow") return <ArrowRight className="size-3 text-brand-secondary" />;
  return <HelpCircle className="size-3 text-brand-secondary" />;
}

function FollowUpChips({ followups, disabled, onSend }: {
  followups: Followup[];
  disabled: boolean;
  onSend: (followup: Followup) => void;
}) {
  const t = useTranslations("studentCourse");
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5" aria-label={t("tutorDrawer.followUpActions")}>
      {followups.map((chip, index) => (
        <Tooltip key={`${chip.label}-${index}`}>
          <TooltipTrigger render={<Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              focusableWhenDisabled
              onClick={() => onSend(chip)}
              className="h-auto max-w-full whitespace-normal rounded-full border border-border/70 bg-muted/35 px-2.5 py-1 text-left text-body-xs font-normal text-muted-foreground hover:border-border hover:bg-muted/80 hover:text-foreground transition-colors cursor-pointer"
            />}>
              <FollowUpChipIcon name={chip.icon} />
              <span className="break-words">{chip.label}</span>
          </TooltipTrigger>
          <TooltipContent>{chip.prompt}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

export interface TutorDrawerViewProps {
  isOpen: boolean;
  onClose: () => void;
  onPanelMountChange?: (mounted: boolean) => void;
  activeMode: TutorMode;
  setActiveMode: (mode: TutorMode) => void;
  koId: string | null;
  questionId: string | null;
  userAnswer: string | null;
  explainMode: "content" | "analogy" | "simplification";
  initialQuestion?: string | null;
  onClearInitialQuestion?: () => void;
  quotedContext?: ZyraQuotedContext | null;
  onClearQuotedContext?: () => void;
}

export function TutorDrawerView(props: TutorDrawerViewProps) {
  return <StudentAccountBoundary>{({ data }) => <TutorDrawerContent {...props} accountId={data?.user.id ?? null} />}</StudentAccountBoundary>;
}

function TutorDrawerContent({
  accountId,
  isOpen,
  onClose,
  onPanelMountChange,
  activeMode,
  setActiveMode,
  koId,
  questionId,
  userAnswer,
  explainMode,
  initialQuestion,
  onClearInitialQuestion,
  quotedContext,
  onClearQuotedContext,
}: TutorDrawerViewProps & { accountId: string | null }) {
  const t = useTranslations("studentCourse");
  const { locale } = useAppLocale();
  const experience = useStudentExperience();
  const demo = experience.mode === "demo";
  const demoT = useTranslations("marketing");
  const fictionalHistory = React.useRef(new Map<string, ChatMessage[]>());
  const [conversationKey, setConversationKey] = React.useState("draft:0");
  const conversationKeyRef = React.useRef(conversationKey);
  const draftSequenceRef = React.useRef(0);
  const conversationEpochRef = React.useRef(0);
  const hasStartedConversationRef = React.useRef(false);
  const responseLanguageByConversationRef = React.useRef(new Map<string, "id" | "en">());
  const [responseLanguageState, setResponseLanguageState] = React.useState(() =>
    createZyraResponseLanguageState(locale, conversationKey),
  );
  const responseLanguageStateRef = React.useRef(responseLanguageState);
  const conversationScopeRef = React.useRef<string | null>(null);
  const localeEpochRef = React.useRef(0);
  React.useEffect(() => {
    localeEpochRef.current += 1;
    responseLanguageByConversationRef.current.clear();
    const nextState = zyraInterfaceLocaleChanged(responseLanguageStateRef.current, locale);
    responseLanguageStateRef.current = nextState;
    setResponseLanguageState(nextState);
  }, [locale]);
  const realPathname = usePathname();
  const pathname = experience.pathname ?? realPathname;
  const registeredBridge = React.useSyncExternalStore(subscribePlaygroundBridge, getPlaygroundBridge, () => null);
  const codingBridge = pathname?.startsWith("/courses/") && pathname.split("/")[2] !== registeredBridge?.courseId ? null : registeredBridge;
  const playgroundSessionStartedRef = React.useRef(false);
  const revealRafRef = React.useRef<number | null>(null);
  const [assistantMode, setAssistantMode] = React.useState<"python" | "tutor">(() => codingBridge ? "python" : "tutor");
  React.useEffect(() => {
    setAssistantMode(codingBridge ? "python" : "tutor");
    playgroundSessionStartedRef.current = false;
  }, [codingBridge]);
  React.useEffect(() => () => {
    if (revealRafRef.current !== null) {
      window.cancelAnimationFrame(revealRafRef.current);
      revealRafRef.current = null;
    }
  }, []);
  const courseIdFromPath = pathname?.startsWith("/courses/") ? pathname.split("/")[2] : codingBridge?.courseId ?? null;
  const conversationScope = `${accountId ?? "anonymous"}:${courseIdFromPath ?? "none"}`;
  const conversationKeyForSession = React.useCallback(
    (id: string) => `session:${conversationScope}:${id}`,
    [conversationScope],
  );
  const caps = getTutorCapabilities(courseIdFromPath);
  const [zyraAccessTier, setZyraAccessTier] = React.useState<"free" | "standard" | null>(null);
  // Allow existing standard modes unless the server has explicitly identified
  // this actor as Free. A temporary allowance-summary failure must not hide
  // standard functionality for the rest of the drawer session.
  const advancedModesEnabled = zyraAccessTier !== "free";
  const imageInputEnabled = caps.imageInput && activeMode === "chat" && advancedModesEnabled;
  const _hasExplainCapability = advancedModesEnabled && caps.explain;

  React.useEffect(() => {
    setZyraAccessTier(null);
  }, [courseIdFromPath]);

  // Loading and response states
  const [loading, setLoading] = React.useState(false);
  const [errors, setErrors] = React.useState<string[]>([]);
  const [data, setData] = React.useState<any>(null);

  // Chat state
  const [messages, setMessages] = React.useState<ChatMessage[]>([
    {
      id: "chat-welcome",
      role: "ai",
      content: t("tutorDrawer.welcome"),
    },
  ]);
  const [inputVal, setInputVal] = React.useState("");
  const [activeQuotedContext, setActiveQuotedContext] = React.useState<ZyraQuotedContext | null>(quotedContext ?? null);

  React.useEffect(() => {
    if (quotedContext) {
      if (quotedContext.blockType === "code" && codingBridge) setAssistantMode("python");
      setActiveQuotedContext(quotedContext);
    }
  }, [quotedContext, codingBridge]);

  const [workStep, setWorkStep] = React.useState("");
  const [chatLoading, setChatLoading] = React.useState(false);
  const [sessionId, setSessionId] = React.useState<string | null>(null);
  const [attachmentIds, setAttachmentIds] = React.useState<string[]>([]);
  const [readyAttachments, setReadyAttachments] = React.useState<ZyraMessageAttachment[]>([]);
  const [attachmentComposerKey, setAttachmentComposerKey] = React.useState(0);
  const [attachmentsReady, setAttachmentsReady] = React.useState(true);

  const resetComposerAttachments = React.useCallback(() => {
    setAttachmentIds([]);
    setReadyAttachments([]);
    setAttachmentsReady(true);
    setAttachmentComposerKey((value) => value + 1);
  }, []);
  const [copiedMessageId, setCopiedMessageId] = React.useState<string | null>(null);

  // Chat sessions history
  interface ChatSessionSummary {
    id: string;
    title: string;
    lastMessageAt: string | null;
    messageCount: number;
  }
  const [sessions, setSessions] = React.useState<ChatSessionSummary[]>([]);
  const [sessionTitles, setSessionTitles] = React.useState<Record<string, string>>({});
  const [sessionsLoading, setSessionsLoading] = React.useState(false);
  const titleRefreshTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionsRequestVersionRef = React.useRef(0);
  const currentCourseIdRef = React.useRef(courseIdFromPath);
  currentCourseIdRef.current = courseIdFromPath;
  const streamedTitlesRef = React.useRef(new Map<string, string>());

  React.useEffect(() => () => {
    if (titleRefreshTimerRef.current) clearTimeout(titleRefreshTimerRef.current);
  }, []);

  const loadSessions = React.useCallback(async () => {
    const courseId = courseIdFromPath;
    if (!courseId) return;
    const requestVersion = ++sessionsRequestVersionRef.current;
    setSessionsLoading(true);
    try {
      const rawList = demo ? [...fictionalHistory.current].map(([id, messages]) => ({ id, title: messages.find(message => message.role === "student")?.content ?? "Zyra", lastMessageAt: null, messageCount: messages.length })) : await listTutorSessionsAction(courseId);
      if (requestVersion !== sessionsRequestVersionRef.current || currentCourseIdRef.current !== courseId) return;
      const list = rawList.map((item) => {
        const streamedTitle = streamedTitlesRef.current.get(item.id);
        return streamedTitle ? { ...item, title: streamedTitle } : item;
      });
      setSessions(list);
      setSessionTitles((prev) => {
        const next = { ...prev };
        for (const item of list) {
          if (item.title && item.title !== "General Chat" && item.title !== "Percakapan") {
            next[item.id] = item.title;
          }
        }
        return next;
      });
    } catch {
      // silent
    } finally {
      if (requestVersion === sessionsRequestVersionRef.current) {
        setSessionsLoading(false);
      }
    }
  }, [courseIdFromPath, demo]);

  const attachmentComposerRef = React.useRef<ZyraAttachmentComposerHandle>(null);
  const textareaRef = React.useRef<ZyraComposerInputHandle>(null);
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);
  const savedDataRef = React.useRef<any>(null);

  const panelRef = React.useRef<HTMLElement>(null);
  const setPanelRef = React.useCallback((panel: HTMLElement | null) => {
    panelRef.current = panel;
    onPanelMountChange?.(panel !== null);
  }, [onPanelMountChange]);
  const abortControllerRef = React.useRef<AbortController | null>(null);

  const rememberConversationOverride = React.useCallback((key: string, override: "id" | "en" | null) => {
    const remembered = responseLanguageByConversationRef.current;
    if (!override) {
      remembered.delete(key);
      return;
    }
    remembered.delete(key);
    remembered.set(key, override);
    while (remembered.size > 32) {
      const oldestKey = remembered.keys().next().value;
      if (!oldestKey) break;
      remembered.delete(oldestKey);
    }
  }, []);

  const updateResponseLanguageState = React.useCallback((
    update: (current: typeof responseLanguageState) => typeof responseLanguageState,
  ) => {
    const nextState = update(responseLanguageStateRef.current);
    responseLanguageStateRef.current = nextState;
    rememberConversationOverride(nextState.conversationKey, nextState.stickyOverride);
    setResponseLanguageState(nextState);
  }, [rememberConversationOverride]);

  const invalidateConversationRequests = React.useCallback(() => {
    conversationEpochRef.current += 1;
    if (titleRefreshTimerRef.current) {
      clearTimeout(titleRefreshTimerRef.current);
      titleRefreshTimerRef.current = null;
    }
    if (revealRafRef.current !== null) {
      window.cancelAnimationFrame(revealRafRef.current);
      revealRafRef.current = null;
    }
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setChatLoading(false);
  }, []);

  const activateConversation = React.useCallback((
    nextKey: string,
    options: { invalidate?: boolean; preserveCurrentOverride?: boolean } = {},
  ) => {
    const currentKey = conversationKeyRef.current;
    if (currentKey === nextKey) return;
    if (options.invalidate !== false) invalidateConversationRequests();
    const currentState = responseLanguageStateRef.current;
    if (options.preserveCurrentOverride && currentState.stickyOverride) {
      rememberConversationOverride(currentKey, currentState.stickyOverride);
      rememberConversationOverride(nextKey, currentState.stickyOverride);
    }
    const rememberedOverride = responseLanguageByConversationRef.current.get(nextKey) ?? null;
    const nextState = zyraResponseLanguageConversationChanged(currentState, nextKey, rememberedOverride);
    conversationKeyRef.current = nextKey;
    responseLanguageStateRef.current = nextState;
    setConversationKey(nextKey);
    setResponseLanguageState(nextState);
  }, [invalidateConversationRequests, rememberConversationOverride]);

  const startNewConversation = React.useCallback(() => {
    draftSequenceRef.current += 1;
    hasStartedConversationRef.current = true;
    activateConversation(`draft:${draftSequenceRef.current}`);
  }, [activateConversation]);

  React.useEffect(() => {
    if (conversationScopeRef.current === null) {
      conversationScopeRef.current = conversationScope;
      return;
    }
    if (conversationScopeRef.current === conversationScope) return;
    conversationScopeRef.current = conversationScope;
    responseLanguageByConversationRef.current.clear();
    hasStartedConversationRef.current = false;
    draftSequenceRef.current += 1;
    activateConversation(`draft:${draftSequenceRef.current}`);
    setSessionId(null);
    setInputVal("");
    setWorkStep("");
    resetComposerAttachments();
    setMessages([{ id: "chat-welcome", role: "ai", content: t("tutorDrawer.welcome") }]);
  }, [activateConversation, conversationScope, resetComposerAttachments, t]);

  // Resizable sidebar states
  const [sidebarWidth, setSidebarWidth] = React.useState<number>(DEFAULT_SIDEBAR_WIDTH);
  const [isExpanded, setIsExpanded] = React.useState(false);
  const [isDragging, setIsDragging] = React.useState(false);
  const isDraggingRef = React.useRef(false);
  const dragStartRef = React.useRef<{ startX: number; startWidth: number; latestWidth: number }>({
    startX: 0,
    startWidth: DEFAULT_TUTOR_PANEL_WIDTH,
    latestWidth: DEFAULT_TUTOR_PANEL_WIDTH,
  });

  // Header state & menu dropdown
  const [showMenu, setShowMenu] = React.useState(false);
  const menuRef = React.useRef<HTMLDivElement>(null);

  // Course label for the drawer header
  const [courseLabel, setCourseLabel] = React.useState<string | null>(null);

  // Load sessions whenever menu is opened
  React.useEffect(() => {
    if (showMenu) {
      loadSessions();
    }
  }, [showMenu, loadSessions]);

  // Click outside to close dropdown menu
  React.useEffect(() => {
    if (!showMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showMenu]);

  // Micro-apps inside drawer
  const [activeAction, setActiveAction] = React.useState<ActiveAction>("none");
  const [actionData] = React.useState<any[]>([]);
  const activityOpen = activeAction !== "none" && actionData.length > 0;
  useDialogHistory(isOpen, onClose);
  useDialogHistory(isOpen && activityOpen, () => setActiveAction("none"));
  const [actionIndex, setActionIndex] = React.useState(0);
  const [actionFlipped, setActionFlipped] = React.useState(false);
  const [actionSelectedAnswer, setActionSelectedAnswer] = React.useState<number | null>(null);

  // Initialize stored width safely on client
  React.useEffect(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY_WIDTH);
      if (stored) {
        const parsed = parseInt(stored, 10);
        if (!isNaN(parsed) && parsed >= MIN_SIDEBAR_WIDTH) {
          setSidebarWidth(clampTutorPanelWidth(parsed, window.innerWidth));
        }
      }
    } catch {}
  }, []);

  // Resolve academic course label
  React.useEffect(() => {
    let cancelled = false;
    if (!courseIdFromPath) {
      setCourseLabel(null);
      return;
    }
    (demo ? Promise.resolve(experience.courses?.find(course => course.id === courseIdFromPath)?.title ?? null) : getTutorCourseContextAction(courseIdFromPath))
      .then((title) => {
        if (!cancelled) setCourseLabel(title);
      })
      .catch(() => {
        if (!cancelled) setCourseLabel(null);
      });
    return () => { cancelled = true; };
  }, [courseIdFromPath, demo, experience.courses]);

  // Dynamic header title matching Zyx Ops AI style
  const currentTitle = React.useMemo(() => {
    if (activeMode === "explain") {
      return data?.title ? t("tutorDrawer.conceptTitle", { title: data.title }) : t("tutorDrawer.explainTitle");
    }
    if (activeMode === "mistake") {
      return t("tutorDrawer.mistakeTitle");
    }
    if (activeMode === "study-plan") {
      return t("tutorDrawer.studyPlanTitle");
    }
    const storedTitle = sessionId ? sessionTitles[sessionId] : undefined;
    if (storedTitle && storedTitle !== "General Chat" && storedTitle !== "Percakapan") {
      return storedTitle;
    }
    const currentSession = sessions.find((s) => s.id === sessionId);
    if (currentSession?.title && currentSession.title !== "General Chat" && currentSession.title !== "Percakapan") {
      return currentSession.title;
    }
    const firstStudent = messages.find((m) => m.role === "student");
    if (firstStudent?.content) {
      return firstStudent.content;
    }
    return courseLabel || t("tutorDrawer.askZyra");
  }, [activeMode, data, messages, courseLabel, sessions, sessionId, sessionTitles, t]);

  // Mobile and full-width body scroll lock
  React.useEffect(() => {
    if (!isOpen || (!isExpanded && !window.matchMedia("(max-width: 767px)").matches)) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [isOpen, isExpanded]);

  // Internal container auto-scroll: strictly scrolls drawer container without moving main page
  React.useEffect(() => {
    const container = scrollContainerRef.current;
    if (!isOpen || !container) return;
    const focusedAnswer = document.activeElement?.closest("[data-ai-ui-root]");
    if (focusedAnswer && container.contains(focusedAnswer)) return;
    container.scrollTop = container.scrollHeight;
  }, [messages, isOpen, chatLoading]);

  // Load chat history smoothly in background when in chat mode (non-blocking)
  React.useEffect(() => {
    if (activeMode !== "chat") return;
    const courseId = courseIdFromPath;
    const initialEpoch = conversationEpochRef.current;
    let active = true;

    if (courseId && !demo) {
      loadTutorHistoryAction(courseId)
        .then((result) => {
          if (
            !active ||
            hasStartedConversationRef.current ||
            initialEpoch !== conversationEpochRef.current ||
            !conversationKeyRef.current.startsWith("draft:")
          ) return;
          hasStartedConversationRef.current = true;
          if (result.sessionId) {
            activateConversation(conversationKeyForSession(result.sessionId), { invalidate: false });
            if (result.sessionTitle && result.sessionTitle !== "General Chat" && result.sessionTitle !== "Percakapan") {
              setSessionTitles((prev) => ({ ...prev, [result.sessionId]: result.sessionTitle! }));
            }
          }
          setSessionId(result.sessionId);
          if (result.messages.length > 0) {
            setMessages(result.messages);
          }
        })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [activeMode, courseIdFromPath, activateConversation, conversationKeyForSession, demo]);

  // Handle initial question if passed
  React.useEffect(() => {
    if (initialQuestion) {
      setInputVal(initialQuestion);
      onClearInitialQuestion?.();
      if (!quotedContext) setTimeout(() => {
        textareaRef.current?.focus({ preventScroll: true });
      }, 100);
    }
  }, [initialQuestion, onClearInitialQuestion, quotedContext]);

  // Escape key to close
  React.useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Smooth open/close presence state for both mobile overlay and desktop docked sheet
  const [shouldRender, setShouldRender] = React.useState(isOpen);
  const [isVisible, setIsVisible] = React.useState(false);
  usePanelViewport(panelRef, isVisible);
  useHideMobileBottomNav(isVisible);

  React.useEffect(() => {
    if (isVisible && document.activeElement?.matches('[data-tour="zyra"]')) {
      panelRef.current?.focus({ preventScroll: true });
    }
  }, [isVisible]);

  React.useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
      let frame1 = 0;
      let frame2 = 0;
      frame1 = window.requestAnimationFrame(() => {
        frame2 = window.requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
      return () => {
        window.cancelAnimationFrame(frame1);
        window.cancelAnimationFrame(frame2);
      };
    }

    setIsVisible(false);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShouldRender(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShouldRender(false);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  // Sync execution from backend services on mode triggers
  React.useEffect(() => {
    if (!activeMode) return;
    if (demo && activeMode !== "chat") { setActiveMode("chat"); return; }
    if (activeMode === "chat") return;
    if (!advancedModesEnabled) return;
    if (activeMode === "explain" && explainMode !== "content") return;

    async function loadData() {
      setLoading(true);
      setErrors([]);
      setData(null);
      try {
        if (activeMode === "explain" && koId) {
          const res = await explainConceptAction(koId, explainMode);
          if (res.success) {
            setData(res.data);
          } else {
            setErrors([t("tutorDrawer.actionFailed")]);
          }
        } else if (activeMode === "mistake" && questionId && userAnswer) {
          const res = await analyzeMistakeAction(questionId, userAnswer);
          if (res.success) {
            setData(res.data);
          } else {
            setErrors([t("tutorDrawer.actionFailed")]);
          }
        } else if (activeMode === "study-plan") {
          const res = await buildStudyPlanAction();
          setData(res.plan);
        }
      } catch {
        setErrors([t("tutorDrawer.internalError")]);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [activeMode, koId, questionId, userAnswer, explainMode, advancedModesEnabled, t, demo, setActiveMode]);

  // Free accounts only receive the text chat lane. Reset a mode that may have
  // been selected before the allowance tier finished loading, and keep the
  // server-enforced tier aligned with the visible client experience.
  React.useEffect(() => {
    if (zyraAccessTier !== "free") return;
    setData(null);
    setErrors([]);
    setActiveAction("none");
    if (activeMode !== "chat") setActiveMode("chat");
  }, [activeMode, setActiveMode, zyraAccessTier]);

  // Synchronize data results to chat messages history
  React.useEffect(() => {
    if (!data || !advancedModesEnabled) return;
    if (savedDataRef.current === data) return;

    const courseId = courseIdFromPath;
    let newMessages: ChatMessage[] = [];

    if (activeMode === "explain") {
      const conceptTitle = safeText(data.title, "");
      newMessages = [
        {
          id: `initial-q-${Date.now()}`,
          role: "student",
          content: conceptTitle
            ? `Jelaskan konsep: ${conceptTitle}`
            : t("tutorDrawer.explainPrompt"),
        },
        {
          id: `initial-a-${Date.now()}`,
          role: "ai",
          content: safeText(data.content, t("tutorDrawer.conceptUnavailable")),
          sources: data.sources || [],
          parts: Array.isArray(data.parts) ? data.parts : undefined,
          visuals: Array.isArray(data.visuals) ? data.visuals : undefined,
          workedExample: data.workedExample ?? null,
        }
      ];
    } else if (activeMode === "mistake") {
      newMessages = [
        {
          id: `initial-q-${Date.now()}`,
          role: "student",
          content: `Analisis kesalahanku pada soal kuis.`,
        },
        {
          id: `initial-a-${Date.now()}`,
          role: "ai",
          content: `### ${t("tutorDrawer.misconceptionHeading")}:\n${safeText(data.detectedMisconception, t("tutorDrawer.noMisconception"))}\n\n### ${t("tutorDrawer.calculationErrorHeading")}:\n${safeText(data.mathematicalError, t("tutorDrawer.noCalculationError"))}\n\n### ${t("tutorDrawer.socraticHeading")}:\n${safeText(data.socraticGuidance, t("tutorDrawer.socraticFallback"))}`,
        }
      ];
    } else if (activeMode === "study-plan") {
      const planSteps = Array.isArray(data) ? data : [];
      newMessages = [
        {
          id: `initial-q-${Date.now()}`,
          role: "student",
          content: t("tutorDrawer.studyPlanPrompt"),
        },
        {
          id: `initial-a-${Date.now()}`,
          role: "ai",
          content: planSteps.length > 0
            ? planSteps.map((s: any, idx: number) => `**${t("tutorDrawer.stepNumber", { number: idx + 1 })}: ${s.title || t("tutorDrawer.learn")}**\n${s.description || ""}`).join("\n\n")
            : t("tutorDrawer.planPreparing"),
        }
      ];
    }

    if (newMessages.length > 0) {
      setMessages(newMessages);
      savedDataRef.current = data;

      if (courseId && !demo) {
        saveTutorMessagesAction(courseId, newMessages.map(m => ({
          role: m.role,
          content: m.content,
        })), sessionId).catch(() => {});
      }
    }
  }, [data, activeMode, courseIdFromPath, sessionId, advancedModesEnabled, zyraAccessTier, t, demo]);

  // Resize Pointer Handlers
  const handlePointerDownResize = React.useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      const pointerId = e.pointerId;
      const targetEl = e.currentTarget as HTMLElement;
      const asideEl = panelEl();

      function panelEl() {
        return panelRef.current;
      }

      isDraggingRef.current = true;
      setIsDragging(true);

      dragStartRef.current = {
        startX: e.clientX,
        startWidth: asideEl ? asideEl.offsetWidth : sidebarWidth,
        latestWidth: asideEl ? asideEl.offsetWidth : sidebarWidth,
      };

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      if (asideEl) asideEl.style.transition = "none";
      targetEl.classList.add("bg-brand-primary/10");

      let currentWidth = dragStartRef.current.startWidth;
      let hasCapture = false;

      try {
        targetEl.setPointerCapture(pointerId);
        hasCapture = true;
      } catch {}

      const handleMove = (ev: MouseEvent | PointerEvent) => {
        if (!isDraggingRef.current) return;
        if (ev instanceof PointerEvent && ev.pointerId !== pointerId) return;
        ev.preventDefault();
        const delta = dragStartRef.current.startX - ev.clientX;
        const newWidth = clampTutorPanelWidth(dragStartRef.current.startWidth + delta, window.innerWidth);
        dragStartRef.current.latestWidth = newWidth;
        currentWidth = newWidth;

        if (asideEl) {
          asideEl.style.width = `${newWidth}px`;
        }
      };

      const handleUp = (ev?: MouseEvent | PointerEvent) => {
        if (!isDraggingRef.current) return;
        if (ev && "pointerId" in ev && ev.pointerId !== pointerId) return;
        isDraggingRef.current = false;
        setIsDragging(false);

        if (hasCapture) {
          try {
            targetEl.releasePointerCapture(pointerId);
          } catch {}
        }

        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        if (asideEl) asideEl.style.transition = "";
        targetEl.classList.remove("bg-brand-primary/10");

        targetEl.removeEventListener("pointermove", handleMove as EventListener);
        targetEl.removeEventListener("pointerup", handleUp as EventListener);
        targetEl.removeEventListener("pointercancel", handleUp as EventListener);

        window.removeEventListener("pointermove", handleMove as EventListener);
        window.removeEventListener("mousemove", handleMove as EventListener);
        window.removeEventListener("pointerup", handleUp as EventListener);
        window.removeEventListener("mouseup", handleUp as EventListener);

        setIsExpanded(false);
        setSidebarWidth(currentWidth);
        try {
          localStorage.setItem(STORAGE_KEY_WIDTH, String(currentWidth));
        } catch {}
      };

      targetEl.addEventListener("pointermove", handleMove as EventListener, { passive: false });
      targetEl.addEventListener("pointerup", handleUp as EventListener);
      targetEl.addEventListener("pointercancel", handleUp as EventListener);

      // With pointer capture the target receives every move/up, so window
      // listeners would only duplicate the same events.
      if (!hasCapture) {
        window.addEventListener("pointermove", handleMove as EventListener, { passive: false });
        window.addEventListener("mousemove", handleMove as EventListener, { passive: false });
        window.addEventListener("pointerup", handleUp as EventListener);
        window.addEventListener("mouseup", handleUp as EventListener);
      }
    },
    [sidebarWidth]
  );

  const handleKeyDownResize = React.useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        const next = clampTutorPanelWidth(sidebarWidth + 40, window.innerWidth);
        setIsExpanded(false);
        setSidebarWidth(next);
        try { localStorage.setItem(STORAGE_KEY_WIDTH, String(next)); } catch {}
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        const next = clampTutorPanelWidth(sidebarWidth - 40, window.innerWidth);
        setIsExpanded(false);
        setSidebarWidth(next);
        try { localStorage.setItem(STORAGE_KEY_WIDTH, String(next)); } catch {}
      } else if (e.key === "Home") {
        e.preventDefault();
        setIsExpanded(false);
        setSidebarWidth(MIN_SIDEBAR_WIDTH);
        try { localStorage.setItem(STORAGE_KEY_WIDTH, String(MIN_SIDEBAR_WIDTH)); } catch {}
      } else if (e.key === "End") {
        e.preventDefault();
        const maxW = clampTutorPanelWidth(MAX_SIDEBAR_WIDTH, window.innerWidth);
        setIsExpanded(false);
        setSidebarWidth(maxW);
        try { localStorage.setItem(STORAGE_KEY_WIDTH, String(maxW)); } catch {}
      }
    },
    [sidebarWidth]
  );

  const toggleExpand = React.useCallback(() => {
    setIsExpanded((prev) => !prev);
  }, []);

  const handleStopStream = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setChatLoading(false);
      toast.info(t("tutorDrawer.responseStopped"));
    }
  };

  const handleComposerSessionCreated = React.useCallback(
    (createdSessionId: string) => {
      hasStartedConversationRef.current = true;
      activateConversation(conversationKeyForSession(createdSessionId), {
        invalidate: false,
        preserveCurrentOverride: true,
      });
      setSessionId(createdSessionId);
      void loadSessions();
    },
    [activateConversation, conversationKeyForSession, loadSessions],
  );

  const handlePaste = React.useCallback(
    (e: React.ClipboardEvent<HTMLElement>) => {
      handleZyraImagePasteEvent(e, {
        disabled: !imageInputEnabled || !courseIdFromPath || chatLoading,
        onFiles: (files) => attachmentComposerRef.current?.addFiles(files),
      });
    },
    [imageInputEnabled, courseIdFromPath, chatLoading],
  );

  // Handle sending arbitrary chat messages with SSE streaming
  const handleSend = async (
    suggestedQuestion?: string,
    overrideQuote?: ZyraQuotedContext | null,
    presetIntent?: PythonPreset["intent"] | "hint" | "generate",
    retry?: NonNullable<ChatMessage["failedPayload"]>,
    options?: { forceNewSession?: boolean },
  ) => {
    if (chatLoading || abortControllerRef.current) return;
    if (retry && (retry.courseId !== courseIdFromPath || retry.conversationEpoch !== conversationEpochRef.current || (retry.sessionId !== null && retry.sessionId !== sessionId))) return;
    const codingRequest = codingBridge?.capture();
    const isCodeQuote = (overrideQuote !== undefined ? overrideQuote : activeQuotedContext)?.blockType === "code";
    const intent = retry?.intent ?? (isCodeQuote ? "review" : presetIntent ?? (assistantMode === "python" ? "review" : "hint"));
    const pythonRequest = intent === "generate" ? codingRequest : null;
    const rawQuestion = (suggestedQuestion ?? inputVal).trim();
    const effectiveQuote = overrideQuote !== undefined ? overrideQuote : activeQuotedContext;
    const requestedAttachmentIds = [...(retry?.attachmentIds ?? attachmentIds)];
    const requestedAttachments = (retry?.attachments ?? readyAttachments).map((attachment) => ({ ...attachment }));
    if (!rawQuestion && !effectiveQuote && requestedAttachmentIds.length === 0) return;
    if (!retry && !attachmentsReady) return;
    const fallbackQuestion = effectiveQuote
      ? t("tutorDrawer.explainPrompt")
      : requestedAttachmentIds.length > 0
        ? "Bantu jelaskan gambar ini."
        : "";
    const question = normalizeTutorMathMarkdown(rawQuestion || fallbackQuestion);
    const displayStudentQuestion = rawQuestion ? normalizeTutorMathMarkdown(rawQuestion) : "";

    if (zyraAccessTier === "free" && requestedAttachmentIds.length > 0) {
      toast.error(t("tutorDrawer.freeTextOnly"));
      return;
    }
    hasStartedConversationRef.current = true;
    if (codingBridge) playgroundSessionStartedRef.current = true;
    if (activeMode !== "chat") setActiveMode("chat");

    const effectiveSessionId = options?.forceNewSession ? null : sessionId;
    const studentMsg: ChatMessage = {
      persisted: false,
      id: `msg-${Date.now()}`,
      role: "student",
      content: displayStudentQuestion,
      quotedContext: effectiveQuote,
      attachments: requestedAttachments.length > 0 ? requestedAttachments : undefined,
      sessionId: effectiveSessionId,
    };

    if (options?.forceNewSession) {
      setMessages([
        { id: "chat-welcome", role: "ai", content: t("tutorDrawer.welcome") },
        studentMsg,
      ]);
    } else {
      setMessages((prev) => [...prev.map((message) => ({ ...message, followups: undefined })), studentMsg]);
    }
    if (!retry) {
      setInputVal("");
      setActiveQuotedContext(null);
      onClearQuotedContext?.();
      resetComposerAttachments();
    }
    if (demo) {
      const id = effectiveSessionId ?? `fictional-chat-${crypto.randomUUID()}`;
      const reply: ChatMessage = { id: `fictional-reply-${crypto.randomUUID()}`, role: "ai", content: demoT("demo.zyra.reply"), sessionId: id };
      const baseMessages = options?.forceNewSession
        ? [{ id: "chat-welcome", role: "ai" as const, content: t("tutorDrawer.welcome") }]
        : messages;
      const nextMessages = [...baseMessages, studentMsg, reply];
      fictionalHistory.current.set(id, nextMessages);
      setSessionId(id);
      setMessages(nextMessages);
      setSessions([...fictionalHistory.current].map(([key, history]) => ({ id: key, title: history.find(message => message.role === "student")?.content ?? "Zyra", lastMessageAt: null, messageCount: history.length })));
      return;
    }
    setWorkStep("");
    setChatLoading(true);

    const abortController = new AbortController();
    abortControllerRef.current = abortController;

    const courseId = courseIdFromPath ?? undefined;

    const aiMsgId = `msg-ai-${Date.now()}`;
    const requestId = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `zyra-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let activeSid = effectiveSessionId;
    const failureSnapshot = () => ({ question: rawQuestion, quotedContext: effectiveQuote, intent, attachmentIds: requestedAttachmentIds, attachments: requestedAttachments, courseId: courseIdFromPath, sessionId: activeSid, conversationEpoch: requestConversationEpoch });
    const requestConversationKey = conversationKeyRef.current;
    const requestConversationEpoch = conversationEpochRef.current;
    const requestLocaleEpoch = localeEpochRef.current;
    const languageRequestBase = {
      question,
      ...(codingRequest ? { codingContext: { ...codingRequest.context, intent } } : {}),
      courseId: courseId ?? "unknown",
      conceptId: koId || undefined,
      sessionId: activeSid || undefined,
      attachmentIds: requestedAttachmentIds,
      pathname,
      requestId,
      selectionContext: effectiveQuote ? {
        snippet: effectiveQuote.snippet,
        blockType: effectiveQuote.blockType,
        surroundingText: effectiveQuote.surroundingText,
        sectionTitle: effectiveQuote.sectionTitle,
        chapterTitle: effectiveQuote.title,
        intent: effectiveQuote.intent,
      } : undefined,
    };
    let accumulatedContent = "";
    let displayedLength = 0;
    let revealDoneResolve: (() => void) | null = null;
    let finalSources: any = undefined;
    let finalUiSpec: AssessmentUiSpec | undefined;
    let finalCanvasSpec: CanvasSpec | null = null;
    let hasError = false;
    let completed = false;
    let receivedSessionTitle = false;

    const stopReveal = () => {
      if (revealRafRef.current !== null) {
        window.cancelAnimationFrame(revealRafRef.current);
        revealRafRef.current = null;
      }
      if (revealDoneResolve) {
        const resolve = revealDoneResolve;
        revealDoneResolve = null;
        resolve();
      }
    };

    const setAiVisibleContent = (text: string) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === aiMsgId ? { ...m, content: pythonRequest ? pythonReply(text).explanation : text } : m
        )
      );
    };

    const prefersReducedMotion = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const scheduleReveal = () => {
      if (prefersReducedMotion || pythonRequest) {
        displayedLength = accumulatedContent.length;
        setAiVisibleContent(accumulatedContent);
        if (revealDoneResolve) {
          const resolve = revealDoneResolve;
          revealDoneResolve = null;
          resolve();
        }
        return;
      }
      if (revealRafRef.current !== null) return;
      const step = () => {
        revealRafRef.current = null;
        if (abortController.signal.aborted || requestConversationEpoch !== conversationEpochRef.current) {
          stopReveal();
          return;
        }
        const remaining = accumulatedContent.length - displayedLength;
        if (remaining <= 0) {
          if (revealDoneResolve) {
            const resolve = revealDoneResolve;
            revealDoneResolve = null;
            resolve();
          }
          return;
        }
        const stepSize = Math.max(4, Math.ceil(remaining / 10));
        let nextLength = Math.min(accumulatedContent.length, displayedLength + stepSize);
        if (nextLength < accumulatedContent.length) {
          const spaceAhead = accumulatedContent.indexOf(" ", nextLength);
          if (spaceAhead !== -1 && spaceAhead - nextLength <= 8) {
            nextLength = spaceAhead + 1;
          }
        }
        displayedLength = nextLength;
        setAiVisibleContent(accumulatedContent.slice(0, displayedLength));
        if (displayedLength < accumulatedContent.length) {
          revealRafRef.current = window.requestAnimationFrame(step);
        } else if (revealDoneResolve) {
          const resolve = revealDoneResolve;
          revealDoneResolve = null;
          resolve();
        }
      };
      revealRafRef.current = window.requestAnimationFrame(step);
    };

    setMessages((prev) => [
      ...prev,
      { id: aiMsgId, role: "ai", content: "", persisted: false },
    ]);

    try {
      const response = await fetch("/api/zyra/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(withZyraResponseLanguage(
          languageRequestBase,
          responseLanguageStateRef.current,
          locale,
          requestConversationKey,
        )),
        signal: abortController.signal,
      });

      if (!response.ok) {
        let errText = `Server returned ${response.status}`;
        try {
          const errJson = await response.json();
          if (errJson.error) errText = errJson.error;
        } catch {}
        throw new Error(errText);
      }

      if (response.body) {
        for await (const part of consumeZyraStream(response.body, abortController.signal)) {
          if (part.type === "data-work-step") {
            if (part.data.status === "running" && !abortController.signal.aborted && requestConversationEpoch === conversationEpochRef.current) setWorkStep(part.data.label);
          } else if (part.type === "done") { completed = true; }
          else if (part.type === "text-delta" && part.textDelta) {
            accumulatedContent += part.textDelta;
            scheduleReveal();
          } else if (part.type === "text-replace") {
            accumulatedContent = part.text;
            if (displayedLength >= accumulatedContent.length) {
              displayedLength = accumulatedContent.length;
              setAiVisibleContent(accumulatedContent);
            } else {
              scheduleReveal();
            }
          } else if (part.type === "chunk" && part.text) {
            accumulatedContent += part.text;
            scheduleReveal();
          } else if (part.type === "data-response-language") {
            if (
              requestLocaleEpoch === localeEpochRef.current &&
              requestConversationEpoch === conversationEpochRef.current &&
              requestConversationKey === conversationKeyRef.current
            ) {
              updateResponseLanguageState((current) => zyraResponseLanguageResolved(current, part.responseLanguage));
            }
          } else if (part.type === "data-followups") {
            if (requestConversationEpoch !== conversationEpochRef.current || abortController.signal.aborted) continue;
            setMessages((prev) => prev.map((m) => m.id === aiMsgId ? { ...m, followups: part.followups } : m));
          } else if (part.type === "data-sources" && part.sources) {
            finalSources = part.sources;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiMsgId ? { ...m, sources: part.sources } : m
              )
            );
          } else if (part.type === "data-ui") {
            if (requestConversationEpoch !== conversationEpochRef.current || abortController.signal.aborted) continue;
            finalUiSpec = part.uiSpec;
            setMessages((prev) => prev.map((m) => m.id === aiMsgId ? { ...m, uiSpec: part.uiSpec } : m));
          } else if (part.type === "data-canvas" && part.canvasSpec) {
            finalCanvasSpec = part.canvasSpec;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiMsgId ? { ...m, canvasSpec: part.canvasSpec } : m
              )
            );
          } else if (part.type === "data-history") {
            if (requestConversationEpoch !== conversationEpochRef.current) continue;
            if (part.saved) {
              setMessages((prev) => prev.map((m) => m.id === studentMsg.id || m.id === aiMsgId ? { ...m, persisted: true } : m));
              void loadSessions();
            } else if (part.message) {
              toast.error(part.message);
            }
          } else if (part.type === "data-session" && part.sessionId) {
            if (
              requestConversationEpoch !== conversationEpochRef.current ||
              requestConversationKey !== conversationKeyRef.current
            ) continue;
            activeSid = part.sessionId;
            activateConversation(conversationKeyForSession(part.sessionId), { invalidate: false, preserveCurrentOverride: true });
            setSessionId(part.sessionId);
            void loadSessions();
          } else if (part.type === "data-session-title" && part.sessionId && part.title) {
            receivedSessionTitle = true;
            streamedTitlesRef.current.set(part.sessionId, part.title);
            setSessionTitles((prev) => ({ ...prev, [part.sessionId]: part.title }));
            setSessions((prev) => prev.map((item) => item.id === part.sessionId ? { ...item, title: part.title } : item));
          } else if (part.type === "data-error" && part.data?.message) {
            hasError = true;
            stopReveal();
            accumulatedContent = t("tutorDrawer.responseError", { message: part.data.message });
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiMsgId ? {
                  ...m,
                  content: accumulatedContent,
                  isError: true,
                  failedPayload: failureSnapshot(),
                } : m
              )
            );
          }
        }
      }

      if (completed && !hasError && !abortController.signal.aborted && requestConversationEpoch === conversationEpochRef.current && displayedLength < accumulatedContent.length) {
        await new Promise<void>((resolve) => {
          revealDoneResolve = resolve;
          scheduleReveal();
        });
      }
    } catch (err: unknown) {
      hasError = true;
      stopReveal();
      if (abortController.signal.aborted) {
        accumulatedContent = accumulatedContent || t("tutorDrawer.responseStopped");
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiMsgId ? { ...m, content: pythonRequest ? pythonReply(accumulatedContent).explanation : accumulatedContent, followups: undefined, isError: true, failedPayload: failureSnapshot() } : m
          )
        );
      } else {
        console.error("Zyra response processing failed:", err);
        accumulatedContent = t("tutorDrawer.responseProcessingError");
        setMessages((prev) =>
          prev.map((m) =>
            m.id === aiMsgId ? {
              ...m,
              content: accumulatedContent,
              isError: true,
              failedPayload: failureSnapshot(),
            } : m
          )
        );
      }
    } finally {
      stopReveal();
      if (requestConversationEpoch === conversationEpochRef.current) {
        setChatLoading(false);
        if (abortControllerRef.current === abortController) abortControllerRef.current = null;
      }
    }

    if (!completed && !hasError && !abortController.signal.aborted && requestConversationEpoch === conversationEpochRef.current) {
      hasError = true;
      setMessages((prev) => prev.map((m) => m.id === aiMsgId ? {
        ...m, content: t("tutorDrawer.responseProcessingError"), isError: true,
        failedPayload: failureSnapshot(),
      } : m));
    }
    if (pythonRequest && completed && !hasError && !abortController.signal.aborted && requestConversationEpoch === conversationEpochRef.current) {
      const result = pythonReply(accumulatedContent);
      const applied = result.code ? pythonRequest.apply(result.code) : "invalid";
      const pythonStatus = !result.code && result.explanation ? undefined : applied === "applied" ? t("tutorDrawer.pythonApplied") : applied === "changed" ? t("tutorDrawer.pythonEditorChanged") : applied === "inactive" ? t("tutorDrawer.pythonInactive") : t("tutorDrawer.pythonIncomplete");
      setMessages((prev) => prev.map((m) => m.id === aiMsgId ? {
        ...m, content: result.explanation, pythonStatus,
        pendingPython: applied === "changed" && result.code ? { code: result.code, apply: pythonRequest.apply } : undefined,
      } : m));
      accumulatedContent = [result.explanation, pythonStatus].filter(Boolean).join("\n\n");
    }

    if (
      !demo &&
      courseId &&
      accumulatedContent &&
      !codingRequest &&
      !hasError &&
      requestConversationEpoch === conversationEpochRef.current
    ) {
      saveTutorMessagesAction(courseId, [
        { role: studentMsg.role, content: studentMsg.content || question, attachmentIds: requestedAttachmentIds },
        { role: "ai", content: accumulatedContent, sources: finalSources, canvasSpec: finalCanvasSpec, uiSpec: finalUiSpec },
      ], activeSid).then(() => {
        setMessages((prev) => prev.map((m) => m.id === studentMsg.id || m.id === aiMsgId ? { ...m, persisted: true } : m));
        return loadSessions();
      }).catch(() => toast.error(t("tutorDrawer.answerNotSaved")));
    }

    if (
      !demo &&
      !receivedSessionTitle &&
      activeSid &&
      completed &&
      !hasError &&
      requestConversationEpoch === conversationEpochRef.current
    ) {
      if (titleRefreshTimerRef.current) clearTimeout(titleRefreshTimerRef.current);
      titleRefreshTimerRef.current = setTimeout(() => {
        titleRefreshTimerRef.current = null;
        void loadSessions();
      }, 3500);
    }
  };

  const handlePlaygroundPreset = (preset: PythonPreset) => {
    setAssistantMode("python");
    if (!playgroundSessionStartedRef.current) {
      playgroundSessionStartedRef.current = true;
      startNewConversation();
      setSessionId(null);
      resetComposerAttachments();
      void handleSend(preset.message, null, preset.intent, undefined, { forceNewSession: true });
      return;
    }
    void handleSend(preset.message, null, preset.intent);
  };

  React.useEffect(() => {
    const preset = pythonPresets.find(item => item.message === initialQuestion);
    if (!isOpen || !codingBridge || !preset) return;
    handlePlaygroundPreset(preset);
    // Initial preset requests are consumed once, like initialQuestion above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuestion, isOpen]);

  const handleRetry = (payload: NonNullable<ChatMessage["failedPayload"]>) => {
    void handleSend(payload.question, payload.quotedContext, payload.intent, payload);
  };

  const handleCopyText = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedMessageId(id);
    toast.success(t("tutorDrawer.copied"));
    setTimeout(() => {
      setCopiedMessageId(null);
    }, 2000);
  };

  const handleSelectSession = React.useCallback(async (
    targetSessionId: string,
    options?: { preserveDraft?: boolean },
  ) => {
    if (targetSessionId === sessionId) {
      setShowMenu(false);
      return;
    }
    const courseId = courseIdFromPath;
    if (!courseId) return;
    hasStartedConversationRef.current = true;
    invalidateConversationRequests();
    if (!options?.preserveDraft) {
      resetComposerAttachments();
      setWorkStep("");
    }
    const loadEpoch = conversationEpochRef.current;
    setChatLoading(true);
    setShowMenu(false);
    try {
      const res = demo ? { sessionId: targetSessionId, sessionTitle: undefined, messages: fictionalHistory.current.get(targetSessionId) ?? [] } : await loadTutorHistoryAction(courseId, targetSessionId);
      if (loadEpoch !== conversationEpochRef.current) return;
      activateConversation(conversationKeyForSession(res.sessionId), { invalidate: false });
      if (res.sessionTitle && res.sessionTitle !== "General Chat" && res.sessionTitle !== "Percakapan") {
        setSessionTitles((prev) => ({ ...prev, [res.sessionId]: res.sessionTitle! }));
      }
      setSessionId(res.sessionId);
      if (res.messages.length > 0) {
        setMessages(res.messages);
      } else {
        setMessages([
          {
            id: "chat-welcome",
            role: "ai",
            content: t("tutorDrawer.welcome"),
          },
        ]);
      }
    } catch {
      if (loadEpoch === conversationEpochRef.current) toast.error(t("tutorDrawer.sessionLoadFailed"));
    } finally {
      if (loadEpoch === conversationEpochRef.current) setChatLoading(false);
    }
  }, [courseIdFromPath, sessionId, t, activateConversation, invalidateConversationRequests, conversationKeyForSession, resetComposerAttachments, demo]);

  const zyraDraftStateRef = React.useRef({ inputVal, workStep, sessionId });
  zyraDraftStateRef.current = { inputVal, workStep, sessionId };
  const [hydratedDraftScope, setHydratedDraftScope] = React.useState<string | null>(null);
  const hydratedDraftScopeRef = React.useRef<string | null>(null);
  hydratedDraftScopeRef.current = hydratedDraftScope;
  const hydratingScopeRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (demo || !accountId || !courseIdFromPath) return;
    if (hydratedDraftScope === conversationScope || hydratingScopeRef.current === conversationScope) {
      return;
    }
    let cancelled = false;
    hydratingScopeRef.current = conversationScope;
    const saved = readPersistedZyraDrawerDraft(accountId, courseIdFromPath);
    if (!saved) {
      hydratingScopeRef.current = null;
      setHydratedDraftScope(conversationScope);
      return;
    }
    if (saved.inputVal && !initialQuestion) {
      setInputVal((current) => (current.trim().length > 0 ? current : saved.inputVal));
    }
    if (saved.workStep) {
      setWorkStep((current) => (current.trim().length > 0 ? current : saved.workStep));
    }
    if (saved.sessionId && !hasStartedConversationRef.current) {
      void handleSelectSession(saved.sessionId, { preserveDraft: true }).finally(() => {
        if (hydratingScopeRef.current === conversationScope) {
          hydratingScopeRef.current = null;
        }
        if (!cancelled) {
          setHydratedDraftScope(conversationScope);
        }
      });
    } else {
      hydratingScopeRef.current = null;
      setHydratedDraftScope(conversationScope);
    }
    return () => {
      cancelled = true;
      if (hydratingScopeRef.current === conversationScope) {
        hydratingScopeRef.current = null;
      }
    };
  }, [accountId, conversationScope, courseIdFromPath, demo, handleSelectSession, hydratedDraftScope, initialQuestion]);

  React.useEffect(() => {
    if (demo || !accountId || !courseIdFromPath) return;
    if (hydratedDraftScope !== conversationScope) return;
    const timer = window.setTimeout(() => {
      savePersistedZyraDrawerDraft(accountId, courseIdFromPath, zyraDraftStateRef.current);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [accountId, conversationScope, courseIdFromPath, demo, hydratedDraftScope, inputVal, sessionId, workStep]);

  React.useEffect(() => {
    if (demo || !accountId || !courseIdFromPath) return;
    const flush = () => {
      if (hydratedDraftScopeRef.current === conversationScope) {
        savePersistedZyraDrawerDraft(accountId, courseIdFromPath, zyraDraftStateRef.current);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      flush();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [accountId, conversationScope, courseIdFromPath, demo]);

  const handleDeleteSession = React.useCallback(async (targetSessionId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const courseId = courseIdFromPath;
    if (!courseId) return;
    const targetConversationKey = conversationKeyForSession(targetSessionId);
    const isCurrentConversation = conversationKeyRef.current === targetConversationKey;
    if (isCurrentConversation) invalidateConversationRequests();
    try {
      if (demo) fictionalHistory.current.delete(targetSessionId);
      else await clearTutorHistoryAction(courseId, targetSessionId);
      setSessions((prev) => prev.filter((s) => s.id !== targetSessionId));
      responseLanguageByConversationRef.current.delete(targetConversationKey);
      if (isCurrentConversation && conversationKeyRef.current === targetConversationKey) {
        startNewConversation();
        setSessionId(null);
        resetComposerAttachments();
        setMessages([
          {
            id: "chat-welcome",
            role: "ai",
            content: t("tutorDrawer.welcome"),
          },
        ]);
      }
      toast.success(t("tutorDrawer.sessionDeleted"));
    } catch {
      toast.error(t("tutorDrawer.sessionDeleteFailed"));
    }
  }, [courseIdFromPath, t, startNewConversation, invalidateConversationRequests, conversationKeyForSession, resetComposerAttachments, demo]);

  const handleNewChat = React.useCallback(() => {
    startNewConversation();
    setSessionId(null);
    resetComposerAttachments();
    setMessages([
      {
        id: "chat-welcome",
        role: "ai",
        content:
          t("tutorDrawer.welcome"),
      },
    ]);
    setShowMenu(false);
    toast.success(t("tutorDrawer.newChatStarted"));
  }, [t, startNewConversation, resetComposerAttachments]);

  const handleClearHistory = React.useCallback(async () => {
    const courseId = courseIdFromPath;
    startNewConversation();
    setSessionId(null);
    resetComposerAttachments();
    setSessions([]);
    setMessages([
      {
        id: "chat-welcome",
        role: "ai",
        content: t("tutorDrawer.historyClearedWelcome"),
      },
    ]);
    responseLanguageByConversationRef.current.clear();
    fictionalHistory.current.clear();
    if (courseId && !demo) {
      await clearTutorHistoryAction(courseId).catch(() => {});
    }
    toast.success(t("tutorDrawer.historyCleared"));
  }, [courseIdFromPath, t, startNewConversation, resetComposerAttachments, demo]);

  const handleInsertSnippet = (snippet: string) => {
    let start = textareaRef.current?.selectionStart ?? inputVal.length;
    let end = textareaRef.current?.selectionEnd ?? start;
    const ranges = composerMathRanges(inputVal);
    const inMath = ranges.some(({ from, to }) => {
      const delimiterLength = inputVal[from] === "$" && inputVal[from + 1] !== "$" ? 1 : 2;
      return start >= from + delimiterLength && end <= to - delimiterLength;
    });
    if (!inMath && start !== end) {
      for (const range of ranges) if (range.from < end && range.to > start) {
        start = Math.min(start, range.from);
        end = Math.max(end, range.to);
      }
      textareaRef.current?.setSelectionRange(start, end);
    }
    textareaRef.current?.insertText(inMath ? snippet : `$${snippet.trim()}$`);
  };

  if (!shouldRender) return null;

  const targetPanelWidth = sidebarWidth;
  const activeQuotedContextTitle = activeQuotedContext ? `${activeQuotedContext.title || t("tutorDrawer.materialQuote")}${activeQuotedContext.sectionTitle ? ` · ${activeQuotedContext.sectionTitle}` : ""}:` : "";

  return (
    <>
      {/* Backdrop for Mobile Only */}
      <div
        role="presentation"
        onClick={activityOpen ? () => setActiveAction("none") : onClose}
        data-state={isVisible ? "open" : "closed"}
        className={cn(
          "fixed inset-0 z-40 bg-black/40 backdrop-blur-xs transition-opacity duration-300 ease-out motion-reduce:transition-none md:hidden",
          isVisible ? "opacity-100" : "opacity-0 pointer-events-none"
        )}
      />

      {/* Non-blocking, Docked Learning Assistant Sidebar */}
      <aside
        id="zyra-tutor-drawer"
        ref={setPanelRef}
        tabIndex={-1}
        inert={!isVisible}
        aria-label={t("tutorDrawer.accessibleName")}
        data-state={isVisible ? "open" : "closed"}
        data-full-width={isExpanded ? "true" : "false"}
        style={{
          "--zyra-panel-width": `${targetPanelWidth}px`,
        } as React.CSSProperties}
        className={cn(
          "fixed inset-y-0 left-0 right-0 z-50 flex w-full flex-col overflow-hidden border-border bg-background select-text top-[var(--panel-visible-top,0px)] h-[var(--panel-visible-height,100dvh)]",
          !isExpanded && "md:sticky md:bottom-auto md:left-auto md:right-auto md:self-start md:z-20 md:shrink-0 md:border-l md:shadow-none",
          "bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] dark:bg-[radial-gradient(#27272a_1px,transparent_1px)] [background-size:16px_16px]",
          isDragging
            ? "transition-none select-none"
            : "transition-[transform,translate,width,opacity,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          isVisible
            ? cn("translate-x-0 opacity-100", !isExpanded && "md:w-[var(--zyra-panel-width)]")
            : cn("translate-x-full opacity-0 pointer-events-none", !isExpanded && "md:translate-x-0 md:w-0 md:border-l-transparent")
        )}
      >
        <div
          className={cn(
            "relative flex h-full min-h-0 w-full flex-col transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
            !isExpanded && "md:min-w-[var(--zyra-panel-width)]",
            !isExpanded && (isVisible ? "md:translate-x-0" : "md:translate-x-4")
          )}
        >
        {/* Drag-to-Resize Handle */}
        <div
          onPointerDown={handlePointerDownResize}
          onDoubleClick={toggleExpand}
          onKeyDown={handleKeyDownResize}
          role="separator"
          aria-orientation="vertical"
          aria-label={t("tutorDrawer.resizeSidebar")}
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={typeof window === "undefined" ? MAX_SIDEBAR_WIDTH : Math.min(MAX_SIDEBAR_WIDTH, Math.floor(window.innerWidth * 0.7))}
          aria-valuenow={sidebarWidth}
          tabIndex={0}
          title={t("tutorDrawer.resizeHint")}
          className={cn(
            "absolute left-0 top-0 bottom-0 z-50 hidden w-2.5 cursor-col-resize touch-none select-none items-center justify-center outline-none transition-colors group hover:bg-brand-primary/20 focus-visible:bg-brand-primary/25 after:absolute after:-inset-x-2 after:inset-y-0 after:content-['']",
            !isExpanded && "md:flex",
            isDragging && "bg-brand-primary/30"
          )}
        >
          <div
            className={cn(
              "h-10 w-1 rounded-full bg-border-strong transition-all group-hover:bg-brand-primary group-hover:h-16 group-focus-visible:bg-brand-primary",
              isDragging && "h-16 w-1.5 bg-brand-primary"
            )}
          />
        </div>

        {/* Header: Ops AI Style (Title Dropdown + Minimal Action Icons) */}
        <ZyraChatHeader>
          {/* Left: Mode / Topic Dropdown Selector */}
          <div ref={menuRef} className="relative min-w-0 flex-1">
            <SdkButton
              type="button"
              onClick={() => setShowMenu((prev) => !prev)}
              aria-expanded={showMenu}
              aria-label={t("tutorDrawer.topicMenu")}
              className="flex items-center gap-1.5 text-left text-body-sm font-semibold text-foreground hover:text-brand-primary transition-colors cursor-pointer max-w-full group"
            >
              <MiddleTruncate text={currentTitle} className="max-w-[220px] sm:max-w-[300px]" />
              <ChevronDown className="size-3.5 text-muted-foreground group-hover:text-brand-primary transition-transform shrink-0" />
            </SdkButton>

            {/* Dropdown Menu: Riwayat Percakapan (History) */}
            {showMenu && (
              <div className="absolute top-full left-0 mt-1.5 w-[300px] sm:w-[340px] rounded-xl border border-border bg-background shadow-xl p-2 z-50 space-y-1.5 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between px-2 pt-1 pb-1.5 border-b border-border/60">
                  <span className="text-body-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    {t("tutorDrawer.history")}
                  </span>
                  <SdkButton
                    type="button"
                    onClick={() => {
                      handleNewChat();
                      setShowMenu(false);
                    }}
                    className="inline-flex items-center gap-1 text-body-xs font-semibold text-brand-primary hover:underline cursor-pointer"
                  >
                    <Plus className="size-3.5" />
                    <span>{t("tutorDrawer.newChat")}</span>
                  </SdkButton>
                </div>

                {/* Sessions list */}
                <div className="max-h-64 overflow-y-auto space-y-1 py-1 pr-0.5">
                  {sessionsLoading ? (
                    <div className="flex items-center justify-center py-5 text-muted-foreground text-body-xs gap-2">
                      <Loader2 className="size-3.5 animate-spin text-brand-primary" />
                      <span>{t("tutorDrawer.loadingHistory")}</span>
                    </div>
                  ) : sessions.length === 0 ? (
                    <div className="py-5 text-center text-body-xs text-muted-foreground">
                      {t("tutorDrawer.noHistory")}
                    </div>
                  ) : (
                    sessions.map((sess) => {
                      const isCurrent = sessionId === sess.id;
                      return (
                        <div
                          key={sess.id}
                          className={cn(
                            "group flex items-center justify-between rounded-lg px-2.5 py-2 text-body-sm transition-colors cursor-pointer",
                            isCurrent
                              ? "bg-brand-primary/10 text-brand-primary font-medium"
                              : "hover:bg-muted text-foreground"
                          )}
                        >
                          <SdkButton
                            type="button"
                            onClick={() => handleSelectSession(sess.id)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <MiddleTruncate as="p" text={sess.title} className="text-body-xs font-medium" />
                            <span className="text-[10px] text-muted-foreground">
                              {t("tutorDrawer.messageCount", { count: sess.id === sessionId ? Math.max(sess.messageCount, Math.min(100, messages.filter((message) => message.id !== "chat-welcome" && message.persisted !== false && (message.content.trim() || message.pythonStatus || message.attachments?.length) && !message.isError).length)) : sess.messageCount })}{sess.lastMessageAt ? ` • ${formatSessionDate(sess.lastMessageAt, locale, { justNow: t("tutorDrawer.justNow"), minutes: t("tutorDrawer.minutesAgo"), hours: t("tutorDrawer.hoursAgo"), days: t("tutorDrawer.daysAgo") })}` : ""}
                            </span>
                          </SdkButton>
                          <SdkButton
                            type="button"
                            onClick={(e) => handleDeleteSession(sess.id, e)}
                            aria-label={t("tutorDrawer.deleteSession")}
                            title={t("tutorDrawer.deleteSession")}
                            className="opacity-0 group-hover:opacity-100 pointer-coarse:opacity-100 focus-within:opacity-100 p-1 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded transition-opacity"
                          >
                            <Trash2 className="size-3" />
                          </SdkButton>
                        </div>
                      );
                    })
                  )}
                </div>

                {zyraAccessTier === "free" && (
                  <div className="mt-2 border-t border-border/60 px-2 pt-2">
                    <p className="text-body-xs text-muted-foreground">{t("tutorDrawer.freeTextOnly")}</p>
                    <Link
                      href="/plans"
                      className="mt-1 inline-flex items-center gap-1 text-body-xs font-semibold text-brand-primary hover:underline"
                    >
                      {t("tutorDrawer.fullFeatures")}
                      <ArrowRight className="size-3" />
                    </Link>
                  </div>
                )}

                {sessions.length > 0 && (
                  <div className="border-t border-border/60 pt-1 px-1">
                    <SdkButton
                      type="button"
                      onClick={() => {
                        handleClearHistory();
                        setShowMenu(false);
                      }}
                      className="w-full flex items-center gap-1.5 px-2 py-1.5 text-body-xs text-destructive hover:bg-destructive/10 rounded-lg transition-colors text-left cursor-pointer"
                    >
                      <Trash2 className="size-3.5" />
                      <span>{t("tutorDrawer.clearHistory")}</span>
                    </SdkButton>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Window Controls */}
          <div className="flex items-center gap-1 shrink-0">
            <SdkButton
              type="button"
              onClick={handleNewChat}
              aria-label={t("tutorDrawer.newChat")}
              title={t("tutorDrawer.startNewChat")}
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
            >
              <Plus className="size-4" />
            </SdkButton>

            <SdkButton
              type="button"
              onClick={toggleExpand}
              aria-label={isExpanded ? t("tutorDrawer.shrinkSidebar") : t("tutorDrawer.expandSidebar")}
              aria-pressed={isExpanded}
              title={isExpanded ? t("tutorDrawer.shrinkView") : t("tutorDrawer.expandView")}
              className="hidden md:inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
            >
              {isExpanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
            </SdkButton>

            <SdkButton
              type="button"
              data-tour="zyra-close"
              onClick={onClose}
              aria-label={t("tutorDrawer.closeAssistant")}
              title={t("tutorDrawer.closeAssistantEsc")}
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
            >
              <X className="size-4" />
            </SdkButton>
          </div>
        </ZyraChatHeader>

        {/* Dynamic Main Workspace / Conversation Area */}
        <ZyraChatHistory ref={scrollContainerRef} aria-label={t("tutorDrawer.conversationHistory")}>
          {errors.length > 0 && (
            <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-3 text-destructive text-body-xs">
              {errors.map((err, i) => (
                <div key={i} className="flex items-center gap-2">
                  <AlertTriangle className="size-4 shrink-0" />
                  <span>{err}</span>
                </div>
              ))}
            </div>
          )}

          {loading ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 text-muted-foreground">
              <Loader2 className="size-6 animate-spin text-brand-primary" />
              <p className="text-body-xs font-medium">{t("tutorDrawer.preparingMaterial")}</p>
            </div>
          ) : (
            <>
              {messages.map((msg, index) => {
                const isStudent = msg.role === "student";
                const isLastAiTurn = !isStudent && index === messages.length - 1;

                if (isStudent) {
                  const attachmentSessionId = msg.sessionId ?? sessionId;
                  const quotedContextTitle = msg.quotedContext ? `${msg.quotedContext.title || t("tutorDrawer.materialQuote")}${msg.quotedContext.sectionTitle ? ` · ${msg.quotedContext.sectionTitle}` : ""}` : "";
                  return (
                    <TutorStudentMessage key={msg.id || index}>
                        {msg.quotedContext && (
                          <div className="border-l-2 border-brand-primary/60 pl-2.5 py-0.5 text-body-xs space-y-0.5 text-muted-foreground">
                            {canUseMiddleTruncate(quotedContextTitle) ? (
                              <MiddleTruncate
                                as="p"
                                text={quotedContextTitle}
                                className="font-medium text-foreground text-body-xs"
                              />
                            ) : (
                              <p className="truncate font-medium text-foreground text-body-xs" title={quotedContextTitle}>
                                <MathText className="normal-case">{quotedContextTitle}</MathText>
                              </p>
                            )}
                            <p className="line-clamp-2 italic text-body-xs">
                              &ldquo;<MathText className="normal-case">{msg.quotedContext.snippet}</MathText>&rdquo;
                            </p>
                          </div>
                        )}
                        {msg.attachments && msg.attachments.length > 0 && courseIdFromPath && attachmentSessionId && (
                          <div className="mb-2">
                            <ZyraMessageAttachments
                              attachments={msg.attachments}
                              courseId={courseIdFromPath}
                              sessionId={attachmentSessionId}
                            />
                          </div>
                        )}
                        {msg.content && (
                          <div className="min-w-0 max-w-full wrap-break-word text-body-base text-foreground">
                            <MarkdownRenderer
                              content={normalizeTutorMathMarkdown(msg.content)}
                              density="compact"
                              className="text-foreground"
                            />
                          </div>
                        )}
                    </TutorStudentMessage>
                  );
                }

                return (
                  <div key={msg.id || index} className="space-y-2 select-text">
                    <TutorAssistantSurface><TutorAssistantLabel />

                    {/* Message Content Flow (Synced with Artikel v4 renderer pipeline) */}
                    {msg.isError ? (
                      <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-3 space-y-2 text-body-xs">
                        <div className="flex items-center gap-2 text-destructive">
                          <AlertTriangle className="size-4 shrink-0" />
                          <span>{msg.content}</span>
                        </div>
                        {msg.failedPayload && (
                          <div className="pt-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={chatLoading}
                              onClick={() => handleRetry(msg.failedPayload!)}
                              className="h-7 text-body-xs font-semibold gap-1.5 border-destructive/30 hover:bg-destructive/10 text-foreground cursor-pointer"
                            >
                              <RefreshCw className={cn("size-3", chatLoading && "animate-spin")} />
                              <span>{t("tutorDrawer.retry")}</span>
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div
                        className="min-w-0 max-w-full wrap-break-word text-body-base text-foreground space-y-3"
                        data-content-lane="zyra-tutor"
                      >
                        {msg.parts && msg.parts.length > 0 ? (
                          <ArticleParts parts={msg.parts} visuals={msg.visuals} density="compact" />
                        ) : (
                          <AiMessageRenderer content={sanitizeAnswer(msg.content, msg.sources)} uiSpec={msg.uiSpec} canvasSpec={msg.canvasSpec} courseId={courseIdFromPath ?? undefined} />
                        )}
                        {msg.pythonStatus ? <p role="status" className="text-body-xs text-muted-foreground">{msg.pythonStatus}</p> : null}
                      {msg.pendingPython ? <Button size="sm" variant="outline" onClick={() => {
                        const result = msg.pendingPython!.apply(msg.pendingPython!.code, true);
                        setMessages((prev) => prev.map((m) => m.id === msg.id ? { ...m, pendingPython: undefined, pythonStatus: result === "applied" ? t("tutorDrawer.pythonApplied") : t("tutorDrawer.pythonClosed") } : m));
                      }}>{t("tutorDrawer.pythonApply")}</Button> : null}
                      {msg.workedExample && (
                          <ProductWorkedExample example={msg.workedExample} density="compact" />
                        )}
                        {!msg.parts?.length && msg.visuals && msg.visuals.length > 0 && (
                          <div className="space-y-3">
                            {msg.visuals.map((visual) => (
                              <ProductLearningVisual key={visual.id} visual={visual} />
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {msg.parts?.length && (msg.uiSpec || msg.canvasSpec) ? <AiMessageRenderer content="" uiSpec={msg.uiSpec} canvasSpec={msg.canvasSpec} courseId={courseIdFromPath ?? undefined} /> : null}

                    {msg.sources && msg.sources.length > 0 && (
                      <div className="mt-2.5 pt-2 border-t border-border/40 flex flex-wrap gap-1.5 items-center">
                        <span className="text-[10px] uppercase font-semibold text-muted-foreground">{t("tutorDrawer.sources")}</span>
                        {msg.sources.map((s, idx) => {
                          const cleanLabel = (s.label || "").trim();
                          const displayLabel = cleanLabel && cleanLabel !== s.id
                            ? cleanLabel.replace(/^(?:Materi|Konsep|Pembahasan):\s*/i, "").trim() || cleanLabel
                            : (s.id.startsWith("article-") || s.id.startsWith("product-"))
                              ? t("tutorDrawer.articleSource")
                              : (s.id.startsWith("diktat-") || s.id.startsWith("text-product-"))
                                ? t("tutorDrawer.diktatSource")
                                : (s.id.startsWith("quiz-review-") || s.id.startsWith("quiz-"))
                                  ? t("tutorDrawer.quizSource")
                                  : t("tutorDrawer.courseMaterialSource");
                          return (
                            <a
                              key={idx}
                              href={s.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-body-xs text-brand-primary hover:underline bg-brand-primary/10 px-2 py-0.5 rounded-md"
                            >
                              {displayLabel}
                            </a>
                          );
                        })}
                      </div>
                    )}

                    {isLastAiTurn && !chatLoading && !msg.isError && !!msg.followups?.length && (
                      <FollowUpChips
                        followups={msg.followups}
                        disabled={chatLoading || !attachmentsReady}
                        onSend={(followup) => void handleSend(
                          followup.prompt,
                          null,
                          assistantMode === "python" ? (followup.intent === "explain" ? "review" : "hint") : undefined,
                        )}
                      />
                    )}

                    {/* Copy message button */}
                    {msg.content && (
                      <div className="flex items-center gap-2 pt-1 text-muted-foreground">
                        <SdkButton
                          type="button"
                          onClick={() => handleCopyText(msg.id, msg.content)}
                          aria-label={t("tutorDrawer.copyMessage")}
                          title={t("tutorDrawer.copyMessage")}
                          className="inline-flex items-center gap-1 text-body-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer py-0.5 px-1.5 rounded-md hover:bg-muted"
                        >
                          {copiedMessageId === msg.id ? (
                            <>
                              <Check className="size-3 text-status-success" />
                              <span>{t("tutorDrawer.copiedLabel")}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="size-3" />
                              <span>{t("tutorDrawer.copy")}</span>
                            </>
                          )}
                        </SdkButton>
                      </div>
                    )}
                  </TutorAssistantSurface></div>
                );
              })}

              {chatLoading && (() => {
                const lastMessage = messages[messages.length - 1];
                const isStreamingVisibleText = Boolean(lastMessage && lastMessage.role === "ai" && lastMessage.content.length > 0);
                return (
                  <div role="status" className="flex items-center gap-2 text-muted-foreground text-body-xs p-2">
                    {!isStreamingVisibleText && (
                      <>
                        <Loader2 className="size-3.5 animate-spin text-brand-primary" />
                        <span>{workStep || t("tutorDrawer.thinking")}</span>
                        <WaitDuration locale={locale} />
                      </>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={handleStopStream}
                      className="px-2 text-destructive hover:bg-destructive/10"
                    >
                      {t("tutorDrawer.stop")}
                    </Button>
                  </div>
                );
              })()}
            </>
          )}
        </ZyraChatHistory>

        {assistantMode === "python" && codingBridge ? <div className="shrink-0 px-3 pb-1"><PythonPresets code={codingBridge.capture().context.code} hasError={["syntax_error", "runtime_error", "timeout"].includes(codingBridge.capture().context.execution?.status ?? "")} disabled={chatLoading} onSelect={handlePlaygroundPreset} /></div> : null}

        {/* Input Composer & Toolbar */}
        <ZyraChatComposer onPasteCapture={handlePaste} footer={<div className="mt-1 empty:hidden"><ZyraAllowanceSummary courseId={courseIdFromPath} onAccessTierChange={setZyraAccessTier} /></div>}>
            {imageInputEnabled && courseIdFromPath && (
              <ZyraAttachmentComposer
                key={attachmentComposerKey}
                ref={attachmentComposerRef}
                courseId={courseIdFromPath}
                sessionId={sessionId}
                disabled={chatLoading}
                hideStandaloneTrigger
                getDraftBody={() => inputVal}
                onRestoreDraftBody={(restoredBody) => {
                  setInputVal((current) => (current.length > 0 ? current : restoredBody));
                }}
                onSessionCreated={handleComposerSessionCreated}
                onAttachmentIdsChange={setAttachmentIds}
                onAttachmentsChange={setReadyAttachments}
                onAttachmentsReadyChange={setAttachmentsReady}
              />
            )}

            {activeQuotedContext && (
              <div
                data-zyra-quoted-context=""
                className="mb-2 flex min-w-0 max-w-full items-center justify-between gap-2 overflow-hidden border-l-2 border-brand-primary bg-muted/40 rounded-r-lg px-2.5 py-1.5 text-body-xs animate-in fade-in duration-150 motion-reduce:animate-none"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
                  <Quote className="size-3.5 shrink-0 text-brand-primary" aria-hidden="true" />
                  <p className="flex min-w-0 flex-1 items-baseline gap-1.5 text-body-xs">
                    {canUseMiddleTruncate(activeQuotedContextTitle) ? (
                      <MiddleTruncate
                        text={activeQuotedContextTitle}
                        className="font-semibold text-foreground"
                      />
                    ) : (
                      <span className="min-w-0 truncate font-semibold text-foreground" title={activeQuotedContextTitle}>
                        <MathText as="span" className="normal-case">{activeQuotedContextTitle}</MathText>
                      </span>
                    )}
                    <span className="min-w-0 shrink truncate italic text-muted-foreground">
                      &ldquo;<MathText className="normal-case">{activeQuotedContext.snippet}</MathText>&rdquo;
                    </span>
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => {
                    setActiveQuotedContext(null);
                    onClearQuotedContext?.();
                  }}
                  className="size-6 shrink-0 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={t("tutorDrawer.removeQuote")}
                >
                  <X className="size-3.5" aria-hidden="true" />
                </Button>
              </div>
            )}

            <ZyraComposerInput
              className="text-body-base"
              ref={textareaRef}
              value={inputVal}
              onChange={setInputVal}
              onSubmit={() => void handleSend()}
              aria-label={t("tutorDrawer.inputPlaceholder")}
              placeholder={t("tutorDrawer.inputPlaceholder")}
              disabled={chatLoading}
            />

            <div className="flex items-center justify-between gap-1 pt-1">
              <div className="flex items-center gap-1">
                {imageInputEnabled && courseIdFromPath && (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={chatLoading}
                      onClick={() => attachmentComposerRef.current?.openCameraDialog()}
                      aria-label={t("tutorDrawer.captureQuestion")}
                      title={t("tutorDrawer.captureQuestionShort")}
                      className="size-7 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                    >
                      <Camera className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      disabled={chatLoading}
                      onClick={() => attachmentComposerRef.current?.openFileDialog()}
                      aria-label={t("tutorDrawer.attachImagePaste")}
                      title={t("tutorDrawer.attachImageShort")}
                      className="size-7 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                    >
                      <Paperclip className="size-3.5" />
                    </Button>
                  </>
                )}
                <ZyraMathPalette onInsert={handleInsertSnippet} disabled={chatLoading} />
                <SegmentedControl aria-label={t("tutorDrawer.assistantMode")} value={assistantMode} onValueChange={(mode) => { setAssistantMode(mode as "python" | "tutor"); setActiveMode("chat"); }} className="inline-flex items-center rounded-lg bg-muted/50 p-0.5">
                  <SegmentedControlItem value="python" disabled={!codingBridge || chatLoading} className="rounded-md px-2 py-1 text-body-xs data-checked:bg-background data-checked:text-foreground data-checked:shadow-2xs focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50" title={!codingBridge ? t("tutorDrawer.pythonOpen") : undefined}>Python</SegmentedControlItem>
                  <SegmentedControlItem value="tutor" disabled={chatLoading} className="rounded-md px-2 py-1 text-body-xs data-checked:bg-background data-checked:text-foreground data-checked:shadow-2xs focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50">Tutor</SegmentedControlItem>
                </SegmentedControl>
              </div>

              <div className="flex items-center gap-2">
                {zyraAccessTier === "free" && (
                  <Link
                    href="/plans"
                    className="shrink-0 text-body-xs font-semibold text-brand-primary hover:underline"
                  >
                    {t("tutorDrawer.fullFeatures")}
                  </Link>
                )}
                {assistantMode === "python" && codingBridge && !activeQuotedContext && (
                  <Button type="button" variant="outline" size="sm" className="h-8 text-body-sm" disabled={chatLoading || !attachmentsReady || (!inputVal.trim() && attachmentIds.length === 0)} onClick={() => void handleSend(undefined, null, "generate")}>{t("tutorDrawer.pythonGenerate")}</Button>
                )}
                <ZyraSendButton
                  onClick={() => void handleSend()}
                  disabled={chatLoading || !attachmentsReady || (!inputVal.trim() && !activeQuotedContext && attachmentIds.length === 0)}
                  label={t("tutorDrawer.sendMessage")}
                />
              </div>
            </div>
        </ZyraChatComposer>

        {/* Micro-apps Modal View (Flashcards / Practice Quiz) */}
        {activityOpen && (
          <div className="absolute inset-0 z-50 flex flex-col bg-background p-4 animate-in fade-in duration-200">
            <div className="flex items-center justify-between border-b border-border pb-3 mb-4">
              <span className="font-heading text-body-base font-bold">
                {activeAction === "flashcards" ? t("tutorDrawer.flashcardsTitle") : t("tutorDrawer.quickQuizTitle")}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => setActiveAction("none")}
                aria-label={t("tutorDrawer.closeActivity")}
              >
                <X className="size-4" />
              </Button>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center p-4">
              {activeAction === "flashcards" ? (
                <div className="w-full max-w-sm space-y-3">
                <div
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest("button, a, input, textarea, select, [role='button']")) return;
                    setActionFlipped(!actionFlipped);
                  }}
                  className="w-full cursor-pointer text-left [perspective:1000px]"
                >
                  <div
                    className={cn(
                      "grid aspect-4/3 w-full [transform-style:preserve-3d] transition-transform duration-[400ms] ease-[var(--ease-in-out)] motion-reduce:[transform:none] motion-reduce:transition-opacity motion-reduce:duration-[160ms]",
                      actionFlipped && "[transform:rotateY(180deg)]"
                    )}
                  >
                    <div
                      aria-hidden={actionFlipped}
                      inert={actionFlipped}
                      className={cn(
                        "[grid-area:1/1] min-h-[12rem] overflow-y-auto rounded-2xl border border-border bg-card p-6 flex flex-col items-center justify-center text-center shadow-lg [backface-visibility:hidden] transition-opacity duration-[160ms] motion-reduce:[transform:none]",
                        actionFlipped ? "motion-reduce:opacity-0" : "motion-reduce:opacity-100"
                      )}
                    >
                      <span className="text-body-xs font-semibold text-muted-foreground uppercase mb-2">
                        {t("tutorDrawer.question")}
                      </span>
                      <div className="font-heading text-body-base text-foreground font-semibold min-w-0 max-w-full">
                        <MarkdownRenderer
                          content={normalizeTutorMathMarkdown(String(actionData[actionIndex]?.front ?? ""))}
                          density="compact"
                        />
                      </div>
                      <span className="mt-(--related-gap) text-body-xs text-muted-foreground">{t("tutorDrawer.flipCardHint")}</span>
                    </div>
                    <div
                      aria-hidden={!actionFlipped}
                      inert={!actionFlipped}
                      className={cn(
                        "[grid-area:1/1] min-h-[12rem] overflow-y-auto rounded-2xl border border-border bg-card p-6 flex flex-col items-center justify-center text-center shadow-lg [backface-visibility:hidden] [transform:rotateY(180deg)] transition-opacity duration-[160ms] motion-reduce:[transform:none]",
                        actionFlipped ? "motion-reduce:opacity-100" : "motion-reduce:opacity-0"
                      )}
                    >
                      <span className="text-body-xs font-semibold text-muted-foreground uppercase mb-2">
                        {t("tutorDrawer.answerOrExplanation")}
                      </span>
                      <div className="font-heading text-body-base text-foreground font-semibold min-w-0 max-w-full">
                        <MarkdownRenderer
                          content={normalizeTutorMathMarkdown(String(actionData[actionIndex]?.back ?? ""))}
                          density="compact"
                        />
                      </div>
                      <span className="mt-(--related-gap) text-body-xs text-muted-foreground">{t("tutorDrawer.flipCardHint")}</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  aria-pressed={actionFlipped}
                  onClick={() => setActionFlipped(!actionFlipped)}
                  className="inline-flex h-9 w-full cursor-pointer items-center justify-center rounded-md border border-border bg-background px-3 text-body-sm font-medium text-foreground transition-[opacity,background-color,border-color,color,transform] duration-150 ease-[var(--ease-out)] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t("tutorDrawer.flipCardHint")}
                </button>
                </div>
              ) : (
                <div className="w-full max-w-sm space-y-4">
                  <div className="font-heading text-body-base font-semibold min-w-0 max-w-full">
                    <MarkdownRenderer
                      content={normalizeTutorMathMarkdown(String(actionData[actionIndex]?.question ?? ""))}
                      density="compact"
                    />
                  </div>
                  <div className="space-y-2">
                    {actionData[actionIndex]?.options?.map((opt: string, optIdx: number) => (
                      <SdkButton
                        key={optIdx}
                        type="button"
                        onClick={() => setActionSelectedAnswer(optIdx)}
                        className={cn(
                          "w-full text-left p-3 rounded-xl border text-body-sm font-medium transition-[background-color,border-color,transform,scale] duration-[160ms] ease-[var(--ease-out)] active:scale-[0.98] motion-reduce:active:scale-100",
                          actionSelectedAnswer === optIdx
                            ? "border-brand-primary bg-brand-primary/10 text-brand-primary"
                            : "border-border bg-card hover:bg-muted/50"
                        )}
                      >
                        <MathText>{normalizeTutorMathMarkdown(String(opt ?? ""))}</MathText>
                      </SdkButton>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-border pt-3 mt-4">
              <span className="text-body-xs text-muted-foreground">
                {t("tutorDrawer.itemCount", { current: actionIndex + 1, total: actionData.length })}
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={actionIndex === 0}
                  onClick={() => {
                    setActionIndex(actionIndex - 1);
                    setActionFlipped(false);
                    setActionSelectedAnswer(null);
                  }}
                >
                  {t("tutorDrawer.previous")}
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    if (actionIndex < actionData.length - 1) {
                      setActionIndex(actionIndex + 1);
                      setActionFlipped(false);
                      setActionSelectedAnswer(null);
                    } else {
                      toast.success(t("tutorDrawer.activityDone"));
                      setActiveAction("none");
                    }
                  }}
                >
                  {actionIndex === actionData.length - 1 ? t("tutorDrawer.done") : t("tutorDrawer.next")}
                </Button>
              </div>
            </div>
          </div>
        )}
        </div>
      </aside>
    </>
  );
}
