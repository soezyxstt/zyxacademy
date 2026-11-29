import "server-only";
import { examAttachmentPrefix, isSafeKey } from "@/lib/storage/keys";
import { TRYOUT_MAX_ATTACHMENTS, tryoutGradeAttachmentPolicy } from "@/packages/academic/tryout-grade-attachment";
import { verifyTryoutAttachment } from "./tryout-attachment-receipt";

export const WEB_TRYOUT_ATTACHMENT_SCOPE = "web";

type Attachment = { fileKey: string; fileName: string; fileSize?: string };
type QuestionRow = { id: string; type: string; content: unknown };
type InspectObject = (key: string) => Promise<{ size: number; metadata: Record<string, string> } | null>;
export class WebTryoutAttachmentError extends Error {}

export function formatTryoutAttachmentSize(size: number) {
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

function invalid(): never {
  throw new WebTryoutAttachmentError("Lampiran tryout tidak valid. Hapus lampiran yang bermasalah, lalu unggah kembali.");
}

function object(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function attachment(value: unknown, prefix: string): Attachment {
  const { fileKey, fileName, fileSize } = object(value);
  if (typeof fileKey !== "string" || fileKey.length > 512 || !isSafeKey(fileKey) || !fileKey.startsWith(prefix) ||
      !fileKey.slice(prefix.length) || fileKey.slice(prefix.length).includes("/") ||
      typeof fileName !== "string" || !fileName.trim() || fileName.length > 512 || /[\x00-\x1f\x7f]/.test(fileName) ||
      (fileSize !== undefined && (typeof fileSize !== "string" || !/^\d+(?:\.\d+)? MB$/.test(fileSize)))) invalid();
  return { fileKey, fileName, ...(fileSize ? { fileSize } : {}) };
}

export async function canonicalizeWebTryoutAttachments({
  userId, examId, questions, answers, inspectObject,
}: { userId: string; examId: string; questions: QuestionRow[]; answers: Record<string, unknown>; inspectObject?: InspectObject }) {
  const indexed = new Map(questions.map(q => [q.id, q]));
  const prefix = examAttachmentPrefix(examId);
  const used = new Set<string>();
  const output: [string, unknown][] = [];
  for (const [questionId, value] of Object.entries(answers)) {
    const { attachments, fileKey, fileName, fileSize, receipt: _, ...answer } = object(value);
    if (attachments !== undefined && !Array.isArray(attachments)) invalid();
    const list = (attachments as unknown[] | undefined) ?? [];
    if (!list.length && !fileKey) { output.push([questionId, answer]); continue; }
    const q = indexed.get(questionId);
    const content = object(typeof q?.content === "string" ? JSON.parse(q.content) : q?.content);
    if (!q || (q.type !== "essay" && q.type !== "short_answer") || (!content.acceptsFile && !content.acceptsImage)) invalid();
    if ((list.length && q.type !== "essay") || list.length + (fileKey ? 1 : 0) > TRYOUT_MAX_ATTACHMENTS) invalid();
    const accepted: Attachment[] = [];
    function accept(file: Attachment) {
      if (used.has(file.fileKey) || (!content.acceptsFile && /\.pdf$/i.test(file.fileKey))) invalid();
      used.add(file.fileKey);
      accepted.push(file);
    }
    if (fileKey) {
      const legacy = attachment({ fileKey, fileName }, prefix);
      const uploaded = await inspectObject?.(legacy.fileKey);
      if (!uploaded || !Number.isSafeInteger(uploaded.size) || uploaded.size < 1 || uploaded.size > tryoutGradeAttachmentPolicy.maxBytes ||
          uploaded.metadata.uploadedby !== userId || uploaded.metadata.domain !== "exam-essay-attachment" ||
          (uploaded.metadata.questionid !== undefined && uploaded.metadata.questionid !== questionId)) invalid();
      accept({ ...legacy, fileSize: formatTryoutAttachmentSize(uploaded.size) });
    }
    for (const raw of list) {
      const file = attachment(raw, prefix);
      const token = object(raw).receipt;
      if (typeof token !== "string" || !verifyTryoutAttachment({
        ...file, userId, examId, questionId, requestId: WEB_TRYOUT_ATTACHMENT_SCOPE,
      }, token)) invalid();
      accept(file);
    }
    output.push([questionId, { ...answer, type: q.type, attachments: accepted }]);
  }
  return Object.fromEntries(output);
}
