"use client";

import { LiveCodingExercise } from "@/components/coding/live-coding-exercise";
import { MarkdownRenderer } from "@/components/course/markdown-renderer";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useMutation } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { useLocale } from "next-intl";
import { useTranslations } from "@/lib/i18n/client";
import { toast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, Play } from "lucide-react";
import { useLiveQuizSocket } from "@/components/live/use-live-quiz-socket";
import { quizOptionClasses, quizOptionLetterClasses } from "@/components/course/quiz-option-styles";
import type { QuizOptionState } from "@/components/course/quiz-option-styles";
import { CoursePageShell } from "@/components/course/course-page-shell";
import { MathText } from "@/components/course/math-text";
import { QuestionSourceCitation } from "@/components/course/question-source-citation";
// Fixture import removed
import { getCourseAction } from "@/app/(student)/dashboard/actions";
import { cn } from "@/lib/utils";
import { normalizeLocale } from "@/lib/i18n/locale";

interface JoinResponse {
  sessionId: string;
  token: string;
  wsUrl: string;
  sessionState: string;
}

type ViewPhase = "join" | "live";

import { useStudentExperience } from "@/components/student-experience-provider";
import { useHideMobileBottomNav } from "@/components/navigation";

export default function LiveStudentPage() {
  useHideMobileBottomNav(true);
  const experience = useStudentExperience();
  const t = useTranslations("studentExtras.live");
  const locale = normalizeLocale(useLocale()) ?? "id";
  const connectionLocale = useRef(locale);
  useEffect(() => { connectionLocale.current = locale; }, [locale]);
  const { id } = useParams<{ id: string }>();
  const courseId = experience.mode === "demo" ? experience.selectedCourseId! : id;
  const [course, setCourse] = useState<any>(undefined);

  useEffect(() => {
    if (experience.mode === "demo") { setCourse(experience.courses?.find(course => course.id === courseId)); return; }
    getCourseAction(courseId).then(setCourse).catch(console.error);
  }, [courseId, experience.mode, experience.courses]);

  const title = course ? t("courseLiveTitle", { course: course.title }) : t("title");

  const [liveSessionId, setLiveSessionId] = useState("");
  const [phase, setPhase] = useState<ViewPhase>("join");
  const [code, setCode] = useState("");
  const joiningRef = useRef(false);
  const joinMutation = useMutation({
    mutationKey: [...queryKeys.live.sessions(courseId), "join"],
    mutationFn: async (payload: { code: string; courseId: string; locale: string }) => {
      const res = await fetch("/api/live/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return null;
      return (await res.json()) as JoinResponse;
    },
    retry: false,
    networkMode: "always",
  });
  const joining = joinMutation.isPending;
  const joinAsync = joinMutation.mutateAsync;
  const [wsFullUrl, setWsFullUrl] = useState<string | null>(null);

  // Student join tokens expire after 60s; re-mint a fresh signed URL on every
  // reconnect instead of replaying the expired one.
  const refreshConnectionUrl = useCallback(async () => {
    try {
      if (experience.mode === "demo") return null;
      const data = await joinAsync({ code: code.trim().toUpperCase(), courseId, locale: connectionLocale.current });
      return data ? `${data.wsUrl}?token=${data.token}` : null;
    } catch {
      throw new Error(t("connectionFailed"));
    }
  }, [code, courseId, t, experience.mode, joinAsync]);

  const { state, sendAnswer } = useLiveQuizSocket(
    phase === "live" ? wsFullUrl : null,
    refreshConnectionUrl
  );

  const handleJoin = useCallback(async () => {
    if (joining || joiningRef.current) return;
    const trimmedCode = code.trim().toUpperCase();
    if (trimmedCode.length !== 6) {
      toast.error(t("invalidCode"));
      return;
    }
    if (experience.mode === "demo") { toast.error(t("joinFailed")); return; }
    joiningRef.current = true;
    try {
      const data = await joinAsync({ code: trimmedCode, courseId, locale });
      if (!data) throw new Error(t("joinFailed"));
      const wsEndpoint = `${data.wsUrl}?token=${data.token}`;
      setLiveSessionId(data.sessionId);
      setWsFullUrl(wsEndpoint);
      setPhase("live");
    } catch {
      toast.error(t("joinFailed"));
    } finally {
      joiningRef.current = false;
    }
  }, [code, courseId, locale, t, experience.mode, joining, joinAsync]);

  if (!process.env.NEXT_PUBLIC_REALTIME_URL) {
    return (
      <CoursePageShell title={title} icon={Play}>
        <div className="max-w-md border-t border-border/55 py-(--group-gap)">
          <Play className="mb-2 size-5 text-muted-foreground" aria-hidden />
          <h3 className="font-heading text-body-base font-bold text-foreground">
            {t("noSessionTitle")}
          </h3>
          <p className="mt-1 text-body-xs text-muted-foreground leading-relaxed">
            {t("noSessionDescription")}
          </p>
        </div>
      </CoursePageShell>
    );
  }

  if (phase === "join") {
    return (
      <CoursePageShell title={title} icon={Play}>
        <div className="max-w-md space-y-(--related-gap) py-(--group-gap)">
          <h2 className="font-heading text-body-base font-semibold text-foreground">{t("joinTitle")}</h2>
          <div className="flex items-center gap-2">
            <Input
              className="min-w-0 flex-1 font-mono text-body-sm tracking-widest uppercase"
              aria-label={t("sessionCode")}
              placeholder={t("sessionCodePlaceholder")}
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.repeat) void handleJoin(); }}
              autoFocus
            />
            <Button
              onClick={handleJoin}
              disabled={code.trim().length === 0}
              isLoading={joining}
              className="h-9 shrink-0"
            >
              {t("join")}
            </Button>
          </div>
        </div>
      </CoursePageShell>
    );
  }

  return (
    <CoursePageShell title={title} icon={Play}>
      <LiveView
        courseId={courseId}
        sessionId={liveSessionId}
        state={state}
        sendAnswer={sendAnswer}
      />
    </CoursePageShell>
  );
}

// ── Live view (after joining) ────────────────────────────────────────────────

interface LiveViewProps {
  courseId: string;
  sessionId: string;
  state: ReturnType<typeof useLiveQuizSocket>["state"];
  sendAnswer: (qi: number, choice: number) => void;
}

function LiveView({ state, sendAnswer, courseId, sessionId }: LiveViewProps) {
  const t = useTranslations("studentExtras.live");
  const {
    connectionStatus,
    sessionState,
    participantCount,
    currentQuestion,
    myAnswer,
    countdown,
    revealCorrectIndex,
    top10,
    yourRank,
    yourScore,
    finalBoard,
  } = state;
  const connectionLabelKeys = {
    connected: "connected",
    disconnected: "disconnected",
    connecting: "connecting",
    reconnecting: "reconnecting",
  } as const;
  const connectionLabel = t(connectionLabelKeys[connectionStatus]);
  const questionPosition = currentQuestion && (currentQuestion.total > 0
    ? t("questionPosition", { current: currentQuestion.questionIndex + 1, total: currentQuestion.total })
    : t("question", { number: currentQuestion.questionIndex + 1 }));

  const handleAnswer = useCallback(
    (choice: number) => {
      if (myAnswer !== null || !currentQuestion) return;
      sendAnswer(currentQuestion.questionIndex, choice);
    },
    [myAnswer, currentQuestion, sendAnswer]
  );

  return (
    <div className="mx-auto max-w-xl space-y-(--related-gap) py-(--compact-gap)">
      {/* Connection dot */}
      <div className="flex items-center justify-end gap-2 border-b border-border/55 pb-(--compact-gap)" role="status">
        <span className="text-body-xs text-muted-foreground">{connectionLabel}</span>
        <span
          className={cn(
            "size-2 rounded-full",
            connectionStatus === "connected"
              ? "bg-status-success"
              : "animate-pulse bg-status-warning"
          )}
          aria-hidden
        />
      </div>

      {/* Lobby wait */}
      {sessionState === "lobby" && (
        <div className="flex flex-col items-center gap-2 py-(--section-gap)">
          <Loader2 className="size-6 animate-spin text-muted-foreground" />
          <p className="text-body-base font-medium text-foreground">{t("waitingLobby")}</p>
          <p className="text-body-sm text-muted-foreground tabular-nums">
            {t("participantsJoined", { count: participantCount })}
          </p>
        </div>
      )}

      {/* Question */}
      {(sessionState === "question" || sessionState === "reveal") && currentQuestion && (
        <div className="mx-auto max-w-xl space-y-(--related-gap)">
          {/* Countdown */}
          <div className="flex items-center justify-between">
            <span className="text-body-sm text-muted-foreground tabular-nums" aria-label={questionPosition ?? undefined}>
              {questionPosition}
            </span>
            {sessionState === "question" && (
              <span
                className={cn(
                  "text-body-sm font-semibold tabular-nums transition-colors duration-300",
                  countdown <= 5 ? "text-status-error" : "text-foreground"
                )}
                aria-label={t("timeRemaining", { seconds: countdown })}
              >
                {countdown}
              </span>
            )}
          </div>

          {currentQuestion.coding ? <LiveCodingExercise key={`${sessionId}:${currentQuestion.questionIndex}`} courseId={courseId} sessionId={sessionId} questionIndex={currentQuestion.questionIndex} coding={currentQuestion.coding} closed={sessionState !== "question" || countdown <= 0} /> : <MarkdownRenderer content={currentQuestion.prompt} />}

          <ul className="space-y-2">
            {currentQuestion.options.map((opt, i) => {
              let optState: QuizOptionState = "idle";
              if (sessionState === "reveal") {
                if (i === revealCorrectIndex) optState = "correct";
                else if (i === myAnswer) optState = "wrong";
              } else if (myAnswer === i) {
                optState = "selected";
              }

              const locked = myAnswer !== null || sessionState === "reveal";

              return (
                <li key={i}>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => handleAnswer(i)}
                    className={cn(
                      quizOptionClasses(optState, "min-h-11 items-start py-3 font-normal"),
                      locked && "opacity-60 pointer-events-none"
                    )}
                  >
                    <span className={quizOptionLetterClasses(optState)}>
                      {String.fromCharCode(65 + i)}
                    </span>
                    <MathText className="min-w-0 flex-1 wrap-break-word text-left text-body-base" as="span">{opt}</MathText>
                  </button>
                </li>
              );
            })}
          </ul>
          {sessionState === "reveal" && <p className="text-body-sm font-semibold text-status-success">{t("revealCorrectAnswer")}</p>}
          <QuestionSourceCitation origin={currentQuestion.origin} sourceEventName={currentQuestion.sourceEventName} />

          {myAnswer !== null && sessionState === "question" && (
            <p className="text-body-sm text-muted-foreground">
              {t("answerLocked")}
            </p>
          )}
        </div>
      )}

      {/* Between-question leaderboard (after reveal) */}
      {sessionState === "reveal" && top10.length > 0 && (
        <Leaderboard
          top10={top10}
          yourRank={yourRank}
          yourScore={yourScore}
          title={t("leaderboard")}
        />
      )}

      {/* Final */}
      {sessionState === "ended" && (
        <div className="mx-auto max-w-lg space-y-(--section-gap)">
          <div className="text-center">
            <p className="font-heading text-body-base font-bold text-foreground">{t("sessionEnded")}</p>
            <p className="mt-1 text-body-sm text-muted-foreground">
              {t("yourScore")} <span className="font-bold tabular-nums text-primary">{yourScore}</span>
              {yourRank ? ` · ${t("yourRank", { rank: yourRank })}` : ""}
            </p>
          </div>
          <Leaderboard
            top10={finalBoard.slice(0, 10)}
            yourRank={yourRank}
            yourScore={yourScore}
            title={t("finalLeaderboard")}
          />
        </div>
      )}
    </div>
  );
}

// ── Leaderboard component ────────────────────────────────────────────────────

interface LeaderboardProps {
  top10: Array<{ userId: string; name: string; score: number; rank: number }>;
  yourRank: number | null;
  yourScore: number;
  title: string;
}

function Leaderboard({ top10, yourRank, yourScore, title }: LeaderboardProps) {
  const t = useTranslations("studentExtras.live");
  const prevRef = useRef<typeof top10>([]);

  useEffect(() => {
    prevRef.current = top10;
  }, [top10]);

  return (
    <div className="mx-auto max-w-lg space-y-2">
      <h2 className="font-heading text-body-base font-semibold text-foreground">{title}</h2>
      {yourRank && !top10.find((e) => e.rank === yourRank) && (
        <div className="mb-1 flex items-center gap-3 rounded-lg border-l-2 border-primary bg-primary/5 px-4 py-2">
          <span className="w-6 shrink-0 text-center text-body-sm font-bold tabular-nums text-primary">
            {yourRank}
          </span>
          <span className="flex-1 text-body-sm font-medium text-foreground">{t("you")}</span>
          <span className="tabular-nums text-body-sm font-bold text-primary">{yourScore}</span>
        </div>
      )}
      <div className="divide-y divide-border">
        {top10.map((entry) => {
          const isMe = entry.rank === yourRank;
          return (
            <div
              key={entry.userId}
              className={cn(
                "flex items-center gap-3 px-4 py-2.5 transition-transform duration-300",
                isMe && "border-l-2 border-primary bg-primary/5"
              )}
            >
              <span className="w-6 shrink-0 text-center font-heading text-body-sm font-bold tabular-nums text-muted-foreground">
                {entry.rank}
              </span>
              <span className="flex-1 text-body-sm font-medium text-foreground">{entry.name}</span>
              <span className="tabular-nums text-body-sm font-bold text-primary">{entry.score}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
