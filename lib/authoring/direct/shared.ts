import { createHash, randomUUID } from "node:crypto";
import { and, eq, or } from "drizzle-orm";
import { db as defaultDb } from "@/lib/db";
import { auditMutasi, bab, mataKuliah } from "@/db/schema";

export type DirectDb = Pick<typeof defaultDb, "select" | "insert" | "update" | "delete" | "transaction">;

export class DirectAuthoringError extends Error {
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(code: string, message?: string, details?: Record<string, unknown>) {
    super(message ?? code);
    this.name = "DirectAuthoringError";
    this.code = code;
    this.details = details;
  }
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function generateDirectId(prefix: string): string {
  return `${prefix}-${randomUUID().replaceAll("-", "").slice(0, 20)}`;
}

export function computeRevisionToken(parts: readonly (string | number | null | undefined)[]): string {
  return sha256Hex(parts.map((part) => (part == null ? "" : String(part))).join("|")).slice(0, 24);
}

export function assertExpectedRevision(actual: string, expected?: string): void {
  if (expected !== undefined && expected !== actual) {
    throw new DirectAuthoringError(
      "REVISION_CONFLICT",
      "The entity changed since it was last read. Re-read the entity to get the latest revision.",
      { expectedRevision: expected, currentRevision: actual },
    );
  }
}

export function slugifyText(value: string, fallback = "item"): string {
  const normalized = value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return normalized || fallback;
}

export interface TextReplaceSpec {
  find: string;
  replace: string;
  replaceAll?: boolean;
}

export function applyTextReplace(source: string, spec: TextReplaceSpec): string {
  if (!spec.find) {
    throw new DirectAuthoringError("TEXT_FIND_EMPTY", "replaceText.find must not be empty.");
  }
  const occurrences = source.split(spec.find).length - 1;
  if (occurrences === 0) {
    throw new DirectAuthoringError(
      "TEXT_TARGET_NOT_FOUND",
      "Target text was not found in the content.",
      { findPreview: spec.find.slice(0, 120) },
    );
  }
  if (occurrences > 1 && !spec.replaceAll) {
    throw new DirectAuthoringError(
      "TEXT_TARGET_AMBIGUOUS",
      `Target text matched ${occurrences} times. Provide more surrounding context or set replaceAll: true.`,
      { occurrences },
    );
  }
  return spec.replaceAll
    ? source.replaceAll(spec.find, () => spec.replace)
    : source.replace(spec.find, () => spec.replace);
}

export async function resolveCourse(db: DirectDb, courseId: string) {
  const trimmed = courseId.trim();
  const [course] = await db
    .select({ id: mataKuliah.id, legacyCourseId: mataKuliah.legacyCourseId, name: mataKuliah.title })
    .from(mataKuliah)
    .where(or(eq(mataKuliah.id, trimmed), eq(mataKuliah.legacyCourseId, trimmed)))
    .limit(1);
  if (!course) {
    throw new DirectAuthoringError("COURSE_NOT_FOUND", `Course '${trimmed}' was not found.`);
  }
  return course;
}

export async function resolveChapter(db: DirectDb, courseCanonicalId: string, chapterId: string) {
  const trimmed = chapterId.trim();
  const [chapter] = await db
    .select({ id: bab.id, mataKuliahId: bab.mataKuliahId, legacyChapterId: bab.legacyChapterId, title: bab.title })
    .from(bab)
    .where(
      and(
        eq(bab.mataKuliahId, courseCanonicalId),
        or(eq(bab.id, trimmed), eq(bab.legacyChapterId, trimmed)),
      ),
    )
    .limit(1);
  if (!chapter) {
    throw new DirectAuthoringError(
      "CHAPTER_NOT_FOUND",
      `Chapter '${trimmed}' was not found in course '${courseCanonicalId}'.`,
    );
  }
  return chapter;
}

export async function recordDirectAudit(
  tx: Pick<DirectDb, "insert">,
  input: {
    actorId: string;
    entityType: string;
    entityId: string;
    action: string;
    courseId?: string | null;
    beforeSnapshot?: Record<string, unknown> | null;
    afterSnapshot?: Record<string, unknown> | null;
    reason?: string | null;
  },
): Promise<void> {
  await tx.insert(auditMutasi).values({
    id: generateDirectId("audit"),
    actorId: input.actorId,
    entityType: input.entityType,
    entityId: input.entityId,
    action: input.action,
    beforeSnapshot: input.beforeSnapshot ?? null,
    afterSnapshot: input.afterSnapshot ?? null,
    courseId: input.courseId ?? null,
    outcome: "success",
    reason: input.reason ?? null,
  });
}

export function resolvePublishTarget(input: {
  isNew: boolean;
  currentStatus?: string;
  publish?: boolean;
  canPublish: boolean;
}): "draft" | "published" {
  if (input.isNew) {
    if (input.publish) {
      if (!input.canPublish) {
        throw new DirectAuthoringError("AUTHORING_MCP_SCOPE_REQUIRED:authoring:publish");
      }
      return "published";
    }
    return "draft";
  }

  if (input.currentStatus === "published") {
    // Both live edits and unpublishing a live entity require authoring:publish scope.
    if (!input.canPublish) {
      throw new DirectAuthoringError(
        "AUTHORING_MCP_SCOPE_REQUIRED:authoring:publish",
        "Modifying or unpublishing a live entity requires authoring:publish scope.",
      );
    }
    if (input.publish === false) {
      return "draft";
    }
    return "published";
  }

  if (input.publish === true) {
    if (!input.canPublish) {
      throw new DirectAuthoringError("AUTHORING_MCP_SCOPE_REQUIRED:authoring:publish");
    }
    return "published";
  }
  return "draft";
}

export function assertStatusTransitionScope(input: {
  currentStatus: string;
  targetStatus: string;
  canPublish: boolean;
  canWithdraw: boolean;
}): void {
  if (input.targetStatus === "published" && !input.canPublish) {
    throw new DirectAuthoringError("AUTHORING_MCP_SCOPE_REQUIRED:authoring:publish");
  }
  if ((input.targetStatus === "withdrawn" || input.targetStatus === "retired") && !input.canWithdraw) {
    throw new DirectAuthoringError("AUTHORING_MCP_SCOPE_REQUIRED:authoring:withdraw");
  }
  if (input.currentStatus === "published" && input.targetStatus === "draft" && !input.canPublish && !input.canWithdraw) {
    throw new DirectAuthoringError(
      "AUTHORING_MCP_SCOPE_REQUIRED:authoring:publish",
      "Unpublishing a live entity to draft requires authoring:publish or authoring:withdraw scope.",
    );
  }
}

export function mapDirectDbError(error: unknown): DirectAuthoringError | null {
  if (!error || typeof error !== "object") return null;
  const candidate = (error as { cause?: unknown }).cause ?? error;
  const pgCode = typeof (candidate as { code?: unknown })?.code === "string"
    ? (candidate as { code: string }).code
    : undefined;
  if (pgCode === "23505") {
    return new DirectAuthoringError("UNIQUE_CONSTRAINT_CONFLICT", "A record with the same unique key, code, slug, or order already exists.");
  }
  if (pgCode === "23503") {
    return new DirectAuthoringError("REFERENCE_NOT_FOUND", "One or more referenced records (course, chapter, idea, or section) do not exist.");
  }
  if (pgCode === "23514") {
    return new DirectAuthoringError("CONSTRAINT_VIOLATION", "The supplied values violate a database domain constraint.");
  }
  return null;
}
