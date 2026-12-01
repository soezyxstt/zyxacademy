import { createHash } from "node:crypto";
import { deterministicProductSerialization } from "@/lib/bundle/product-validator";
import { archiveSolutionItemPresentationSchema, type SolutionCollectionItem } from "@/lib/materials/solution-collection";
import { readTryoutMode } from "./tryout-archive";

type NativeSlot = { courseId: string; examId: string; questionId: string; order: number; type: string; content: unknown };
type RequestContext = {
  environment: "staging" | "production" | "development";
  authenticated: boolean; hasFullCourseContentAccess: boolean;
  courseId: string; exam: { id: string; courseId: string; status: string; type: string; settings: unknown };
};
/** A private, server-side, reviewed manifest. Never construct from question JSON or a client request. */
export type ArchiveCanaryReceipt = {
  scope: "native_archive_full_course_only";
  courseId: string; examId: string; questionId: string; nativeDigest: string; itemDigest: string;
  review: { correctness: boolean; reasoning: boolean; nativeProblemRights: boolean; solutionRights: boolean; visualRights: boolean };
};

export function archiveCanaryDigest(value: unknown): string {
  return createHash("sha256").update(deterministicProductSerialization(value)).digest("hex");
}

/** Staging feasibility canary, not release authority. No caller in a learner route until the approval store exists. */
export function projectArchiveCanary(ctx: RequestContext, slot: NativeSlot, candidate: unknown, receipt: ArchiveCanaryReceipt | null) {
  const e = ctx.exam;
  if (!receipt || ctx.environment !== "staging" || !ctx.authenticated || !ctx.hasFullCourseContentAccess ||
      e.status !== "published" || e.type !== "tryout" || readTryoutMode(e.settings) !== "archive_review" ||
      ctx.courseId !== e.courseId || slot.courseId !== ctx.courseId || slot.examId !== e.id ||
      receipt.scope !== "native_archive_full_course_only" || receipt.courseId !== slot.courseId ||
      receipt.examId !== slot.examId || receipt.questionId !== slot.questionId) return null;
  const checks = receipt.review;
  if (!checks || checks.correctness !== true || checks.reasoning !== true || checks.nativeProblemRights !== true ||
      checks.solutionRights !== true || checks.visualRights !== true || archiveCanaryDigest(slot) !== receipt.nativeDigest) return null;
  const parsed = archiveSolutionItemPresentationSchema.safeParse(candidate);
  if (!parsed.success || parsed.data.id !== slot.questionId || archiveCanaryDigest(parsed.data) !== receipt.itemDigest) return null;
  const item: SolutionCollectionItem = parsed.data;
  // Supplemental reasoning only. The archive owns its prompt, images, answer/choices, grades, attachments and history.
  return { strategy: item.strategy, steps: item.steps, verification: item.verification, misconceptions: item.misconceptions ?? [], visuals: item.visuals };
}
