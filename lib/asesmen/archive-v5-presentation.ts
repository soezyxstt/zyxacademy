import "server-only";
import { z } from "zod";
import { createHash } from "node:crypto";
import { deterministicProductSerialization } from "@/lib/bundle/product-validator";
import { archiveSolutionItemPresentationSchema, type SolutionCollectionItem } from "@/lib/materials/solution-collection";
import { readTryoutMode } from "./tryout-archive";

// Only ordinary JSON data is admissible. Zod object parsing by itself can read inherited
// properties. Reject getters, prototypes, cycles, undefined and nonfinite numbers before parsing.
export function isArchivePlainJson(input: unknown, depth = 0, seen = new Set<object>()): boolean {
  if (depth > 48) return false;
  if (input === null || typeof input === "string" || typeof input === "boolean") return true;
  if (typeof input === "number") return Number.isFinite(input);
  if (typeof input !== "object" || seen.has(input)) return false;
  const array = Array.isArray(input);
  const proto = Object.getPrototypeOf(input);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) return false;
  seen.add(input);
  const keys = Reflect.ownKeys(input);
  if (array && keys.length !== input.length + 1) return false;
  for (const key of keys) {
    if (array && key === "length") continue;
    if (typeof key !== "string" || ["__proto__", "prototype", "constructor"].includes(key) || (array && !/^(0|[1-9]\d*)$/.test(key))) return false;
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor?.enumerable || !("value" in descriptor) || !isArchivePlainJson(descriptor.value, depth + 1, seen)) return false;
  }
  seen.delete(input);
  return true;
}
const id = z.string().min(1).max(160);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const contextSchema = z.strictObject({ environment: z.literal("staging"), authenticated: z.literal(true), hasFullCourseContentAccess: z.literal(true),
  courseId: id, exam: z.strictObject({ id, courseId: id, status: z.literal("published"), type: z.literal("tryout"), settings: z.record(z.string(), z.unknown()) }) });
const slotSchema = z.strictObject({ courseId: id, examId: id, questionId: id, order: z.number().int().nonnegative().safe(), type: id, content: z.record(z.string(), z.unknown()) });
const receiptSchema = z.strictObject({
  scope: z.literal("native_archive_full_course_only"), courseId: id, examId: id, questionId: id, nativeDigest: digest, itemDigest: digest,
  review: z.strictObject({ correctness: z.literal(true), reasoning: z.literal(true), nativeProblemRights: z.literal(true), solutionRights: z.literal(true), visualRights: z.literal(true) }),
});
export type ArchiveCanaryReceipt = z.infer<typeof receiptSchema>;

export function archiveCanaryDigest(value: unknown): string {
  return createHash("sha256").update(deterministicProductSerialization(value)).digest("hex");
}

/** Staging feasibility canary, not release authority. No caller in a learner route until the approval store exists. */
export function projectArchiveCanary(contextInput: unknown, slotInput: unknown, candidate: unknown, receiptInput: unknown) {
  if (!isArchivePlainJson(contextInput) || !isArchivePlainJson(receiptInput)) return null;
  const c = contextSchema.safeParse(contextInput), r = receiptSchema.safeParse(receiptInput);
  if (!c.success || !r.success || readTryoutMode(c.data.exam.settings) !== "archive_review") return null;
  if (!isArchivePlainJson(slotInput)) return null;
  const s = slotSchema.safeParse(slotInput);
  if (!s.success) return null;
  const ctx = c.data, e = ctx.exam, receipt = r.data, slot = s.data;
  if (ctx.courseId !== e.courseId || slot.courseId !== ctx.courseId || slot.examId !== e.id ||
      receipt.courseId !== slot.courseId || receipt.examId !== slot.examId || receipt.questionId !== slot.questionId ||
      archiveCanaryDigest(slot) !== receipt.nativeDigest || !isArchivePlainJson(candidate)) return null;
  const parsed = archiveSolutionItemPresentationSchema.safeParse(candidate);
  if (!parsed.success || parsed.data.id !== slot.questionId || archiveCanaryDigest(parsed.data) !== receipt.itemDigest) return null;
  const item: SolutionCollectionItem = parsed.data;
  // Supplemental reasoning only. The archive owns its prompt, images, answer/choices, grades, attachments and history.
  return { strategy: item.strategy, steps: item.steps, verification: item.verification, misconceptions: item.misconceptions ?? [], visuals: item.visuals };
}
