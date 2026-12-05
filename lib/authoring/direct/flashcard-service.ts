import { and, asc, eq, ilike } from "drizzle-orm";
import { db as defaultDb } from "@/lib/db";
import { flashcard, flashcardIde, setFlashcard } from "@/db/schema";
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

function setRevision(row: { id: string; version: number; status: string; generationHash: string }): string {
  return computeRevisionToken([row.id, row.version, row.status, row.generationHash]);
}

function cardRevision(row: { id: string; version: number; status: string; generationHash: string }): string {
  return computeRevisionToken([row.id, row.version, row.status, row.generationHash]);
}

export async function listDirectFlashcardSets(
  db: DirectDb = defaultDb,
  input: {
    courseId: string;
    chapterId?: string;
    status?: "draft" | "in_review" | "published" | "retired";
    query?: string;
    limit?: number;
  },
) {
  const course = await resolveCourse(db, input.courseId);
  const chapter = input.chapterId ? await resolveChapter(db, course.id, input.chapterId) : null;
  const conditions = [eq(setFlashcard.mataKuliahId, course.id)];
  if (chapter) conditions.push(eq(setFlashcard.babId, chapter.id));
  if (input.status) conditions.push(eq(setFlashcard.status, input.status));
  if (input.query?.trim()) {
    conditions.push(ilike(setFlashcard.title, `%${input.query.trim()}%`));
  }

  const rows = await db
    .select()
    .from(setFlashcard)
    .where(and(...conditions))
    .orderBy(asc(setFlashcard.title), asc(setFlashcard.id))
    .limit(Math.min(Math.max(input.limit ?? 50, 1), 200));

  return {
    courseId: course.id,
    chapterId: chapter?.id ?? null,
    items: rows.map((row) => ({
      id: row.id,
      chapterId: row.babId,
      title: row.title,
      version: row.version,
      status: row.status,
      revision: setRevision(row),
      updatedAt: row.updatedAt.toISOString(),
    })),
  };
}

export async function getDirectFlashcardSet(db: DirectDb = defaultDb, setId: string) {
  const [setRow] = await db.select().from(setFlashcard).where(eq(setFlashcard.id, setId)).limit(1);
  if (!setRow) {
    throw new DirectAuthoringError("FLASHCARD_SET_NOT_FOUND", `Flashcard set '${setId}' was not found.`);
  }
  const cards = await db
    .select()
    .from(flashcard)
    .where(eq(flashcard.setFlashcardId, setRow.id))
    .orderBy(asc(flashcard.createdAt), asc(flashcard.id));

  return {
    id: setRow.id,
    courseId: setRow.mataKuliahId,
    chapterId: setRow.babId,
    title: setRow.title,
    translations: setRow.translations ?? null,
    version: setRow.version,
    status: setRow.status,
    revision: setRevision(setRow),
    cards: cards.map((c) => ({
      id: c.id,
      front: c.front,
      back: c.back,
      explanation: c.explanation ?? null,
      translations: c.translations ?? null,
      status: c.status,
      version: c.version,
      revision: cardRevision(c),
      updatedAt: c.updatedAt.toISOString(),
    })),
    updatedAt: setRow.updatedAt.toISOString(),
  };
}

export async function upsertDirectFlashcardSet(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish: boolean;
    id?: string;
    expectedRevision?: string;
    courseId?: string;
    chapterId?: string | null;
    title?: string;
    translations?: import("@/lib/study/presentation").StudyTranslations<"title"> | null;
    publish?: boolean;
    reason?: string;
  },
) {
  return db.transaction(async (tx) => {
    const now = new Date();
    if (input.id) {
      const [existing] = await tx.select().from(setFlashcard).where(eq(setFlashcard.id, input.id)).limit(1);
      if (!existing) {
        throw new DirectAuthoringError("FLASHCARD_SET_NOT_FOUND", `Flashcard set '${input.id}' was not found.`);
      }
      assertExpectedRevision(setRevision(existing), input.expectedRevision);
      const nextStatus = resolvePublishTarget({
        isNew: false,
        currentStatus: existing.status,
        publish: input.publish,
        canPublish: input.canPublish,
      });
      const nextTitle = input.title?.trim() ?? existing.title;
      const nextTranslations = input.translations === undefined ? existing.translations : input.translations;
      const nextHash = sha256Hex(JSON.stringify({ nextTitle, nextTranslations, t: now.getTime() }));

      const [updated] = await tx
        .update(setFlashcard)
        .set({
          title: nextTitle,
          translations: nextTranslations,
          status: nextStatus,
          generationHash: nextHash,
          curatorId: input.actorId,
          publishedAt: nextStatus === "published" ? existing.publishedAt ?? now : existing.publishedAt,
        })
        .where(eq(setFlashcard.id, existing.id))
        .returning();

      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "flashcard_set",
        entityId: updated.id,
        action: nextStatus === "published" ? "direct_update_live" : "direct_update_draft",
        courseId: updated.mataKuliahId,
        beforeSnapshot: { title: existing.title, status: existing.status },
        afterSnapshot: { title: updated.title, status: updated.status },
        reason: input.reason ?? "Direct flashcard set update",
      });

      return {
        id: updated.id,
        title: updated.title,
        status: updated.status,
        revision: setRevision(updated),
        liveUpdated: updated.status === "published",
      };
    }

    if (!input.courseId || !input.title?.trim()) {
      throw new DirectAuthoringError(
        "FLASHCARD_SET_FIELDS_REQUIRED",
        "courseId and title are required when creating a flashcard set.",
      );
    }
    const course = await resolveCourse(tx, input.courseId);
    const chapter = input.chapterId ? await resolveChapter(tx, course.id, input.chapterId) : null;
    const status = resolvePublishTarget({
      isNew: true,
      publish: input.publish,
      canPublish: input.canPublish,
    });
    const newId = generateDirectId("fcset");
    const title = input.title.trim();
    const generationHash = sha256Hex(JSON.stringify({ newId, title }));

    const [created] = await tx
      .insert(setFlashcard)
      .values({
        id: newId,
        mataKuliahId: course.id,
        babId: chapter?.id ?? null,
        title,
        translations: input.translations ?? null,
        version: 1,
        status,
        generationHash,
        creatorId: input.actorId,
        curatorId: input.actorId,
        publishedAt: status === "published" ? now : null,
      })
      .returning();

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "flashcard_set",
      entityId: created.id,
      action: status === "published" ? "direct_create_live" : "direct_create_draft",
      courseId: course.id,
      beforeSnapshot: null,
      afterSnapshot: { title: created.title, status: created.status },
      reason: input.reason ?? "Direct flashcard set creation",
    });

    return {
      id: created.id,
      title: created.title,
      status: created.status,
      revision: setRevision(created),
      liveUpdated: created.status === "published",
    };
  });
}

export async function upsertDirectFlashcard(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish: boolean;
    setId: string;
    cardId?: string;
    expectedRevision?: string;
    front?: string;
    back?: string;
    explanation?: string | null;
    replaceFront?: TextReplaceSpec;
    replaceBack?: TextReplaceSpec;
    translations?: import("@/lib/study/presentation").StudyTranslations<"front" | "back" | "explanation"> | null;
    ideaIds?: string[];
    publish?: boolean;
    remove?: boolean;
    reason?: string;
  },
) {
  return db.transaction(async (tx) => {
    const [setRow] = await tx.select().from(setFlashcard).where(eq(setFlashcard.id, input.setId)).limit(1);
    if (!setRow) {
      throw new DirectAuthoringError("FLASHCARD_SET_NOT_FOUND", `Flashcard set '${input.setId}' was not found.`);
    }

    if (input.cardId) {
      const [existing] = await tx.select().from(flashcard).where(eq(flashcard.id, input.cardId)).limit(1);
      if (!existing || existing.setFlashcardId !== setRow.id) {
        throw new DirectAuthoringError("FLASHCARD_NOT_FOUND", `Flashcard '${input.cardId}' was not found in set '${setRow.id}'.`);
      }
      assertExpectedRevision(cardRevision(existing), input.expectedRevision);

      if (input.remove) {
        if (existing.status === "published" && !input.canPublish) {
          throw new DirectAuthoringError("AUTHORING_MCP_SCOPE_REQUIRED:authoring:publish");
        }
        await tx.delete(flashcard).where(eq(flashcard.id, existing.id));
        await recordDirectAudit(tx, {
          actorId: input.actorId,
          entityType: "flashcard",
          entityId: existing.id,
          action: "direct_delete",
          courseId: setRow.mataKuliahId,
          beforeSnapshot: { front: existing.front, back: existing.back },
          afterSnapshot: null,
          reason: input.reason ?? "Direct flashcard deletion",
        });
        return { deleted: true, id: existing.id };
      }

      const nextStatus = resolvePublishTarget({
        isNew: false,
        currentStatus: existing.status,
        publish: input.publish,
        canPublish: input.canPublish,
      });
      const nextFront = input.replaceFront
        ? applyTextReplace(existing.front, input.replaceFront)
        : input.front?.trim() ?? existing.front;
      const nextBack = input.replaceBack
        ? applyTextReplace(existing.back, input.replaceBack)
        : input.back?.trim() ?? existing.back;
      const nextExplanation = input.explanation === undefined ? existing.explanation : input.explanation;
      const nextTranslations = input.translations === undefined ? existing.translations : input.translations;
      const nextHash = sha256Hex(JSON.stringify({ nextFront, nextBack, nextExplanation, nextTranslations, t: Date.now() }));

      const [updated] = await tx
        .update(flashcard)
        .set({
          front: nextFront,
          back: nextBack,
          explanation: nextExplanation,
          translations: nextTranslations,
          status: nextStatus,
          generationHash: nextHash,
        })
        .where(eq(flashcard.id, existing.id))
        .returning();

      if (input.ideaIds !== undefined) {
        await tx.delete(flashcardIde).where(eq(flashcardIde.flashcardId, existing.id));
        if (input.ideaIds.length > 0) {
          await tx.insert(flashcardIde).values(
            input.ideaIds.map((ideaId) => ({
              id: generateDirectId("fc-ide"),
              flashcardId: existing.id,
              ideId: ideaId,
              weight: 1 / input.ideaIds!.length,
            })),
          );
        }
      }

      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "flashcard",
        entityId: updated.id,
        action: nextStatus === "published" ? "direct_update_live" : "direct_update_draft",
        courseId: setRow.mataKuliahId,
        beforeSnapshot: { front: existing.front, back: existing.back, status: existing.status },
        afterSnapshot: { front: updated.front, back: updated.back, status: updated.status },
        reason: input.reason ?? "Direct flashcard update",
      });

      return {
        id: updated.id,
        setId: setRow.id,
        status: updated.status,
        revision: cardRevision(updated),
        liveUpdated: updated.status === "published",
      };
    }

    // Create new flashcard
    if (!input.front?.trim() || !input.back?.trim()) {
      throw new DirectAuthoringError("FLASHCARD_FIELDS_REQUIRED", "front and back are required when creating a flashcard.");
    }
    const status = resolvePublishTarget({
      isNew: true,
      publish: input.publish ?? setRow.status === "published",
      canPublish: input.canPublish,
    });
    const newId = generateDirectId("fc");
    const front = input.front.trim();
    const back = input.back.trim();
    const generationHash = sha256Hex(JSON.stringify({ newId, front, back }));

    const [created] = await tx
      .insert(flashcard)
      .values({
        id: newId,
        setFlashcardId: setRow.id,
        front,
        back,
        explanation: input.explanation ?? null,
        translations: input.translations ?? null,
        version: 1,
        status,
        generationHash,
      })
      .returning();

    if (input.ideaIds && input.ideaIds.length > 0) {
      await tx.insert(flashcardIde).values(
        input.ideaIds.map((ideaId) => ({
          id: generateDirectId("fc-ide"),
          flashcardId: created.id,
          ideId: ideaId,
          weight: 1 / input.ideaIds!.length,
        })),
      );
    }

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "flashcard",
      entityId: created.id,
      action: status === "published" ? "direct_create_live" : "direct_create_draft",
      courseId: setRow.mataKuliahId,
      beforeSnapshot: null,
      afterSnapshot: { front: created.front, back: created.back, status: created.status },
      reason: input.reason ?? "Direct flashcard creation",
    });

    return {
      id: created.id,
      setId: setRow.id,
      status: created.status,
      revision: cardRevision(created),
      liveUpdated: created.status === "published",
    };
  });
}

export async function setDirectFlashcardStatus(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish?: boolean;
    canWithdraw?: boolean;
    targetType: "set" | "card";
    id: string;
    expectedRevision?: string;
    status: "draft" | "published" | "retired";
    reason?: string;
  },
) {
  return db.transaction(async (tx) => {
    const now = new Date();
    if (input.targetType === "set") {
      const [existing] = await tx.select().from(setFlashcard).where(eq(setFlashcard.id, input.id)).limit(1);
      if (!existing) {
        throw new DirectAuthoringError("FLASHCARD_SET_NOT_FOUND", `Flashcard set '${input.id}' was not found.`);
      }
      assertExpectedRevision(setRevision(existing), input.expectedRevision);
      assertStatusTransitionScope({
        currentStatus: existing.status,
        targetStatus: input.status,
        canPublish: input.canPublish ?? true,
        canWithdraw: input.canWithdraw ?? true,
      });
      const [updated] = await tx
        .update(setFlashcard)
        .set({
          status: input.status,
          curatorId: input.actorId,
          publishedAt: input.status === "published" ? existing.publishedAt ?? now : existing.publishedAt,
        })
        .where(eq(setFlashcard.id, existing.id))
        .returning();

      await tx
        .update(flashcard)
        .set({ status: input.status })
        .where(eq(flashcard.setFlashcardId, existing.id));

      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "flashcard_set",
        entityId: updated.id,
        action: `direct_status_${input.status}`,
        courseId: updated.mataKuliahId,
        beforeSnapshot: { status: existing.status },
        afterSnapshot: { status: updated.status },
        reason: input.reason ?? null,
      });

      return { targetType: "set" as const, id: updated.id, status: updated.status, revision: setRevision(updated) };
    }

    const [existing] = await tx.select().from(flashcard).where(eq(flashcard.id, input.id)).limit(1);
    if (!existing) {
      throw new DirectAuthoringError("FLASHCARD_NOT_FOUND", `Flashcard '${input.id}' was not found.`);
    }
    assertExpectedRevision(cardRevision(existing), input.expectedRevision);
    assertStatusTransitionScope({
      currentStatus: existing.status,
      targetStatus: input.status,
      canPublish: input.canPublish ?? true,
      canWithdraw: input.canWithdraw ?? true,
    });
    const [updated] = await tx
      .update(flashcard)
      .set({ status: input.status })
      .where(eq(flashcard.id, existing.id))
      .returning();

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "flashcard",
      entityId: updated.id,
      action: `direct_status_${input.status}`,
      beforeSnapshot: { status: existing.status },
      afterSnapshot: { status: updated.status },
      reason: input.reason ?? null,
    });

    return { targetType: "card" as const, id: updated.id, status: updated.status, revision: cardRevision(updated) };
  });
}
