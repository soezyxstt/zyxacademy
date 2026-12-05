import { and, asc, eq, ilike } from "drizzle-orm";
import { db as defaultDb } from "@/lib/db";
import { diktatIde, diktatMateri } from "@/db/schema";
import {
  applyTextReplace,
  assertExpectedRevision,
  assertStatusTransitionScope,
  computeRevisionToken,
  DirectAuthoringError,
  generateDirectId,
  recordDirectAudit,
  resolveChapter,
  resolveCourse,
  resolvePublishTarget,
  sha256Hex,
  type DirectDb,
  type TextReplaceSpec,
} from "./shared";

function diktatRevision(row: {
  id: string;
  version: number;
  status: string;
  generationHash: string;
}): string {
  return computeRevisionToken([row.id, row.version, row.status, row.generationHash]);
}

export async function listDirectDiktats(
  db: DirectDb = defaultDb,
  input: {
    courseId: string;
    chapterId?: string;
    status?: "draft" | "in_review" | "published" | "withdrawn";
    query?: string;
    limit?: number;
  },
) {
  const course = await resolveCourse(db, input.courseId);
  const chapter = input.chapterId ? await resolveChapter(db, course.id, input.chapterId) : null;
  const conditions = [eq(diktatMateri.mataKuliahId, course.id)];
  if (chapter) conditions.push(eq(diktatMateri.babId, chapter.id));
  if (input.status) conditions.push(eq(diktatMateri.status, input.status));
  if (input.query?.trim()) {
    conditions.push(ilike(diktatMateri.title, `%${input.query.trim()}%`));
  }

  const rows = await db
    .select({
      id: diktatMateri.id,
      mataKuliahId: diktatMateri.mataKuliahId,
      babId: diktatMateri.babId,
      title: diktatMateri.title,
      fileKey: diktatMateri.fileKey,
      version: diktatMateri.version,
      status: diktatMateri.status,
      generationHash: diktatMateri.generationHash,
      publishedAt: diktatMateri.publishedAt,
      updatedAt: diktatMateri.updatedAt,
    })
    .from(diktatMateri)
    .where(and(...conditions))
    .orderBy(asc(diktatMateri.title), asc(diktatMateri.id))
    .limit(Math.min(Math.max(input.limit ?? 50, 1), 200));

  return {
    courseId: course.id,
    chapterId: chapter?.id ?? null,
    items: rows.map((row) => ({
      id: row.id,
      chapterId: row.babId,
      title: row.title,
      hasPdf: Boolean(row.fileKey),
      fileKey: row.fileKey,
      version: row.version,
      status: row.status,
      revision: diktatRevision(row),
      publishedAt: row.publishedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    })),
  };
}

export async function getDirectDiktat(db: DirectDb = defaultDb, diktatId: string) {
  const [row] = await db.select().from(diktatMateri).where(eq(diktatMateri.id, diktatId)).limit(1);
  if (!row) {
    throw new DirectAuthoringError("DIKTAT_NOT_FOUND", `Diktat '${diktatId}' was not found.`);
  }
  const ideas = await db
    .select({ ideId: diktatIde.ideId, weight: diktatIde.weight })
    .from(diktatIde)
    .where(eq(diktatIde.diktatMateriId, row.id));

  return {
    id: row.id,
    courseId: row.mataKuliahId,
    chapterId: row.babId,
    examScope: row.examScope ?? null,
    title: row.title,
    translations: row.translations ?? null,
    contentMarkdown: row.contentMarkdown,
    fileKey: row.fileKey,
    version: row.version,
    status: row.status,
    revision: diktatRevision(row),
    ideaLinks: ideas.map((i) => ({ ideaId: i.ideId, weight: i.weight })),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function upsertDirectDiktat(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish: boolean;
    id?: string;
    expectedRevision?: string;
    courseId?: string;
    chapterId?: string | null;
    title?: string;
    contentMarkdown?: string;
    translations?: import("@/lib/study/presentation").StudyTranslations<"title" | "contentMarkdown"> | null;
    fileKey?: string | null;
    ideaLinks?: Array<{ ideaId: string; weight?: number }>;
    publish?: boolean;
    reason?: string;
  },
) {
  return db.transaction(async (tx) => {
    const now = new Date();
    if (input.id) {
      const [existing] = await tx.select().from(diktatMateri).where(eq(diktatMateri.id, input.id)).limit(1);
      if (!existing) {
        throw new DirectAuthoringError("DIKTAT_NOT_FOUND", `Diktat '${input.id}' was not found.`);
      }
      assertExpectedRevision(diktatRevision(existing), input.expectedRevision);
      const nextStatus = resolvePublishTarget({
        isNew: false,
        currentStatus: existing.status,
        publish: input.publish,
        canPublish: input.canPublish,
      });

      const nextTitle = input.title?.trim() ?? existing.title;
      const nextMarkdown = input.contentMarkdown ?? existing.contentMarkdown;
      const nextTranslations = input.translations === undefined ? existing.translations : input.translations;
      const nextFileKey = input.fileKey === undefined ? existing.fileKey : input.fileKey;
      const nextGenHash = sha256Hex(JSON.stringify({ nextTitle, nextMarkdown, nextTranslations, nextFileKey, t: now.getTime() }));

      const [updated] = await tx
        .update(diktatMateri)
        .set({
          title: nextTitle,
          contentMarkdown: nextMarkdown,
          translations: nextTranslations,
          fileKey: nextFileKey,
          status: nextStatus,
          generationHash: nextGenHash,
          curatorId: input.actorId,
          publishedAt: nextStatus === "published" ? existing.publishedAt ?? now : existing.publishedAt,
        })
        .where(eq(diktatMateri.id, existing.id))
        .returning();

      if (input.ideaLinks !== undefined) {
        await tx.delete(diktatIde).where(eq(diktatIde.diktatMateriId, existing.id));
        if (input.ideaLinks.length > 0) {
          await tx.insert(diktatIde).values(
            input.ideaLinks.map((link) => ({
              id: generateDirectId("dik-ide"),
              diktatMateriId: existing.id,
              ideId: link.ideaId,
              weight: link.weight ?? 1 / input.ideaLinks!.length,
            })),
          );
        }
      }

      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "diktat",
        entityId: updated.id,
        action: nextStatus === "published" ? "direct_update_live" : "direct_update_draft",
        courseId: updated.mataKuliahId,
        beforeSnapshot: { title: existing.title, status: existing.status, generationHash: existing.generationHash },
        afterSnapshot: { title: updated.title, status: updated.status, generationHash: updated.generationHash },
        reason: input.reason ?? "Direct diktat update",
      });

      return {
        id: updated.id,
        title: updated.title,
        status: updated.status,
        version: updated.version,
        revision: diktatRevision(updated),
        liveUpdated: updated.status === "published",
      };
    }

    if (!input.courseId || !input.title?.trim() || !input.contentMarkdown?.trim()) {
      throw new DirectAuthoringError(
        "DIKTAT_FIELDS_REQUIRED",
        "courseId, title, and contentMarkdown are required when creating a Diktat.",
      );
    }
    const course = await resolveCourse(tx, input.courseId);
    const chapter = input.chapterId ? await resolveChapter(tx, course.id, input.chapterId) : null;
    const status = resolvePublishTarget({
      isNew: true,
      publish: input.publish,
      canPublish: input.canPublish,
    });

    const newId = generateDirectId("dik");
    const title = input.title.trim();
    const contentMarkdown = input.contentMarkdown;
    const sourceHash = sha256Hex(`direct:${course.id}:${chapter?.id ?? "course"}:${newId}`);
    const generationHash = sha256Hex(JSON.stringify({ newId, title, contentMarkdown }));

    const [created] = await tx
      .insert(diktatMateri)
      .values({
        id: newId,
        mataKuliahId: course.id,
        babId: chapter?.id ?? null,
        title,
        translations: input.translations ?? null,
        contentMarkdown,
        fileKey: input.fileKey ?? null,
        version: 1,
        status,
        sourceHash,
        generationHash,
        creatorId: input.actorId,
        curatorId: input.actorId,
        publishedAt: status === "published" ? now : null,
      })
      .returning();

    if (input.ideaLinks && input.ideaLinks.length > 0) {
      await tx.insert(diktatIde).values(
        input.ideaLinks.map((link) => ({
          id: generateDirectId("dik-ide"),
          diktatMateriId: created.id,
          ideId: link.ideaId,
          weight: link.weight ?? 1 / input.ideaLinks!.length,
        })),
      );
    }

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "diktat",
      entityId: created.id,
      action: status === "published" ? "direct_create_live" : "direct_create_draft",
      courseId: course.id,
      beforeSnapshot: null,
      afterSnapshot: { title: created.title, status: created.status },
      reason: input.reason ?? "Direct diktat creation",
    });

    return {
      id: created.id,
      title: created.title,
      status: created.status,
      version: created.version,
      revision: diktatRevision(created),
      liveUpdated: created.status === "published",
    };
  });
}

export async function patchDirectDiktat(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish: boolean;
    id: string;
    expectedRevision?: string;
    title?: string;
    replaceText?: TextReplaceSpec;
    contentMarkdown?: string;
    translations?: import("@/lib/study/presentation").StudyTranslations<"title" | "contentMarkdown"> | null;
    fileKey?: string | null;
    publish?: boolean;
    reason?: string;
  },
) {
  const existing = await getDirectDiktat(db, input.id);
  const nextMarkdown = input.replaceText
    ? applyTextReplace(existing.contentMarkdown, input.replaceText)
    : input.contentMarkdown;

  return upsertDirectDiktat(db, {
    actorId: input.actorId,
    canPublish: input.canPublish,
    id: input.id,
    expectedRevision: input.expectedRevision ?? existing.revision,
    title: input.title,
    contentMarkdown: nextMarkdown,
    translations: input.translations,
    fileKey: input.fileKey,
    publish: input.publish,
    reason: input.reason ?? "Direct diktat patch",
  });
}

export async function setDirectDiktatStatus(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish?: boolean;
    canWithdraw?: boolean;
    id: string;
    expectedRevision?: string;
    status: "draft" | "published" | "withdrawn";
    reason?: string;
  },
) {
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(diktatMateri).where(eq(diktatMateri.id, input.id)).limit(1);
    if (!existing) {
      throw new DirectAuthoringError("DIKTAT_NOT_FOUND", `Diktat '${input.id}' was not found.`);
    }
    assertExpectedRevision(diktatRevision(existing), input.expectedRevision);
    assertStatusTransitionScope({
      currentStatus: existing.status,
      targetStatus: input.status,
      canPublish: input.canPublish ?? true,
      canWithdraw: input.canWithdraw ?? true,
    });
    const now = new Date();
    const [updated] = await tx
      .update(diktatMateri)
      .set({
        status: input.status,
        curatorId: input.actorId,
        publishedAt: input.status === "published" ? existing.publishedAt ?? now : existing.publishedAt,
      })
      .where(eq(diktatMateri.id, existing.id))
      .returning();

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "diktat",
      entityId: updated.id,
      action: `direct_status_${input.status}`,
      courseId: updated.mataKuliahId,
      beforeSnapshot: { status: existing.status },
      afterSnapshot: { status: updated.status },
      reason: input.reason ?? null,
    });

    return {
      id: updated.id,
      status: updated.status,
      revision: diktatRevision(updated),
    };
  });
}
