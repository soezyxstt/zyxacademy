import { createHash } from "node:crypto";
import { z } from "zod";
import { FollowupSchema } from "./followups";

export const inlineConversationIdSchema = z.string().uuid();

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, stableValue(item)]));
}

export function inlineTurnFingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(stableValue(value))).digest("hex");
}

export function inlineTutorSessionId(userId: string, courseId: string, conversationId: string): string {
  return `inline-${inlineTurnFingerprint([userId, courseId, inlineConversationIdSchema.parse(conversationId)])}`;
}

export function inlineTutorRequestKey(userId: string, courseId: string, conversationId: string, requestId: string, free: boolean): string {
  return `${free ? "zyra-free:" : "zyra:"}inline:${inlineTurnFingerprint([userId, courseId, conversationId, requestId.replace(/^zyra(?:-free)?:/, "")])}`;
}

/** Server-only receipt stored with the student row; public history decoders do not expose it. */
export const inlineTutorReceiptSchema = z.object({
  version: z.literal("zyra-inline-turn-v1"),
  requestFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  contextFingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  answer: z.string().min(1).max(100_000),
  responseLanguage: z.enum(["id", "en"]),
  followups: z.array(FollowupSchema).max(3),
  matchedConcepts: z.array(z.string()).max(100),
  confidence: z.number().finite(),
  grounded: z.boolean(),
}).strict();

export type InlineTutorReceipt = z.infer<typeof inlineTutorReceiptSchema>;
