"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/ui/toast";
import { useSession } from "@/lib/auth-client";
import { useTranslations } from "@/lib/i18n/client";
import { closeDialogsThen } from "@/hooks/use-dialog-history";
import { usePersistentDraft } from "@/hooks/use-persistent-draft";
import { TRYOUT_MAX_ATTACHMENTS, tryoutGradeAttachmentPolicy } from "@/packages/academic/tryout-grade-attachment";
import { submitTryoutAction } from "@/app/actions/tutor-management";
import {
  TRYOUT_DRAFT_VERSION,
  createInitialTryoutDraft,
  emptyTryoutAnswer,
  getTryoutDraftStorageKey,
  isTryoutQuestionAnswered,
  tryoutDraftAttachments,
  validateTryoutDraft,
  type AnswerState,
  type PublicQuestion,
  type TryoutDraftPayload,
  type TryoutPresentationExam,
} from "./tryout-draft-state";

export {
  TRYOUT_DRAFT_VERSION,
  createInitialTryoutDraft,
  emptyTryoutAnswer,
  getTryoutDraftStorageKey,
  isTryoutQuestionAnswered,
  validateTryoutDraft,
  type AnswerState,
  type PublicQuestion,
  type TryoutDraftPayload,
  type TryoutPresentationExam,
};

export type TryoutFormProps = {
  courseId: string;
  visualCourseId?: string;
  exam: TryoutPresentationExam;
  userId?: string | null;
  transport?: {
    submit: (answers: Record<string, AnswerState>) => Promise<void>;
    afterSubmitHref?: string;
  };
};

export type TryoutFormController = ReturnType<typeof useTryoutForm>;

/**
 * Shared tryout controller lifted above ViewportSwitch.
 * Uses usePersistentDraft so answers, flags, and active question index
 * survive both 767px <-> 768px viewport transitions and page reloads.
 */
export function useTryoutForm({ courseId, exam, transport, userId }: TryoutFormProps) {
  const t = useTranslations("studentCourse");
  const router = useRouter();
  const session = useSession();
  const resolvedUserId = userId ?? session.data?.user?.id ?? null;

  const sorted = useMemo(
    () => [...exam.questions].sort((a, b) => a.order - b.order),
    [exam.questions]
  );

  const isDemo = Boolean(transport);
  const initialDraft = useMemo(() => createInitialTryoutDraft(sorted), [sorted]);
  const storageKey = getTryoutDraftStorageKey(
    courseId,
    exam.id,
    isDemo,
    resolvedUserId
  );
  const storageReady = isDemo || Boolean(resolvedUserId) || !session.isPending;

  const validate = useCallback(
    (raw: unknown) => validateTryoutDraft(raw, sorted),
    [sorted]
  );

  const { value: draft, setValue: setDraft, clearDraft } =
    usePersistentDraft<TryoutDraftPayload>({
      key: storageKey,
      version: TRYOUT_DRAFT_VERSION,
      initialValue: initialDraft,
      storage: "local",
      enabled: storageReady,
      validate,
      debounceMs: 120,
    });

  const answers = draft.answers;
  const flags = draft.flags;
  const index = Math.min(Math.max(0, draft.index), Math.max(0, sorted.length - 1));

  const setIndex = useCallback(
    (next: number | ((prev: number) => number)) => {
      setDraft((prev) => {
        const resolved = typeof next === "function" ? next(prev.index) : next;
        const clamped = Math.min(Math.max(0, resolved), Math.max(0, sorted.length - 1));
        if (clamped === prev.index) return prev;
        return { ...prev, index: clamped };
      });
    },
    [setDraft, sorted.length]
  );

  const setAnswerFor = useCallback(
    (id: string, next: AnswerState | ((current: AnswerState) => AnswerState)) => {
      setDraft((prev) => ({
        ...prev,
        answers: { ...prev.answers, [id]: typeof next === "function" ? next(prev.answers[id]) : next },
      }));
    },
    [setDraft]
  );

  const toggleFlag = useCallback(
    (id: string) => {
      setDraft((prev) => ({
        ...prev,
        flags: { ...prev.flags, [id]: !prev.flags[id] },
      }));
    },
    [setDraft]
  );

  const [timeLeft, setTimeLeft] = useState<number>(() => {
    return (exam.settings?.timeLimitMinutes ?? 90) * 60;
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const submissionInFlight = useRef(false);
  const expirationHandled = useRef(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [questionMapOpen, setQuestionMapOpen] = useState(false);

  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({});
  const [uploadingFile, setUploadingFile] = useState<Record<string, string>>({});

  const activeUploads = useRef(new Set<string>());

  const handleSubmit = useCallback(async () => {
    if (submissionInFlight.current || submitted || activeUploads.current.size) return;
    submissionInFlight.current = true;
    setIsSubmitting(true);
    try {
      let receiptHref = transport?.afterSubmitHref;
      if (transport) {
        await transport.submit(answers);
      } else {
        const result = await submitTryoutAction(courseId, exam.id, answers);
        if (!result.success) {
          toast.error(t("tryout.submitFailed"));
          return;
        }
        receiptHref = `/courses/${encodeURIComponent(courseId)}/my-results/${encodeURIComponent(result.submissionId)}`;
      }
      clearDraft();
      setSubmitted(true);
      const href = receiptHref;
      if (href) {
        toast.success(t("tryout.submitted"));
        closeDialogsThen(
          () => {
            setShowConfirmModal(false);
            setQuestionMapOpen(false);
          },
          () => router.push(href)
        );
      }
    } catch (err) {
      console.error("Error submitting tryout:", err);
      toast.error(t("tryout.submitFailed"));
    } finally {
      submissionInFlight.current = false;
      setIsSubmitting(false);
    }
  }, [answers, clearDraft, courseId, exam.id, router, submitted, t, transport]);

  const timeExpired = timeLeft === 0;
  useEffect(() => {
    if (submitted || timeExpired) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [submitted, timeExpired]);

  useEffect(() => {
    if (!timeExpired || submitted || expirationHandled.current || Object.keys(uploadingFile).length > 0) return;
    expirationHandled.current = true;
    toast.warning(t("tryout.timeExpired"));
    void handleSubmit();
  }, [timeExpired, submitted, handleSubmit, t, uploadingFile]);

  const handleFileChange = useCallback(
    async (questionId: string, e: React.ChangeEvent<HTMLInputElement>) => {
      const chosen = Array.from(e.target.files ?? []);
      e.target.value = "";
      const answer = answers[questionId];
      if (!chosen.length || transport || answer?.type !== "essay" || activeUploads.current.has(questionId)
        || timeExpired || submissionInFlight.current) return;
      const slots = TRYOUT_MAX_ATTACHMENTS - tryoutDraftAttachments(answer).length;
      if (chosen.length > slots) {
        toast.error(t("tryout.attachmentLimit", { count: TRYOUT_MAX_ATTACHMENTS }));
        return;
      }

      if (chosen.some((file) => file.size === 0 || file.size > tryoutGradeAttachmentPolicy.maxBytes)) {
        toast.error(t("tryout.uploadFailed"));
        return;
      }
      activeUploads.current.add(questionId);
      try {
        for (const file of chosen) {
          setUploadingFile((prev) => ({ ...prev, [questionId]: file.name }));
          setUploadProgress((prev) => ({ ...prev, [questionId]: 0 }));
          try {
            const formData = new FormData();
            formData.append("file", file);
            formData.append("examId", exam.id);
            formData.append("questionId", questionId);
            const attachment = await new Promise<{ fileKey: string; fileName: string; fileSize: string; receipt: string }>((resolve, reject) => {
              const xhr = new XMLHttpRequest();
              xhr.open("POST", "/api/exams/attachments");
              xhr.timeout = 60_000;
              xhr.upload.addEventListener("progress", (event) => {
                if (event.lengthComputable) {
                  setUploadProgress((prev) => ({ ...prev, [questionId]: Math.round(event.loaded / event.total * 100) }));
                }
              });
              xhr.addEventListener("load", () => {
                try {
                  const data = JSON.parse(xhr.responseText);
                  if (xhr.status < 200 || xhr.status >= 300 || !data.success
                    || typeof data.key !== "string" || typeof data.fileName !== "string"
                    || typeof data.fileSize !== "string" || typeof data.receipt !== "string") return reject();
                  resolve({ fileKey: data.key, fileName: data.fileName, fileSize: data.fileSize, receipt: data.receipt });
                } catch {
                  reject();
                }
              });
              for (const event of ["error", "abort", "timeout"]) xhr.addEventListener(event, () => reject());
              xhr.send(formData);
            });
            setDraft((prev) => {
              const current = prev.answers[questionId];
              if (current?.type !== "essay") return prev;
              return { ...prev, answers: { ...prev.answers, [questionId]: { ...current,
                attachments: [...(current.attachments ?? []), attachment],
              } } };
            });
            toast.success(t("tryout.fileUploaded", { fileName: file.name }));
          } catch {
            toast.error(t("tryout.uploadFailed"));
          }
        }
      } finally {
        activeUploads.current.delete(questionId);
        setUploadingFile((prev) => {
          const next = { ...prev };
          delete next[questionId];
          return next;
        });
      }
    },
    [answers, exam.id, setDraft, t, timeExpired, transport]
  );

  const handleRemoveFile = useCallback(
    (questionId: string, fileKey: string) => {
      if (submissionInFlight.current) return;
      setDraft((prev) => {
        const current = prev.answers[questionId];
        if (current?.type !== "essay") return prev;
        return { ...prev, answers: { ...prev.answers, [questionId]: { ...current,
          ...(current.fileKey === fileKey ? { fileKey: null, fileName: null, fileSize: undefined } : {}),
          attachments: (current.attachments ?? []).filter((item) => item.fileKey !== fileKey),
        } } };
      });
      toast.info(t("tryout.attachmentRemoved"));
    },
    [setDraft, t]
  );

  const goPrev = useCallback(() => {
    setIndex((i) => Math.max(0, i - 1));
  }, [setIndex]);

  const goNext = useCallback(() => {
    setIndex((i) => Math.min(sorted.length - 1, i + 1));
  }, [setIndex, sorted.length]);

  const isQuestionAnswered = useCallback(
    (question: PublicQuestion) => isTryoutQuestionAnswered(question, answers),
    [answers]
  );

  const q = sorted[index];
  const answeredCount = sorted.filter((question) => isQuestionAnswered(question)).length;
  const unansweredCount = sorted.length - answeredCount;
  const flaggedCount = sorted.filter((question) => flags[question.id]).length;
  const progress = sorted.length > 0 ? ((index + 1) / sorted.length) * 100 : 0;

  return {
    t,
    sorted,
    q,
    index,
    setIndex,
    answers,
    flags,
    timeLeft,
    isSubmitting,
    hasPendingUploads: Object.keys(uploadingFile).length > 0,
    submitted,
    showConfirmModal,
    setShowConfirmModal,
    questionMapOpen,
    setQuestionMapOpen,
    uploadProgress,
    uploadingFile,
    answeredCount,
    unansweredCount,
    flaggedCount,
    progress,
    setAnswerFor,
    toggleFlag,
    handleFileChange,
    handleRemoveFile,
    handleSubmit,
    goPrev,
    goNext,
    isQuestionAnswered,
    clearDraft,
  };
}
