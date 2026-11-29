import { isSafeKey, slugifySegment } from "../../storage/keys";

// Older submissions stored JSON text. Only fields rendered in the grading UI cross the wire.
function decode(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try { return JSON.parse(value); } catch { return null; }
}

function fields(value: unknown, keys: readonly string[]) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return {};
  const record: Record<string, unknown> = {};
  for (const key of keys) {
    const item = (value as Record<string, unknown>)[key];
    if (typeof item === "string" || typeof item === "number" ||
        (Array.isArray(item) && item.every(part => typeof part === "string" || typeof part === "number"))) {
      record[key] = item;
    }
  }
  return record;
}

type Attachment = { fileKey: string; fileName: string; fileSize?: string };

export function readTryoutAttachments(answer: unknown, examId?: string): Attachment[] {
  if (!answer || typeof answer !== "object" || Array.isArray(answer)) return [];
  const entry = answer as Record<string, unknown>;
  if (entry.type !== "essay") return [];
  const items = Array.isArray(entry.attachments) ? entry.attachments : [entry];
  const seen = new Set<string>();
  return items.flatMap(item => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const { fileKey, fileName, fileSize } = item as Record<string, unknown>;
    if (typeof fileKey !== "string" || !isSafeKey(fileKey) || seen.has(fileKey)
      || !/^exams\/[a-z0-9-]+\/attachments\/[a-z0-9][a-z0-9._-]*$/i.test(fileKey)
      || (examId && !fileKey.startsWith(`exams/${slugifySegment(examId, "exam")}/attachments/`))) return [];
    seen.add(fileKey);
    return [{ fileKey, fileName: typeof fileName === "string" && fileName.trim() ? fileName : fileKey.split("/").at(-1)!,
      ...(typeof fileSize === "string" ? { fileSize } : {}) }];
  });
}

function attachmentForQuestion(questions: unknown, answers: unknown, questionId: string, examId: string) {
  const items = decode(questions);
  const raw = decode(answers);
  if (!Array.isArray(items) || !items.some(item => item && item.id === questionId && item.type === "essay") ||
    !raw || typeof raw !== "object" || Array.isArray(raw) || !Object.hasOwn(raw, questionId)) return [];
  return readTryoutAttachments((raw as Record<string, unknown>)[questionId], examId);
}

export function readStoredTryoutGradeAttachment(questions: unknown, answers: unknown, questionId: string, examId: string, index = 0) {
  if (!Number.isSafeInteger(index) || index < 0) return null;
  return attachmentForQuestion(questions, answers, questionId, examId)[index]?.fileKey ?? null;
}

export function hasTryoutFile(questions: unknown, answers: unknown, key: string, examId: string) {
  const items = decode(questions);
  if (!Array.isArray(items)) return false;
  return items.some(item => item && typeof item.id === "string" && item.type === "essay" &&
    attachmentForQuestion(items, answers, item.id, examId).some(file => file.fileKey === key));
}

export function projectTryoutSnapshots(questions: unknown, answers: unknown, examId?: string) {
  const items = decode(questions);
  const questionsSnapshot = Array.isArray(items) ? items.map(item =>
    fields(item, ["id", "type", "prompt", "options", "correctIndex", "correctIndices", "acceptableAnswers"])) : [];
  const raw = decode(answers);
  const answersSnapshot = Object.fromEntries(questionsSnapshot.flatMap(({ id, type }) => {
    if (typeof id !== "string" || !raw || typeof raw !== "object" || Array.isArray(raw) || !Object.hasOwn(raw, id)) return [];
    const answer = (raw as Record<string, unknown>)[id];
    const attachments = type === "essay" ? readTryoutAttachments(answer, examId).map(({ fileName, fileSize }) => ({ fileName, ...(fileSize !== undefined ? { fileSize } : {}) })) : [];
    return [[id, { ...fields(answer, type === "essay" ? ["index", "indices", "text", "fileName", "fileSize"] : ["index", "indices", "text"]),
      ...(attachments.length ? { attachmentAvailable: true, ...attachments[0], ...(attachments.length > 1 ? { attachments } : {}) } : {}) }]];
  }));
  return { questionsSnapshot, answersSnapshot };
}
