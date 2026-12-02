"use client";


import { getMyZyraAppearance } from "@/app/(student)/profile/edit/zyra-appearance-action";
import { TutorAppearanceContext } from "./tutor-message-frame";
import * as React from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { peekRestoredCameraPayload, ZYX_CAMERA_RESTORED_EVENT } from "@/lib/native/camera-recovery";
import {
  readPersistedZyraDrawerOpen,
  savePersistedZyraDrawerOpen,
} from "@/lib/zyra/drawer-persistence";
import type { TutorMode } from "./tutor-drawer-view";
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
  canOpenZyra: boolean;
  zyraTarget: "drawer" | "inline";
  drawerControlsId: string | undefined;
  toggleChat: () => void;
  preloadDrawer: () => void;
  avatarId: string | null;
  openChatWithQuestion: (question: string, quotedContext?: ZyraQuotedContext | null) => void;
  close: () => void;
  isOpen: boolean;
  activeMode: TutorMode;
  /** When true the Zyra launcher and drawer are suppressed (e.g. during an active quiz). */
  suppressPet: boolean;
  setSuppressPet: (v: boolean) => void;
}

const TutorContext = React.createContext<TutorContextType | undefined>(undefined);

const noopTutorContext: TutorContextType = {
  openExplain: () => {},
  openMistake: () => {},
  openStudyPlan: () => {},
  openChat: () => {},
  canOpenZyra: false,
  zyraTarget: "drawer",
  drawerControlsId: undefined,
  toggleChat: () => {},
  preloadDrawer: () => {},
  avatarId: null,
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

export function TutorProvider({ children }: { children: React.ReactNode }) {
  const realPathname = usePathname();
  const tour = useOnboardingTour();
  const experience = useStudentExperience();
  const pathname = experience.pathname ?? realPathname;
  const courseIdFromPath = pathname?.startsWith("/courses/") ? pathname.split("/")[2] : null;
  const isCourseDiscussion = Boolean(courseIdFromPath && pathname?.endsWith("/discussions"));

  const [isOpen, setIsOpen] = React.useState(false);
  const [hasOpened, setHasOpened] = React.useState(false);
  const [isDrawerMounted, setIsDrawerMounted] = React.useState(false);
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
  const canOpenZyra = Boolean(
    courseIdFromPath &&
    !isCourseDiscussion &&
    !pathname?.includes("/live/host") &&
    !pathname?.endsWith("/daftar") &&
    !suppressPet,
  );
  const launcherRef = React.useRef<HTMLElement | null>(null);

  const [koId, setKoId] = React.useState<string | null>(null);
  const [questionId, setQuestionId] = React.useState<string | null>(null);
  const [userAnswer, setUserAnswer] = React.useState<string | null>(null);
  const [explainMode, setExplainMode] = React.useState<"content" | "analogy" | "simplification">("content");
  const [initialQuestion, setInitialQuestion] = React.useState<string | null>(null);
  const [quotedContext, setQuotedContext] = React.useState<ZyraQuotedContext | null>(null);
  const playgroundBridge = React.useSyncExternalStore(subscribePlaygroundBridge, getPlaygroundBridge, () => null);
  const zyraTarget = playgroundBridge?.openInline && playgroundBridge.courseId === courseIdFromPath ? "inline" : "drawer";
  // The lazy drawer view stays loaded, but its panel unmounts after closing.
  const drawerControlsId = zyraTarget === "drawer" && isDrawerMounted ? "zyra-tutor-drawer" : undefined;
  const routeChatToPlayground = React.useCallback((question?: string, quote?: ZyraQuotedContext | null) => {
    if (!openPlaygroundInline(courseIdFromPath, question, quote)) return false;
    launcherRef.current = null;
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
    const launcher = launcherRef.current;
    launcherRef.current = null;
    const active = document.activeElement;
    const focusWasInDrawerOrLost =
      !active ||
      active === document.body ||
      active === document.documentElement ||
      Boolean(active.closest("#zyra-tutor-drawer"));
    if (!focusWasInDrawerOrLost) return;
    if (!launcher && !active?.closest("#zyra-tutor-drawer")) return;

    const visibleLauncher = launcher?.isConnected && launcher.getClientRects().length > 0
      ? launcher
      : Array.from(document.querySelectorAll<HTMLButtonElement>('button[data-tour="zyra"]'))
        .find((button) => button.isConnected && button.getClientRects().length > 0);
    visibleLauncher?.focus({ preventScroll: true });
  }, []);

  const toggleChat = React.useCallback(() => {
    if (zyraTarget === "drawer" && isOpen) {
      close();
    } else if (canOpenZyra) {
      const active = document.activeElement;
      launcherRef.current = active instanceof HTMLElement && active.matches('[data-tour="zyra"]') ? active : null;
      openChat();
    }
  }, [canOpenZyra, close, isOpen, openChat, zyraTarget]);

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
    experience.mode !== "demo" && canOpenZyra && !isAssessmentRoute,
  );

  React.useEffect(() => {
    if (suppressPet && isOpen) {
      launcherRef.current = null;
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
        canOpenZyra,
        zyraTarget,
        drawerControlsId,
        toggleChat,
        preloadDrawer: preloadTutorDrawer,
        avatarId: appearance.avatarId,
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

        {(isOpen || hasOpened) && (
          <TutorAppearanceContext.Provider value={appearance}>
            <TutorDrawerView
              isOpen={isOpen && !suppressPet}
              onClose={close}
              onPanelMountChange={setIsDrawerMounted}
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
          </TutorAppearanceContext.Provider>
        )}
      </div>
    </TutorContext.Provider>
  );
}
