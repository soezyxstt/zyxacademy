import type {
  AssessmentContext, AssessmentErrorCode, AssessmentGateway, AssessmentResult, BankWriteCommand, MutationEffect, OutstandingQuizSave, QuizGradeCommand, TryoutDraftCommand, TryoutQuestionInput,
} from "../../../../../packages/native-parity/academic/assessment/model";
import { quizAuthoringPayload } from "../../../../../packages/native-parity/academic/assessment/quiz-payload";
import type { TryoutDraftWrite, TryoutMetadataWrite, TryoutQuestionSetWrite } from "../../../../../packages/native-parity/academic/assessment/tryout-draft";
import type { AcademicTransport } from "../client";
import { getAcademicCopy } from "../locale";

function endpoint(context: AssessmentContext, resource: string) {
  const key = context.scope.kind === "tutor" ? context.scope.courseId : context.scope.slug;
  return `/api/native/academic-assessment/${context.scope.kind}/${encodeURIComponent(key)}/${resource}`;
}

type SaveResult = AssessmentResult<MutationEffect>;
type SaveCommand = OutstandingQuizSave["command"];
type PendingAssessmentWrite = {
  requestId: string;
  fingerprint: string;
  effect?: MutationEffect;
  inFlight?: Promise<SaveResult>;
};

type SaveEntry = OutstandingQuizSave & {
  scope: string;
  fingerprint: string;
  effect?: MutationEffect;
  inFlight?: Promise<SaveResult>;
};
const sessionGateways = new WeakMap<AcademicTransport, AssessmentGateway>();

export function createAssessmentReadGateway(transport: AcademicTransport): AssessmentGateway {
  const existing = sessionGateways.get(transport);
  if (existing) return existing;
  const localize = getAcademicCopy(transport.locale === "en" ? "en" : "id");
  const forbidden = { ok: false, code: "forbidden", message: localize("Akun ini tidak memiliki akses ke data penilaian kursus.", "This account cannot access assessment data for this course.") } as const;
  const unavailable = { ok: false, code: "unavailable", message: localize("Layanan penilaian sementara tidak dapat diakses. Coba lagi.", "The assessment service is temporarily unavailable. Try again.") } as const;

  function responseError(status: number): { ok: false; code: AssessmentErrorCode; message: string } {
    switch (status) {
      case 400:
      case 413:
      case 415:
      case 422: return { ok: false, code: "invalid", message: localize("Periksa kembali nilai, catatan, dan jawaban yang masih perlu dinilai.", "Check the scores, feedback and answers still awaiting grading.") };
      case 401:
      case 403: return forbidden;
      case 404: return { ok: false, code: "not_found", message: localize("Data penilaian tidak ditemukan di kursus ini.", "Assessment data was not found in this course.") };
      case 409: return { ok: false, code: "conflict", message: localize("Penilaian telah berubah. Muat versi terbaru sebelum menyimpan.", "Grading has changed. Reload the latest version before saving.") };
      default: return unavailable;
    }
  }
  const outstanding = new Map<string, SaveEntry>();
  const tryoutDrafts = new Map<string, PendingAssessmentWrite>();
  const bankWrites = new Map<string, PendingAssessmentWrite>();
  const quizGrades = new Map<string, PendingAssessmentWrite>();
  const scopeKey = (context: AssessmentContext) => JSON.stringify([context.actor.id, context.scope]);
  const quizKey = (context: AssessmentContext, quizId: string | null) => JSON.stringify([scopeKey(context), quizId]);
  function accountMatches(context: AssessmentContext) {
    return transport.accountId === context.actor.id && context.actor.role === context.scope.kind;
  }

  async function read<T>(context: AssessmentContext, resource: string, signal?: AbortSignal): Promise<AssessmentResult<T>> {
    if (!accountMatches(context)) return forbidden;
    try {
      const response = await transport.get(endpoint(context, resource), signal ?? new AbortController().signal);
      if (response.ok) return { ok: true, value: await response.json() as T };
      return responseError(response.status);
    } catch {
      return unavailable;
    }
  }

  const uncertain = { ok: false, code: "unavailable", message: localize("Hasil penyimpanan belum diketahui. Coba lagi.", "The save has yet to be confirmed. Try again.") } as const;

  async function saveQuiz(context: AssessmentContext, requestId: string, command: SaveCommand, signal?: AbortSignal): Promise<SaveResult> {
    const { courseId, target, input } = command;
    const send = transport.command?.bind(transport);
    if (!send || !courseId || (context.scope.kind === "tutor" && input.category === "simulation")) return forbidden;
    const key = quizKey(context, target?.id ?? null);
    const anotherScope = [...outstanding.entries()].some(([savedKey, entry]) => savedKey !== key && entry.requestId === requestId);
    if (anotherScope) return { ok: false, code: "conflict", message: localize("Lanjutkan dari peran dan halaman kuis semula.", "Continue from the original role and quiz page.") };
    const fingerprint = JSON.stringify(command);
    const previous = outstanding.get(key);
    if (previous && (previous.requestId !== requestId || previous.fingerprint !== fingerprint)) return uncertain;
    if (previous?.effect) return { ok: true, value: previous.effect };
    if (previous?.inFlight) return previous.inFlight;

    const entry = previous ?? {
      requestId, fingerprint, scope: scopeKey(context),
      command: JSON.parse(fingerprint) as SaveCommand, confirmed: false,
    };
    const fields = { ...quizAuthoringPayload(entry.command.input), ...(entry.command.input.titleEn === undefined ? {} : { titleEn: entry.command.input.titleEn }) };
    const path = target ? `/api/quiz/templates/${encodeURIComponent(target.id)}` : "/api/quiz/templates";
    const scope = { actingRole: context.scope.kind };
    const body = target
      ? { ...fields, ...scope, expectedRevision: target.expectedRevision, expectedCourseId: courseId }
      : { ...fields, ...scope, courseId };
    outstanding.set(key, entry);

    const operation: Promise<SaveResult> = (async () => {
      try {
        const response = await send(path, { method: target ? "PATCH" : "POST", requestId, body },
          signal ?? new AbortController().signal);
        if (!response.ok) {
          if (response.status >= 500 || response.status === 429) return uncertain;
          outstanding.delete(key);
          if (response.status === 409) {
            const body = await response.json().catch(() => null);
            if (body && typeof body === "object" && "error" in body && body.error === "QUIZ_TAG_CONFLICT") {
              return { ok: false, code: "invalid", message: localize("Tag bab ini sudah dipakai kuis lain.", "Another quiz already uses this chapter tag.") };
            }
          }
          const error = responseError(response.status);
          return { ...error, message: error.code === "invalid" ? localize("Periksa pengaturan dan pilihan soal kuis.", "Check the quiz settings and selected questions.")
            : error.code === "conflict" ? localize("Kuis atau tag bab telah berubah. Muat versi terbaru.", "The quiz or chapter tag has changed. Reload the latest version.") : error.message };
        }
        const data = await response.json();
        if (!data || typeof data !== "object") return uncertain;
        const receipt = data as Record<string, unknown>;
        if (receipt.requestId !== requestId || receipt.actingRole !== context.scope.kind || typeof receipt.templateId !== "string" ||
          (target && receipt.templateId !== target.id)) return uncertain;
        const message = input.status === "published" && !target ? localize("Kuis diterbitkan.", "Quiz published.") : localize("Kuis tersimpan.", "Quiz saved.");
        entry.effect = { id: receipt.templateId, message };
        entry.confirmed = true;
        return { ok: true, value: entry.effect };
      } catch {
        return uncertain;
      }
    })();
    entry.inFlight = operation;
    try {
      return await operation;
    } finally {
      entry.inFlight = undefined;
    }
  }

  async function saveTryoutDraft(context: AssessmentContext, requestId: string, command: TryoutDraftCommand, signal?: AbortSignal): Promise<SaveResult> {
    const { courseId } = command;
    const send = transport.command?.bind(transport);
    if (!send || context.scope.kind !== "admin" || !courseId) return forbidden;
    let body: TryoutDraftWrite | TryoutMetadataWrite | TryoutQuestionSetWrite | { courseId: string; expectedRevision: string; input?: TryoutQuestionInput };
    let examId: string | undefined;
    let method: "PATCH" | "POST" | "DELETE" = "POST";
    let path: string;
    const metadata = command.kind === "tryout.metadata.save";
    const deletingQuestion = command.kind === "tryout.question.delete" && Boolean(command.authoringRevision);
    if (command.kind === "tryout.save" || metadata) {
      const { input, target } = command;
      if ((!metadata && input.status !== "draft") || (target && !target.metadataRevision)) return forbidden;
      examId = target?.id;
      method = examId ? "PATCH" : "POST";
      const targetPath = examId ? `tryouts/${encodeURIComponent(examId)}` : "tryouts";
      path = metadata ? `${targetPath}/metadata` : targetPath;
      const fields = {
        courseId, expectedRevision: target?.metadataRevision ?? null,
        title: input.title, ...(input.titleEn === undefined ? {} : { titleEn: input.titleEn }), timeLimitMinutes: input.timeLimitMinutes, maxAttempts: input.maxAttempts,
        openAt: input.openAt, closeAt: input.closeAt,
      };
      body = metadata ? { ...fields, status: input.status } : fields;
    } else if (command.kind === "tryout.delete" || command.kind === "tryout.question.save" || deletingQuestion) {
      if (!command.authoringRevision) return forbidden;
      const fields = { courseId, expectedRevision: command.authoringRevision };
      if (command.kind === "tryout.delete") {
        examId = command.target.id;
        method = "DELETE";
        path = `tryouts/${encodeURIComponent(examId)}`;
        body = fields;
      } else if (command.kind === "tryout.question.delete") {
        examId = command.examId;
        method = "DELETE";
        path = `tryouts/${encodeURIComponent(examId)}/questions/${encodeURIComponent(command.target.id)}`;
        body = fields;
      } else {
        examId = command.examId;
        method = command.target ? "PATCH" : "POST";
        path = `tryouts/${encodeURIComponent(examId)}/questions/${command.target ? encodeURIComponent(command.target.id) : "direct"}`;
        const { prompt, type, options, correctIndices, acceptableAnswers, order, acceptsFile, explanation, english } = command.input;
        body = { ...fields, input: { prompt, type, options, correctIndices, acceptableAnswers, order, acceptsFile,
          ...(explanation === undefined ? {} : { explanation }), ...(english === undefined ? {} : { english }) } };
      }
    } else {
      const { questionSetRevision } = command;
      if (!questionSetRevision) return forbidden;
      examId = command.kind === "tryout.question.import" ? command.exam.id : command.examId;
      path = `tryouts/${encodeURIComponent(examId)}/questions`;
      const scope = { courseId, expectedRevision: questionSetRevision };
      body = command.kind === "tryout.question.import"
        ? { ...scope, action: "import", bankIds: command.bankIds }
        : { ...scope, action: "remove", questionId: command.target.id };
    }

    const key = scopeKey(context);
    if ([...tryoutDrafts].some(([savedKey, entry]) => savedKey !== key && entry.requestId === requestId)) {
      return { ok: false, code: "conflict", message: localize("Lanjutkan dari kursus dan halaman tryout semula.", "Continue from the original course and mock exam page.") };
    }
    const previous = tryoutDrafts.get(key);
    const fingerprint = JSON.stringify(command);
    if (previous && (previous.requestId !== requestId || previous.fingerprint !== fingerprint)) return uncertain;
    if (previous?.effect) return { ok: true, value: previous.effect };
    if (previous?.inFlight) return previous.inFlight;

    const entry: PendingAssessmentWrite = previous ?? { requestId, fingerprint };
    tryoutDrafts.set(key, entry);
    const operation: Promise<SaveResult> = (async () => {
      try {
        const response = await send(endpoint(context, path), { method, requestId, body },
          signal ?? new AbortController().signal);
        if (!response.ok) {
          if (response.status >= 500 || response.status === 429) return uncertain;
          tryoutDrafts.delete(key);
          const error = responseError(response.status);
          if (error.code === "invalid" && command.kind === "tryout.question.save") return { ...error, message: localize("Periksa isi, opsi, dan kunci soal.", "Check the question, options and answer key.") };
          if (error.code === "invalid") return { ...error, message: command.kind === "tryout.save" || metadata
            ? localize("Periksa pengaturan, status, dan jadwal tryout.", "Check the mock exam settings, status and schedule.")
            : localize("Pilihan soal tidak valid atau aset visualnya belum terverifikasi.", "Check the selected questions and verify their visual assets.") };
          if (error.code === "conflict") {
            const detail = await response.json().catch(() => null);
            if (detail && typeof detail === "object" && "error" in detail && detail.error === "TRYOUT_HAS_SUBMISSIONS") {
              return { ...error, message: localize("Tryout ini sudah memiliki pengumpulan. Muat versi terbaru.", "This mock exam already has submissions. Reload the latest version.") };
            }
            return { ...error, message: localize("Tryout atau kursus telah berubah. Muat versi terbaru.", "The mock exam or course changed. Reload the latest version.") };
          }
          return error;
        }
        const data = await response.json();
        if (!data || typeof data !== "object") return uncertain;
        const receipt = data as Record<string, unknown>;
        if (receipt.requestId !== requestId || typeof receipt.examId !== "string" ||
          (examId && receipt.examId !== examId) ||
          (command.kind === "tryout.delete" ? receipt.revision !== null
            : typeof receipt.revision !== "string" || !/^[a-f0-9]{64}$/.test(receipt.revision))) return uncertain;
        let message = localize("Draf tryout tersimpan.", "Mock exam draft saved.");
        if (command.kind === "tryout.delete") message = localize("Tryout dihapus.", "Mock exam deleted.");
        if (command.kind === "tryout.question.save") {
          if (typeof receipt.questionId !== "string" || (command.target && receipt.questionId !== command.target.id)) return uncertain;
          message = localize("Soal tryout tersimpan.", "Mock exam question saved.");
        }
        if (metadata) {
          if (receipt.status !== command.input.status) return uncertain;
          message = localize("Tryout tersimpan.", "Mock exam saved.");
        }
        if (command.kind === "tryout.question.import") {
          const { imported, skipped } = receipt;
          if (typeof imported !== "number" || typeof skipped !== "number" ||
            !Number.isInteger(imported) || !Number.isInteger(skipped) ||
            imported < 0 || skipped < 0 || imported + skipped !== command.bankIds.length) return uncertain;
          message = skipped
            ? localize(`${imported} soal diimpor, ${skipped} dilewati.`, `${imported} questions imported, ${skipped} skipped.`)
            : localize(`${imported} soal diimpor.`, `${imported} questions imported.`);
        }
        if (command.kind === "tryout.question.delete") {
          if (deletingQuestion && receipt.questionId !== command.target.id) return uncertain;
          message = deletingQuestion ? localize("Soal tryout dihapus.", "Mock exam question deleted.") : localize("Soal dihapus dari draf.", "Question removed from draft.");
        }
        entry.effect = { id: receipt.examId, message };
        return { ok: true, value: entry.effect };
      } catch {
        return uncertain;
      }
    })();
    entry.inFlight = operation;
    try {
      return await operation;
    } finally {
      entry.inFlight = undefined;
    }
  }

  async function writeBank(context: AssessmentContext, requestId: string, command: BankWriteCommand, signal?: AbortSignal): Promise<SaveResult> {
    const send = transport.command?.bind(transport);
    const { courseId, target } = command;
    if (!send || context.scope.kind !== "tutor" || !courseId || (target && !target.bankRevision)) return forbidden;
    const key = scopeKey(context);
    if ([...bankWrites].some(([scope, entry]) => scope !== key && entry.requestId === requestId)) {
      return { ok: false, code: "conflict", message: localize("Lanjutkan dari kursus asal.", "Continue from the original course.") };
    }
    const fingerprint = JSON.stringify(command);
    const previous = bankWrites.get(key);
    if (previous && (previous.requestId !== requestId || previous.fingerprint !== fingerprint)) return uncertain;
    if (previous?.effect) return { ok: true, value: previous.effect };
    if (previous?.inFlight) return previous.inFlight;
    const entry = previous ?? { requestId, fingerprint };
    bankWrites.set(key, entry);

    const method = command.kind === "bank.delete" ? "DELETE" : target ? "PATCH" : "POST";
    const fields = {
      courseId,
      ...(target ? { expectedRevision: target.bankRevision } : {}),
    };
    let body: unknown = fields;
    if (command.kind === "bank.save") {
      const { prompt, type, options, correctIndices, acceptableAnswers, difficulty, explanation, tags, english } = command.input;
      body = { ...fields, input: { prompt, questionType: type, options, correctIndices, acceptableAnswers, difficulty, explanation,
        ...(english === undefined ? {} : { english }), tags: tags.map(tag => tag.toLowerCase()) } };
    }
    const resource = target ? `bank/${encodeURIComponent(target.id)}` : "bank";
    const operation: Promise<SaveResult> = (async () => {
      try {
        const response = await send(endpoint(context, resource), { method, requestId, body }, signal ?? new AbortController().signal);
        if (!response.ok) {
          if (response.status >= 500 || response.status === 429) return uncertain;
          bankWrites.delete(key);
          const data = await response.json().catch(() => null);
          const code = data && typeof data === "object" && "error" in data ? data.error : null;
          const error = responseError(response.status);
          if (code === "HISTORICAL_QUESTION_IMMUTABLE") return { ...error, code: "conflict", message: localize("Soal referensi hanya dapat ditinjau. Muat versi terbaru.", "You can review reference questions. Reload the latest version.") };
          if (code === "BANK_QUESTION_VISUAL_UNSUPPORTED") return { ...error, message: localize("Soal dengan aset visual perlu disunting melalui alur authoring.", "Edit questions with visual assets in the authoring workflow.") };
          if (error.code === "invalid") return { ...error, message: localize("Periksa pertanyaan, opsi, dan kunci jawaban.", "Check the question, options and answer key.") };
          if (error.code === "conflict") return { ...error, message: localize("Soal atau kursus telah berubah. Muat versi terbaru.", "The question or course changed. Reload the latest version.") };
          return error;
        }
        const receipt = await response.json() as { requestId?: unknown; questionId?: unknown; revision?: unknown } | null;
        if (!receipt || receipt.requestId !== requestId || typeof receipt.questionId !== "string" ||
          (target && receipt.questionId !== target.id) || (method === "DELETE" ? receipt.revision !== null
            : typeof receipt.revision !== "string" || !/^[a-f0-9]{64}$/.test(receipt.revision))) return uncertain;
        entry.effect = { id: receipt.questionId, message: method === "DELETE" ? localize("Soal dihapus dari bank.", "Question removed from the bank.") : localize("Soal tersimpan di bank.", "Question saved to the bank.") };
        return { ok: true, value: entry.effect };
      } catch {
        return uncertain;
      }
    })();
    entry.inFlight = operation;
    try {
      return await operation;
    } finally {
      entry.inFlight = undefined;
    }
  }

  const gateway: AssessmentGateway = {
    canMutate: false,
    canGrade: Boolean(transport.command),
    canSaveQuiz: Boolean(transport.command),
    canSaveTryoutDraft: Boolean(transport.command),
    canSaveTryoutMetadata: Boolean(transport.command),
    canManageTryoutContent: Boolean(transport.command),
    canWriteBank: Boolean(transport.command),
    pendingBankWrite(context) {
      const entry = accountMatches(context) ? bankWrites.get(scopeKey(context)) : undefined;
      return entry ? { requestId: entry.requestId, command: JSON.parse(entry.fingerprint) as BankWriteCommand, confirmed: Boolean(entry.effect) } : null;
    },
    confirmBankWrite(context, requestId) {
      if (!accountMatches(context)) return;
      const key = scopeKey(context);
      const entry = bankWrites.get(key);
      if (entry?.requestId === requestId && entry.effect) bankWrites.delete(key);
    },
    pendingQuizGrade(context) {
      const entry = accountMatches(context) ? quizGrades.get(scopeKey(context)) : undefined;
      return entry ? { requestId: entry.requestId, command: JSON.parse(entry.fingerprint) as QuizGradeCommand } : null;
    },
    confirmQuizGrade(context, requestId) {
      if (!accountMatches(context)) return;
      const key = scopeKey(context);
      const entry = quizGrades.get(key);
      if (entry?.requestId === requestId && entry.effect) quizGrades.delete(key);
    },
    pendingTryoutDraft(context) {
      if (!accountMatches(context)) return null;
      const entry = tryoutDrafts.get(scopeKey(context));
      return entry ? { requestId: entry.requestId, command: JSON.parse(entry.fingerprint) as TryoutDraftCommand, confirmed: Boolean(entry.effect) } : null;
    },
    confirmTryoutDraft(context, requestId) {
      if (!accountMatches(context)) return;
      const key = scopeKey(context);
      const entry = tryoutDrafts.get(key);
      if (entry?.requestId === requestId && entry.effect) tryoutDrafts.delete(key);
    },
    takeQuizSaveNotice(context, requestId) {
      if (!accountMatches(context)) return null;
      for (const [key, entry] of outstanding) {
        if (entry.scope !== scopeKey(context) || entry.requestId !== requestId || !entry.effect) continue;
        outstanding.delete(key);
        return entry.effect.message;
      }
      return null;
    },
    pendingQuizSave(context, quizId) {
      if (!accountMatches(context)) return null;
      const entry = outstanding.get(quizKey(context, quizId));
      return entry ? {
        requestId: entry.requestId, confirmed: entry.confirmed,
        command: JSON.parse(entry.fingerprint) as SaveCommand,
      } : null;
    },
    listQuizzes: (context, signal) => read(context, "quizzes", signal),
    previewQuiz: (context, id, signal) => read(context, `preview/${encodeURIComponent(id)}`, signal),
    listQuizAttempts: (context, id, signal) => read(context, `attempts/${encodeURIComponent(id)}`, signal),
    pendingGrading: (context, signal) => read(context, "grading", signal),
    loadGradingAttempt: (context, id, signal) => read(context, `grading/${encodeURIComponent(id)}`, signal),
    listTryouts: (context, signal) => read(context, "tryouts", signal),
    async mutate(context, requestId, command, signal) {
      if (!accountMatches(context) || !transport.command) return forbidden;
      if (command.kind === "bank.save" || command.kind === "bank.delete") return writeBank(context, requestId, command, signal);
      if (command.kind === "quiz.save") return saveQuiz(context, requestId, command, signal);
      if (command.kind === "tryout.save" || command.kind === "tryout.metadata.save" || command.kind === "tryout.delete" ||
        command.kind === "tryout.question.save" || command.kind === "tryout.question.import" || command.kind === "tryout.question.delete") {
        return saveTryoutDraft(context, requestId, command, signal);
      }
      if (command.kind === "quiz.status" || command.kind === "quiz.delete") {
        const { target, courseId } = command;
        const isDelete = command.kind === "quiz.delete";
        if (!courseId) return forbidden;
        try {
          const response = await transport.command(`/api/quiz/templates/${encodeURIComponent(target.id)}`, {
            method: isDelete ? "DELETE" : "PATCH", requestId,
            body: {
              actingRole: context.scope.kind, expectedRevision: target.expectedRevision, expectedCourseId: courseId,
              ...(!isDelete ? { status: command.status } : {}),
            },
          }, signal ?? new AbortController().signal);
          if (!response.ok) {
            if (response.status >= 500 || response.status === 429) return uncertain;
            const error = responseError(response.status);
            return { ...error, message: error.code === "conflict" ? localize("Kuis telah berubah. Muat versi terbaru.", "The quiz changed. Reload the latest version.") : error.message };
          }
          const data = await response.json();
          if (!data || typeof data !== "object") return uncertain;
          const receipt = data as Record<string, unknown>;
          if (receipt.requestId !== requestId || receipt.actingRole !== context.scope.kind || receipt.templateId !== target.id) return uncertain;
          return { ok: true, value: { id: target.id, message: isDelete ? localize("Kuis dihapus.", "Quiz deleted.") : command.status === "published" ? localize("Kuis diterbitkan.", "Quiz published.") : localize("Kuis dipindahkan ke draf.", "Quiz moved to draft.") } };
        } catch {
          return uncertain;
        }
      }
      if (context.scope.kind !== "tutor" || command.kind !== "grading.save") return forbidden;
      const key = scopeKey(context);
      const fingerprint = JSON.stringify(command);
      const previous = quizGrades.get(key);
      if (previous && (previous.requestId !== requestId || previous.fingerprint !== fingerprint)) return uncertain;
      if ([...quizGrades].some(([otherKey, entry]) => otherKey !== key && entry.requestId === requestId)) {
        return { ok: false, code: "conflict", message: localize("Lanjutkan penilaian dari kursus semula.", "Continue grading from the original course.") };
      }
      if (previous?.effect) return { ok: true, value: previous.effect };
      if (previous?.inFlight) return previous.inFlight;
      const entry = previous ?? { requestId, fingerprint };
      const { attemptId, items, finalize } = JSON.parse(entry.fingerprint) as QuizGradeCommand;
      const send = transport.command.bind(transport);
      quizGrades.set(key, entry);
      const operation: Promise<SaveResult> = (async () => {
        try {
          const response = await send(endpoint(context, `grading/${encodeURIComponent(attemptId)}`), {
            method: "POST", requestId, body: { items, finalize },
          }, signal ?? new AbortController().signal);
          if (!response.ok) {
            if (response.status >= 500 || response.status === 429) return uncertain;
            quizGrades.delete(key);
            return responseError(response.status);
          }
          const data = await response.json();
          if (!data || typeof data !== "object") return uncertain;
          const receipt = data as Record<string, unknown>;
          const { gradingStatus } = receipt;
          if (receipt.requestId !== requestId || receipt.attemptId !== attemptId || (gradingStatus !== "pending" && gradingStatus !== "graded")) return uncertain;
          entry.effect = { id: attemptId, gradingStatus, message: gradingStatus === "graded" ? localize("Penilaian selesai.", "Grading complete.") : localize("Draf penilaian tersimpan.", "Grading draft saved.") };
          return { ok: true, value: entry.effect };
        } catch {
          return uncertain;
        }
      })();
      entry.inFlight = operation;
      try { return await operation; }
      finally { entry.inFlight = undefined; }
    },
  };
  sessionGateways.set(transport, gateway);
  return gateway;
}
