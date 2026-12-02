import "server-only";
import { z } from "zod";
import type { CourseAccessResult } from "@/lib/student/course-access";
import { archiveCanaryDigest, isArchivePlainJson, projectArchiveCanary } from "./archive-v5-presentation";

export const ARCHIVE_RECEIPT_CANARY = {
  courseId: "synthetic-archive-v5-course",
  examId: "synthetic-archive-v5-exam",
  questionId: "synthetic-archive-v5-question",
} as const;
export const ARCHIVE_RECEIPT_CANARY_STUDENT = "synthetic-archive-v5-student" as const;
const scope = "native_archive_full_course_only" as const;
const profile = "native_archive_v5_canary_receipt.v1" as const;
const id = z.string().min(1).max(160);
const sha = z.string().regex(/^[a-f0-9]{64}$/);
const time = z.number().int().nonnegative().safe();
const revision = z.number().int().positive().safe();
const keySchema = z.strictObject({
  courseId: z.literal(ARCHIVE_RECEIPT_CANARY.courseId),
  examId: z.literal(ARCHIVE_RECEIPT_CANARY.examId),
  questionId: z.literal(ARCHIVE_RECEIPT_CANARY.questionId),
});
type ArchiveKey = z.infer<typeof keySchema>;
const nativeExam = z.strictObject({ id, courseId: id, status: z.string(), type: z.string(), settings: z.record(z.string(), z.json()) });
const nativeSlot = z.strictObject({ courseId: id, examId: id, questionId: id, order: z.number().int().nonnegative().safe(), type: id, content: z.record(z.string(), z.json()) });
const approval = z.strictObject({ actorId: id, at: time });
const binding = z.strictObject({
  revision, nativeExamDigest: sha, nativeSlotDigest: sha,
  nativeAssetManifestDigest: sha, candidateDigest: sha,
});
const receiptSchema = z.strictObject({
  profile: z.literal(profile), audience: z.literal(scope), key: keySchema, binding,
  receiptId: id, authorId: id, reviewedBy: approval, approvedBy: approval, evidenceDigest: sha,
  notBefore: time, expiresAt: time,
});
const asset = z.strictObject({ immutableKey: id, contentDigest: sha });
const activeGrant = z.strictObject({
  grantId: id, key: keySchema, kind: z.enum(["problem", "solution", "figures"]), audience: z.literal(scope),
  environment: z.literal("staging"), ownerRef: id, sourceDigest: sha, expiresAt: time,
});
const sourceGrant = z.strictObject({ grantId: id, sourceDigest: sha, ownerRef: id });
const evidenceSchema = z.strictObject({
  key: keySchema, binding, audience: z.literal(scope), environment: z.literal("staging"),
  problem: sourceGrant, solution: sourceGrant, figures: sourceGrant,
  submittedAt: time, validUntil: time,
});
const accessSchema = z.strictObject({
  requestedCourseId: id, legacyCourseId: id, isAuthenticated: z.literal(true),
  hasCourseAccess: z.literal(true), hasFullContentAccess: z.literal(true),
});
type NativeAccess = Pick<CourseAccessResult, "requestedCourseId" | "legacyCourseId" | "isAuthenticated" | "hasCourseAccess" | "hasFullContentAccess">;
const snapshotSchema = z.strictObject({
  now: time, caller: z.literal(ARCHIVE_RECEIPT_CANARY_STUDENT), access: accessSchema,
  exam: nativeExam, slot: nativeSlot, nativeAssets: z.array(asset).min(1).max(50),
  version: revision, candidate: z.json(),
  evidence: evidenceSchema, receipt: receiptSchema,
  activeReceiptId: id, revokedAt: time.nullable(), currentGrants: z.array(activeGrant).length(3),
  currentAcademicReviewerIds: z.array(id).max(50), currentAdminIds: z.array(id).max(50),
});

type ConsistentArchiveSnapshot = ReturnType<typeof snapshotSchema.parse>;
/**
 * Server-owned read seam. No DB/API implementation or learner caller exists.
 * One uncached snapshot must resolve the current server session, existing resolveCourseAccess result, native
 * rows, exact immutable asset versions and separate approval/current roles atomically with revocation.
 * Never hydrate this interface from an HTTP request, from exam JSON, or from the author.
 */
export interface SyntheticArchiveReceiptRepository {
  readCurrentForSession(key: ArchiveKey): Promise<unknown>;
}
const digest = archiveCanaryDigest;
function checkNativeAccess(access: NativeAccess, key: ArchiveKey) {
  return access.requestedCourseId === key.courseId && access.legacyCourseId === key.courseId &&
    access.isAuthenticated === true && access.hasCourseAccess === true && access.hasFullContentAccess === true;
}
function admission(s: ConsistentArchiveSnapshot, key: ArchiveKey) {
  const { receipt: r, evidence: e, now, exam, slot } = s;
  if (!checkNativeAccess(s.access, key) || r.receiptId !== s.activeReceiptId || s.revokedAt !== null ||
      r.notBefore > now || r.expiresAt <= now || e.validUntil <= now || e.validUntil < r.expiresAt ||
      e.submittedAt > r.reviewedBy.at || r.reviewedBy.at > r.approvedBy.at || r.approvedBy.at > r.notBefore ||
      new Set([r.authorId, r.reviewedBy.actorId, r.approvedBy.actorId]).size !== 3 ||
      !s.currentAcademicReviewerIds.includes(r.reviewedBy.actorId) || !s.currentAdminIds.includes(r.approvedBy.actorId) ||
      digest(r.key) !== digest(key) || digest(e.key) !== digest(key) ||
      exam.id !== key.examId || exam.courseId !== key.courseId || slot.questionId !== key.questionId ||
      slot.examId !== key.examId || slot.courseId !== key.courseId) return null;
  // Keep separate repository authorities for per-kind grants and content-addressed native media.
  if (new Set(s.nativeAssets.map(a => a.immutableKey)).size !== s.nativeAssets.length ||
      s.nativeAssets.some(a => a.immutableKey !== `sha256:${a.contentDigest}`) ||
      new Set(s.currentGrants.map(g => g.grantId)).size !== 3) return null;
  for (const kind of ["problem", "solution", "figures"] as const) {
    const asserted = e[kind];
    const current = s.currentGrants.find(g => g.grantId === asserted.grantId);
    if (!current || digest(current.key) !== digest(key) || current.kind !== kind ||
        current.ownerRef !== asserted.ownerRef || current.sourceDigest !== asserted.sourceDigest ||
        current.expiresAt <= now || current.expiresAt < r.expiresAt) return null;
  }
  const actual = {
    revision: s.version,
    nativeExamDigest: digest(exam),
    nativeSlotDigest: digest(slot),
    nativeAssetManifestDigest: digest([...s.nativeAssets].sort((a,b) => a.immutableKey < b.immutableKey ? -1 : a.immutableKey > b.immutableKey ? 1 : 0)),
    candidateDigest: digest(s.candidate),
  };
  if (digest(actual) !== digest(r.binding) || digest(actual) !== digest(e.binding) ||
      e.figures.sourceDigest !== actual.nativeAssetManifestDigest || digest(e) !== r.evidenceDigest) return null;
  return projectArchiveCanary(
    { environment: "staging", authenticated: true, hasFullCourseContentAccess: true, courseId: key.courseId, exam },
    slot, s.candidate,
    { scope, ...key, nativeDigest: actual.nativeSlotDigest, itemDigest: actual.candidateDigest,
      review: { correctness:true, reasoning:true, nativeProblemRights:true, solutionRights:true, visualRights:true } },
  );
}

/** Returns reasoning only for one synthetic staging fixture, never writes or releases any content. */
export async function readSyntheticArchiveReasoning(
  repository: SyntheticArchiveReceiptRepository,
  environmentFromServer: "staging" | "production" | "development",
  requested: unknown,
) {
  if (environmentFromServer !== "staging") return null;
  try {
    if (!isArchivePlainJson(requested)) return null;
    const key = keySchema.safeParse(requested);
    if (!key.success) return null;
    // Authorization failures, broken fixture repository, or stale state all keep the native renderer.
    const value = await repository.readCurrentForSession(key.data);
    if (!isArchivePlainJson(value)) return null;
    const snapshot = snapshotSchema.safeParse(value);
    if (!snapshot.success) return null;
    return admission(snapshot.data, key.data);
  } catch {
    return null;
  }
}
