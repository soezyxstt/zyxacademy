import { and, asc, desc, eq, ilike, ne, or } from "drizzle-orm";
import { db as defaultDb } from "@/lib/db";
import { solutionCollections } from "@/db/schema";
import {
  solutionCollectionItemSchema,
  solutionCollectionSchema,
} from "@/lib/materials/solution-collection";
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

type SolutionCollectionContent = import("zod").infer<typeof solutionCollectionSchema>;
type SolutionItem = import("zod").infer<typeof solutionCollectionItemSchema>;

function solutionRevision(row: {
  id: string;
  version: number;
  status: string;
  generationHash: string;
}): string {
  return computeRevisionToken([row.id, row.version, row.status, row.generationHash]);
}

function parseStoredContent(raw: unknown): SolutionCollectionContent {
  const parsed = solutionCollectionSchema.safeParse(raw);
  if (!parsed.success) {
    throw new DirectAuthoringError(
      "SOLUTION_CONTENT_INVALID",
      parsed.error.issues[0]?.message ?? "Stored solution collection content is invalid.",
    );
  }
  return parsed.data;
}

export async function listDirectSolutions(
  db: DirectDb = defaultDb,
  input: {
    courseId: string;
    chapterId?: string;
    status?: "draft" | "published" | "withdrawn";
    query?: string;
    limit?: number;
  },
) {
  const course = await resolveCourse(db, input.courseId);
  const chapter = input.chapterId ? await resolveChapter(db, course.id, input.chapterId) : null;
  const conditions = [eq(solutionCollections.courseId, course.id)];
  if (chapter) conditions.push(eq(solutionCollections.chapterId, chapter.id));
  if (input.status) conditions.push(eq(solutionCollections.status, input.status));
  if (input.query?.trim()) {
    conditions.push(ilike(solutionCollections.title, `%${input.query.trim()}%`));
  }

  const rows = await db
    .select()
    .from(solutionCollections)
    .where(and(...conditions))
    .orderBy(asc(solutionCollections.title), asc(solutionCollections.id))
    .limit(Math.min(Math.max(input.limit ?? 50, 1), 200));

  return {
    courseId: course.id,
    chapterId: chapter?.id ?? null,
    items: rows.map((row) => {
      const itemCount =
        row.content && typeof row.content === "object" && "items" in row.content && Array.isArray((row.content as { items: unknown[] }).items)
          ? (row.content as { items: unknown[] }).items.length
          : 0;
      return {
        id: row.id,
        productId: row.productId,
        chapterId: row.chapterId,
        title: row.title,
        itemCount,
        version: row.version,
        status: row.status,
        isLegacyBundle: Boolean(row.importId),
        revision: solutionRevision(row),
        publishedAt: row.publishedAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
      };
    }),
  };
}

export async function getDirectSolution(
  db: DirectDb = defaultDb,
  input: { id: string; itemId?: string; outlineOnly?: boolean },
) {
  const [row] = await db
    .select()
    .from(solutionCollections)
    .where(or(eq(solutionCollections.id, input.id), eq(solutionCollections.productId, input.id)))
    .orderBy(desc(solutionCollections.version))
    .limit(1);
  if (!row) {
    throw new DirectAuthoringError("SOLUTION_NOT_FOUND", `Solution collection '${input.id}' was not found.`);
  }
  const content = parseStoredContent(row.content);

  if (input.itemId) {
    const item = content.items.find((candidate) => candidate.id === input.itemId);
    if (!item) {
      throw new DirectAuthoringError("SOLUTION_ITEM_NOT_FOUND", `Item '${input.itemId}' was not found in collection '${row.id}'.`);
    }
    return {
      id: row.id,
      productId: row.productId,
      courseId: row.courseId,
      chapterId: row.chapterId,
      title: row.title,
      status: row.status,
      revision: solutionRevision(row),
      item,
    };
  }

  return {
    id: row.id,
    productId: row.productId,
    courseId: row.courseId,
    chapterId: row.chapterId,
    title: row.title,
    translations: row.translations ?? null,
    version: row.version,
    status: row.status,
    isLegacyBundle: Boolean(row.importId),
    revision: solutionRevision(row),
    items: input.outlineOnly
      ? content.items.map((item) => ({
          id: item.id,
          title: item.title,
          questionType: item.questionType,
          discipline: item.discipline,
          template: item.template,
          stepIds: item.steps.map((s) => s.id),
        }))
      : content.items,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function upsertDirectSolution(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish: boolean;
    id?: string;
    expectedRevision?: string;
    courseId?: string;
    chapterId?: string;
    title?: string;
    translations?: import("@/lib/study/presentation").StudyTranslations<"title"> | null;
    items?: SolutionItem[];
    publish?: boolean;
    reason?: string;
  },
) {
  return db.transaction(async (tx) => {
    const now = new Date();
    if (input.id) {
      const [existing] = await tx
        .select()
        .from(solutionCollections)
        .where(or(eq(solutionCollections.id, input.id), eq(solutionCollections.productId, input.id)))
        .orderBy(desc(solutionCollections.version))
        .limit(1);
      if (!existing) {
        throw new DirectAuthoringError("SOLUTION_NOT_FOUND", `Solution collection '${input.id}' was not found.`);
      }
      assertExpectedRevision(solutionRevision(existing), input.expectedRevision);
      const nextStatus = resolvePublishTarget({
        isNew: false,
        currentStatus: existing.status,
        publish: input.publish,
        canPublish: input.canPublish,
      });

      if (nextStatus === "published" && existing.status !== "published") {
        await tx
          .update(solutionCollections)
          .set({ status: "withdrawn", updatedAt: now })
          .where(
            and(
              eq(solutionCollections.productId, existing.productId),
              eq(solutionCollections.status, "published"),
              ne(solutionCollections.id, existing.id),
            ),
          );
      }

      const currentContent = parseStoredContent(existing.content);
      const nextTitle = input.title?.trim() ?? existing.title;
      const nextTranslations = input.translations === undefined ? existing.translations : input.translations;
      const nextContentRaw = {
        ...currentContent,
        title: nextTitle,
        items: input.items ?? currentContent.items,
      };
      const validated = parseStoredContent(nextContentRaw);
      const nextHash = sha256Hex(JSON.stringify({ validated, t: now.getTime() }));

      const [updated] = await tx
        .update(solutionCollections)
        .set({
          title: nextTitle,
          translations: nextTranslations,
          content: validated,
          status: nextStatus,
          generationHash: nextHash,
          publishedAt: nextStatus === "published" ? existing.publishedAt ?? now : existing.publishedAt,
          updatedAt: now,
        })
        .where(eq(solutionCollections.id, existing.id))
        .returning();

      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "solution_collection",
        entityId: updated.id,
        action: nextStatus === "published" ? "direct_update_live" : "direct_update_draft",
        courseId: updated.courseId,
        beforeSnapshot: { title: existing.title, status: existing.status, generationHash: existing.generationHash },
        afterSnapshot: { title: updated.title, status: updated.status, generationHash: updated.generationHash },
        reason: input.reason ?? "Direct solution collection update",
      });

      return {
        id: updated.id,
        productId: updated.productId,
        title: updated.title,
        status: updated.status,
        revision: solutionRevision(updated),
        liveUpdated: updated.status === "published",
      };
    }

    if (!input.courseId || !input.chapterId || !input.title?.trim() || !input.items?.length) {
      throw new DirectAuthoringError(
        "SOLUTION_FIELDS_REQUIRED",
        "courseId, chapterId, title, and at least one item are required when creating a solution collection.",
      );
    }
    const course = await resolveCourse(tx, input.courseId);
    const chapter = await resolveChapter(tx, course.id, input.chapterId);
    const status = resolvePublishTarget({
      isNew: true,
      publish: input.publish,
      canPublish: input.canPublish,
    });

    const productId = generateDirectId("sol");
    const rowId = `${productId}-v1`;
    const title = input.title.trim();
    const contentRaw = {
      schemaVersion: "solution_collection.v1" as const,
      productType: "solution_collection" as const,
      release: "released_learning_content" as const,
      id: productId,
      title,
      course: { id: course.id, title: course.name },
      chapter: { id: chapter.id, title: chapter.title },
      items: input.items,
    };
    const validated = parseStoredContent(contentRaw);
    const generationHash = sha256Hex(JSON.stringify({ rowId, validated }));

    const [created] = await tx
      .insert(solutionCollections)
      .values({
        id: rowId,
        productId,
        version: 1,
        courseId: course.id,
        chapterId: chapter.id,
        importId: null,
        title,
        translations: input.translations ?? null,
        content: validated,
        trace: { mode: "direct", actorId: input.actorId, createdAt: now.toISOString() },
        generationHash,
        status,
        publishedAt: status === "published" ? now : null,
        updatedAt: now,
      })
      .returning();

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "solution_collection",
      entityId: created.id,
      action: status === "published" ? "direct_create_live" : "direct_create_draft",
      courseId: course.id,
      beforeSnapshot: null,
      afterSnapshot: { title: created.title, status: created.status, itemCount: validated.items.length },
      reason: input.reason ?? "Direct solution collection creation",
    });

    return {
      id: created.id,
      productId: created.productId,
      title: created.title,
      status: created.status,
      revision: solutionRevision(created),
      liveUpdated: created.status === "published",
    };
  });
}

export async function patchDirectSolutionItem(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish: boolean;
    id: string;
    expectedRevision?: string;
    op?: "upsert" | "delete";
    itemId: string;
    item?: SolutionItem;
    stepId?: string;
    replaceText?: TextReplaceSpec;
    title?: string;
    hintMarkdown?: string;
    publish?: boolean;
    reason?: string;
  },
) {
  const current = await getDirectSolution(db, { id: input.id });
  assertExpectedRevision(current.revision, input.expectedRevision);
  const items = [...(current.items as SolutionItem[])];
  const idx = items.findIndex((candidate) => candidate.id === input.itemId);

  if (input.op === "delete") {
    if (idx === -1) {
      throw new DirectAuthoringError("SOLUTION_ITEM_NOT_FOUND", `Item '${input.itemId}' was not found.`);
    }
    if (items.length <= 1) {
      throw new DirectAuthoringError("SOLUTION_MIN_ITEMS", "A solution collection must contain at least one item.");
    }
    items.splice(idx, 1);
  } else if (input.item) {
    const parsedItem = solutionCollectionItemSchema.safeParse(input.item);
    if (!parsedItem.success) {
      throw new DirectAuthoringError("SOLUTION_ITEM_INVALID", parsedItem.error.issues[0]?.message ?? "Invalid solution item.");
    }
    if (parsedItem.data.id !== input.itemId) {
      throw new DirectAuthoringError("SOLUTION_ITEM_ID_MISMATCH", `item.id ('${parsedItem.data.id}') must match itemId ('${input.itemId}').`);
    }
    if (idx >= 0) {
      items[idx] = parsedItem.data;
    } else {
      items.push(parsedItem.data);
    }
  } else {
    if (idx === -1) {
      throw new DirectAuthoringError("SOLUTION_ITEM_NOT_FOUND", `Item '${input.itemId}' was not found.`);
    }
    const target = structuredClone(items[idx]);
    if (input.title !== undefined) target.title = input.title.trim();
    if (input.hintMarkdown !== undefined) target.hintMarkdown = input.hintMarkdown.trim();
    if (input.stepId && input.replaceText) {
      const step = target.steps.find((s) => s.id === input.stepId);
      if (!step) {
        throw new DirectAuthoringError("SOLUTION_STEP_NOT_FOUND", `Step '${input.stepId}' was not found in item '${input.itemId}'.`);
      }
      const stepHits: Array<"operationMarkdown" | "reasonMarkdown" | "conditionsMarkdown"> = [];
      if (step.operationMarkdown.includes(input.replaceText.find)) stepHits.push("operationMarkdown");
      if (step.reasonMarkdown.includes(input.replaceText.find)) stepHits.push("reasonMarkdown");
      if (step.conditionsMarkdown?.includes(input.replaceText.find)) stepHits.push("conditionsMarkdown");
      if (stepHits.length === 0) {
        throw new DirectAuthoringError("TEXT_TARGET_NOT_FOUND", `Target text was not found in step '${input.stepId}'.`);
      }
      if (stepHits.length > 1 && !input.replaceText.replaceAll) {
        throw new DirectAuthoringError("TEXT_TARGET_AMBIGUOUS", `Target text matched multiple fields in step '${input.stepId}'.`);
      }
      for (const hit of stepHits) {
        if (hit === "conditionsMarkdown" && step.conditionsMarkdown !== undefined) {
          step.conditionsMarkdown = applyTextReplace(step.conditionsMarkdown, input.replaceText);
        } else if (hit === "operationMarkdown") {
          step.operationMarkdown = applyTextReplace(step.operationMarkdown, input.replaceText);
        } else if (hit === "reasonMarkdown") {
          step.reasonMarkdown = applyTextReplace(step.reasonMarkdown, input.replaceText);
        }
      }
    } else if (input.replaceText) {
      const find = input.replaceText.find;
      const matches: Array<() => void> = [];
      if (target.title.includes(find)) {
        matches.push(() => { target.title = applyTextReplace(target.title, input.replaceText!); });
      }
      if (target.hintMarkdown?.includes(find)) {
        matches.push(() => { target.hintMarkdown = applyTextReplace(target.hintMarkdown!, input.replaceText!); });
      }
      for (const step of target.steps) {
        if (step.operationMarkdown.includes(find)) {
          matches.push(() => { step.operationMarkdown = applyTextReplace(step.operationMarkdown, input.replaceText!); });
        }
        if (step.reasonMarkdown.includes(find)) {
          matches.push(() => { step.reasonMarkdown = applyTextReplace(step.reasonMarkdown, input.replaceText!); });
        }
        if (step.conditionsMarkdown?.includes(find)) {
          matches.push(() => { step.conditionsMarkdown = applyTextReplace(step.conditionsMarkdown!, input.replaceText!); });
        }
      }
      if (matches.length === 0) {
        throw new DirectAuthoringError(
          "TEXT_TARGET_NOT_FOUND",
          "Target text was not found in item title, hint, or steps. Pass full item to edit nested parts.",
        );
      }
      if (matches.length > 1 && !input.replaceText.replaceAll) {
        throw new DirectAuthoringError(
          "TEXT_TARGET_AMBIGUOUS",
          `Target text matched ${matches.length} fields across item '${input.itemId}'. Specify stepId or provide more context.`,
        );
      }
      for (const apply of matches) apply();
    }
    items[idx] = target;
  }

  return upsertDirectSolution(db, {
    actorId: input.actorId,
    canPublish: input.canPublish,
    id: current.id,
    expectedRevision: current.revision,
    items,
    publish: input.publish,
    reason: input.reason ?? `Direct solution item patch (${input.itemId})`,
  });
}

export async function setDirectSolutionStatus(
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
    const [existing] = await tx
      .select()
      .from(solutionCollections)
      .where(or(eq(solutionCollections.id, input.id), eq(solutionCollections.productId, input.id)))
      .orderBy(desc(solutionCollections.version))
      .limit(1);
    if (!existing) {
      throw new DirectAuthoringError("SOLUTION_NOT_FOUND", `Solution collection '${input.id}' was not found.`);
    }
    assertExpectedRevision(solutionRevision(existing), input.expectedRevision);
    assertStatusTransitionScope({
      currentStatus: existing.status,
      targetStatus: input.status,
      canPublish: input.canPublish ?? true,
      canWithdraw: input.canWithdraw ?? true,
    });
    const now = new Date();
    if (input.status === "published" && existing.status !== "published") {
      await tx
        .update(solutionCollections)
        .set({ status: "withdrawn", updatedAt: now })
        .where(
          and(
            eq(solutionCollections.productId, existing.productId),
            eq(solutionCollections.status, "published"),
            ne(solutionCollections.id, existing.id),
          ),
        );
    }
    const [updated] = await tx
      .update(solutionCollections)
      .set({
        status: input.status,
        publishedAt: input.status === "published" ? existing.publishedAt ?? now : existing.publishedAt,
        updatedAt: now,
      })
      .where(eq(solutionCollections.id, existing.id))
      .returning();

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "solution_collection",
      entityId: updated.id,
      action: `direct_status_${input.status}`,
      courseId: updated.courseId,
      beforeSnapshot: { status: existing.status },
      afterSnapshot: { status: updated.status },
      reason: input.reason ?? null,
    });

    return {
      id: updated.id,
      productId: updated.productId,
      status: updated.status,
      revision: solutionRevision(updated),
    };
  });
}
