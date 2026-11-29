"use client";

import { getMyZyraAppearance } from "@/app/(student)/profile/edit/zyra-appearance-action";
import { TutorAppearanceContext } from "./tutor-message-frame";
import * as React from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { MessageSquareText } from "lucide-react";
import { ZyraFloatingPet } from "@/components/course/zyra-floating-pet";
import { getTutorCapabilities } from "@/lib/tutor-capabilities";
import { peekRestoredCameraPayload, ZYX_CAMERA_RESTORED_EVENT } from "@/lib/native/camera-recovery";
import {
  readPersistedZyraDrawerOpen,
  savePersistedZyraDrawerOpen,
} from "@/lib/zyra/drawer-persistence";
import type { TutorMode } from "./tutor-drawer-view";
import { Button } from "@ui-sdk/react/button";
import { getPlaygroundBridge, openPlaygroundInline, subscribePlaygroundBridge } from "@/components/coding/playground-bridge";

import { useStudentExperience } from "@/components/student-experience-provider";
import { useAssessmentFocus } from "@/components/navigation/assessment-focus";
import { useOnboardingTour } from "@/components/onboarding/tour-context";

export type { TutorMode };

export interface ZyraQuotedContext {
  title?: string;
  sectionTitle?: string;
  snippet: string;
  blockType?: string;
  surroundingText?: string;
  intent?: "define" | "simplify" | "step_by_step" | "intuition" | "custom";
}

export interface TutorContextType {
  openExplain: (koId: string, initialMode?: "content" | "analogy" | "simplification") => void;
  openMistake: (questionId: string, userAnswer: string) => void;
  openStudyPlan: () => void;
  openChat: () => void;
  openChatWithQuestion: (question: string, quotedContext?: ZyraQuotedContext | null) => void;
  close: () => void;
  isOpen: boolean;
  activeMode: TutorMode;
  /** When true the floating pet and drawer are suppressed (e.g. during an active quiz). */
  suppressPet: boolean;
  setSuppressPet: (v: boolean) => void;
}

const TutorContext = React.createContext<TutorContextType | undefined>(undefined);

const noopTutorContext: TutorContextType = {
  openExplain: () => {},
  openMistake: () => {},
  openStudyPlan: () => {},
  openChat: () => {},
  openChatWithQuestion: () => {},
  close: () => {},
  isOpen: false,
  activeMode: null,
  suppressPet: true,
  setSuppressPet: () => {},
};

export function useTutor() {
  const context = React.useContext(TutorContext);
  return context ?? noopTutorContext;
}

const TutorDrawerView = dynamic(
  () => import("./tutor-drawer-view").then((mod) => mod.TutorDrawerView),
  {
    ssr: false,
    loading: () => null,
  }
);

function preloadTutorDrawer() {
  void import("./tutor-drawer-view").catch(() => {});
}

const LEGACY_WELCOME =
  "Halo! Aku Zyra, asisten belajar buatan Zyx. Tanyakan apa saja seputar materi kuliah atau soal latihan, aku siap membimbingmu dengan pendekatan Socratic!";
const CLEAN_WELCOME = "Halo! Aku Zyra. Tanyakan materi kuliah atau soal latihan yang ingin kamu bahas.";

function ZyraWelcomeCopyGuard({ children }: { children: React.ReactNode }) {
  const rootRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const normalizeWelcome = () => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        if (node.nodeValue?.includes(LEGACY_WELCOME)) {
          node.nodeValue = node.nodeValue.replace(LEGACY_WELCOME, CLEAN_WELCOME);
        }
        node = walker.nextNode();
      }
    };

    normalizeWelcome();
    const observer = new MutationObserver(normalizeWelcome);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);

  return <div ref={rootRef} className="contents">{children}</div>;
}

export function TutorProvider({ children }: { children: React.ReactNode }) {
  const realPathname = usePathname();
  const tour = useOnboardingTour();
  const experience = useStudentExperience();
  const pathname = experience.pathname ?? realPathname;
  const courseIdFromPath = pathname?.startsWith("/courses/") ? pathname.split("/")[2] : null;
  const isCourseDiscussion = Boolean(courseIdFromPath && pathname?.endsWith("/discussions"));
  const caps = getTutorCapabilities(courseIdFromPath);

  const [isOpen, setIsOpen] = React.useState(false);
  const [hasOpened, setHasOpened] = React.useState(false);
  React.useEffect(() => {
    if (isOpen) setHasOpened(true);
  }, [isOpen]);
  const [appearance, setAppearance] = React.useState<React.ContextType<typeof TutorAppearanceContext>>({skinId: null, avatarId: null});
  React.useEffect(() => {
    if (experience.mode === "demo" || isCourseDiscussion || !realPathname?.startsWith("/courses/")) return;
    let active = true;
    void getMyZyraAppearance().then(value => { if (active) setAppearance(value); }).catch(() => {});
    return () => { active = false; };
  }, [experience.mode, isCourseDiscussion, realPathname]);
  const [activeMode, setActiveMode] = React.useState<TutorMode>(null);
  const [pageSuppressesPet, setSuppressPet] = React.useState(false);
  const focused = useAssessmentFocus();
  const suppressPet = pageSuppressesPet || focused;

  const [koId, setKoId] = React.useState<string | null>(null);
  const [questionId, setQuestionId] = React.useState<string | null>(null);
  const [userAnswer, setUserAnswer] = React.useState<string | null>(null);
  const [explainMode, setExplainMode] = React.useState<"content" | "analogy" | "simplification">("content");
  const [initialQuestion, setInitialQuestion] = React.useState<string | null>(null);
  const [quotedContext, setQuotedContext] = React.useState<ZyraQuotedContext | null>(null);
  const playgroundBridge = React.useSyncExternalStore(subscribePlaygroundBridge, getPlaygroundBridge, () => null);
  const routeChatToPlayground = React.useCallback((question?: string, quote?: ZyraQuotedContext | null) => {
    if (!openPlaygroundInline(courseIdFromPath, question, quote)) return false;
    setIsOpen(false);
    setActiveMode(null);
    setInitialQuestion(null);
    setQuotedContext(null);
    setKoId(null);
    setQuestionId(null);
    setUserAnswer(null);
    return true;
  }, [courseIdFromPath]);

  const openExplain = React.useCallback(
    (id: string, initialMode: "content" | "analogy" | "simplification" = "content") => {
      if (suppressPet) return;
      setKoId(id);
      setQuestionId(null);
      setUserAnswer(null);
      setQuotedContext(null);
      setExplainMode(initialMode);
      setActiveMode("explain");
      setIsOpen(true);
    },
    [suppressPet]
  );

  const openMistake = React.useCallback(
    (qId: string, answerText: string) => {
      if (suppressPet) return;
      setKoId(null);
      setQuestionId(qId);
      setUserAnswer(answerText);
      setQuotedContext(null);
      setActiveMode("mistake");
      setIsOpen(true);
    },
    [suppressPet]
  );

  const openStudyPlan = React.useCallback(() => {
    if (suppressPet) return;
    setKoId(null);
    setQuestionId(null);
    setUserAnswer(null);
    setQuotedContext(null);
    setActiveMode("study-plan");
    setIsOpen(true);
  }, [suppressPet]);

  const openChat = React.useCallback(() => {
    if (suppressPet) return;
    if (routeChatToPlayground()) return;
    setKoId(null);
    setQuestionId(null);
    setUserAnswer(null);
    setActiveMode("chat");
    setIsOpen(true);
  }, [suppressPet, routeChatToPlayground]);

  const openChatWithQuestion = React.useCallback(
    (question: string, quote?: ZyraQuotedContext | null) => {
      if (suppressPet) return;
      if (routeChatToPlayground(question, quote)) return;
      setKoId(null);
      setQuestionId(null);
      setUserAnswer(null);
      setQuotedContext(quote ?? null);
      setInitialQuestion(question);
      setActiveMode("chat");
      setIsOpen(true);
    },
    [suppressPet, routeChatToPlayground]
  );

  React.useEffect(() => {
    // A mounted Playground takes over a chat left open during navigation.
    if (!suppressPet && isOpen && activeMode === "chat" && playgroundBridge?.courseId === courseIdFromPath && playgroundBridge.openInline) routeChatToPlayground();
  }, [activeMode, courseIdFromPath, isOpen, playgroundBridge, routeChatToPlayground, suppressPet]);

  const close = React.useCallback(() => {
    setIsOpen(false);
    setActiveMode(null);
    setInitialQuestion(null);
    setQuotedContext(null);
  }, []);

  React.useEffect(() => {
    if (tour.active) close();
  }, [tour.active, close]);

  const [hydratedDrawerCourseId, setHydratedDrawerCourseId] = React.useState<string | null>(null);
  const isAssessmentRoute = Boolean(
    pathname &&
      (pathname.includes("/quiz") ||
        pathname.includes("/simulasi") ||
        pathname.includes("/exam") ||
        pathname.includes("/tryout")),
  );
  const canPersistDrawerOpen = Boolean(
    experience.mode !== "demo" &&
      courseIdFromPath &&
      !isCourseDiscussion &&
      !isAssessmentRoute &&
      !pathname?.includes("/live/host") &&
      !pathname?.endsWith("/daftar") &&
      !suppressPet,
  );

  React.useEffect(() => {
    if (suppressPet && isOpen) {
      setIsOpen(false);
    }
  }, [isOpen, suppressPet]);

  React.useEffect(() => {
    if (tour.blocking || !canPersistDrawerOpen || !courseIdFromPath) return;
    if (hydratedDrawerCourseId === courseIdFromPath) return;
    if (!isOpen && readPersistedZyraDrawerOpen(courseIdFromPath)) {
      openChat();
    }
    setHydratedDrawerCourseId(courseIdFromPath);
  }, [tour.blocking, canPersistDrawerOpen, courseIdFromPath, hydratedDrawerCourseId, isOpen, openChat]);

  React.useEffect(() => {
    if (tour.blocking || !canPersistDrawerOpen || !courseIdFromPath) return;
    if (hydratedDrawerCourseId !== courseIdFromPath) return;
    savePersistedZyraDrawerOpen(courseIdFromPath, isOpen && activeMode === "chat");
  }, [tour.blocking, activeMode, canPersistDrawerOpen, courseIdFromPath, hydratedDrawerCourseId, isOpen]);

  React.useEffect(() => {
    if (tour.blocking || !courseIdFromPath) return;
    const reopenForRestoredPhoto = () => {
      const pending = peekRestoredCameraPayload(
        (target) => target.surface === "zyra" && target.courseId === courseIdFromPath,
      );
      if (!pending) return;
      openChat();
    };
    reopenForRestoredPhoto();
    window.addEventListener(ZYX_CAMERA_RESTORED_EVENT, reopenForRestoredPhoto);
    return () => window.removeEventListener(ZYX_CAMERA_RESTORED_EVENT, reopenForRestoredPhoto);
  }, [tour.blocking, courseIdFromPath, openChat]);

  return (
    <TutorContext.Provider
      value={{
        openExplain,
        openMistake,
        openStudyPlan,
        openChat,
        openChatWithQuestion,
        close,
        isOpen,
        activeMode,
        suppressPet,
        setSuppressPet,
      }}
    >
      <div className="relative flex min-h-screen w-full flex-row overflow-x-clip bg-background">
        <TutorAppearanceContext.Provider value={appearance}>{children}</TutorAppearanceContext.Provider>

        {pathname?.startsWith("/courses/") &&
          !isCourseDiscussion &&
          !pathname.includes("/live/host") &&
          !pathname.endsWith("/daftar") &&
          !suppressPet &&
          !isOpen &&
          (caps.pet ? (
            <div className="contents" onPointerEnter={preloadTutorDrawer} onPointerDownCapture={preloadTutorDrawer} onFocusCapture={preloadTutorDrawer}>
              <ZyraFloatingPet cosmeticId={appearance.avatarId} state="idle" onOpen={openChat} />
            </div>
          ) : (
            <Button
              type="button"
              data-tour="zyra"
              onClick={openChat}
              onPointerEnter={preloadTutorDrawer}
              onPointerDown={preloadTutorDrawer}
              onFocus={preloadTutorDrawer}
              aria-label="Tanya Zyra"
              title="Tanya Zyra"
              className="group fixed bottom-6 right-6 z-40 flex size-14 items-center justify-center rounded-full bg-brand-primary text-primary-foreground shadow-lg shadow-brand-primary/30 transition-all hover:scale-105 hover:bg-brand-primary/95 active:scale-95 md:bottom-8 md:right-8"
            >
              <MessageSquareText className="size-6 transition-transform duration-150 group-hover:scale-105" />
              <span className="pointer-events-none absolute right-full mr-3 hidden whitespace-nowrap rounded-lg bg-foreground px-2.5 py-1.5 text-body-xs font-semibold text-background opacity-0 shadow-md transition-opacity group-hover:opacity-100 md:block">
                Tanya Zyra
              </span>
            </Button>
          ))}

        {(isOpen || hasOpened) && (
          <TutorAppearanceContext.Provider value={appearance}><ZyraWelcomeCopyGuard>
            <TutorDrawerView
              isOpen={isOpen && !suppressPet}
              onClose={close}
              activeMode={activeMode}
              setActiveMode={setActiveMode}
              koId={koId}
              questionId={questionId}
              userAnswer={userAnswer}
              explainMode={explainMode}
              initialQuestion={initialQuestion}
              onClearInitialQuestion={() => setInitialQuestion(null)}
              quotedContext={quotedContext}
              onClearQuotedContext={() => setQuotedContext(null)}
            />
          </ZyraWelcomeCopyGuard></TutorAppearanceContext.Provider>
        )}
      </div>
    </TutorContext.Provider>
  );
}
