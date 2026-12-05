import { and, asc, eq, ilike, inArray, or } from "drizzle-orm";
import { db as defaultDb } from "@/lib/db";
import {
  asalIde,
  bagianPembelajaran,
  bagianPembelajaranIde,
  ide,
  relasiIde,
} from "@/db/schema";
import {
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
  slugifyText,
  type DirectDb,
} from "./shared";

export type IdeaKnowledgeKind =
  | "definition"
  | "principle"
  | "formula"
  | "procedure"
  | "example"
  | "constraint"
  | "misconception"
  | "other";

export type IdeaInstructionalRole =
  | "core"
  | "prerequisite"
  | "enrichment"
  | "assessment_support"
  | "reference";

export type IdeaRelationType =
  | "prerequisite"
  | "related"
  | "extends"
  | "example_of"
  | "misconception_of";

function ideaRevision(row: {
  id: string;
  version: number;
  status: string;
  semanticHash: string;
  generationHash: string;
}): string {
  return computeRevisionToken([row.id, row.version, row.status, row.semanticHash, row.generationHash]);
}

export async function listDirectIdeas(
  db: DirectDb = defaultDb,
  input: {
    courseId: string;
    chapterId?: string;
    status?: "draft" | "published" | "needs_review" | "withdrawn" | "superseded";
    query?: string;
    limit?: number;
  },
) {
  const course = await resolveCourse(db, input.courseId);
  const chapter = input.chapterId ? await resolveChapter(db, course.id, input.chapterId) : null;
  const conditions = [eq(ide.mataKuliahId, course.id)];
  if (chapter) conditions.push(eq(ide.babId, chapter.id));
  if (input.status) conditions.push(eq(ide.status, input.status));
  if (input.query?.trim()) {
    const pattern = `%${input.query.trim()}%`;
    conditions.push(
      or(
        ilike(ide.code, pattern),
        ilike(ide.canonicalStatement, pattern),
        ilike(ide.conciseExplanation, pattern),
      )!,
    );
  }

  const rows = await db
    .select({
      id: ide.id,
      mataKuliahId: ide.mataKuliahId,
      babId: ide.babId,
      stableKey: ide.stableKey,
      code: ide.code,
      canonicalStatement: ide.canonicalStatement,
      conciseExplanation: ide.conciseExplanation,
      knowledgeKind: ide.knowledgeKind,
      instructionalRole: ide.instructionalRole,
      version: ide.version,
      status: ide.status,
      semanticHash: ide.semanticHash,
      generationHash: ide.generationHash,
      updatedAt: ide.updatedAt,
    })
    .from(ide)
    .where(and(...conditions))
    .orderBy(asc(ide.code), asc(ide.id))
    .limit(Math.min(Math.max(input.limit ?? 50, 1), 200));

  return {
    courseId: course.id,
    chapterId: chapter?.id ?? null,
    items: rows.map((row) => ({
      id: row.id,
      chapterId: row.babId,
      stableKey: row.stableKey,
      code: row.code,
      canonicalStatement: row.canonicalStatement,
      conciseExplanation: row.conciseExplanation,
      knowledgeKind: row.knowledgeKind,
      instructionalRole: row.instructionalRole,
      version: row.version,
      status: row.status,
      revision: ideaRevision(row),
      updatedAt: row.updatedAt.toISOString(),
    })),
  };
}

export async function getDirectIdea(db: DirectDb = defaultDb, ideaId: string) {
  const [row] = await db.select().from(ide).where(eq(ide.id, ideaId)).limit(1);
  if (!row) {
    throw new DirectAuthoringError("IDEA_NOT_FOUND", `Idea '${ideaId}' was not found.`);
  }
  const [relations, provenance, sections] = await Promise.all([
    db
      .select()
      .from(relasiIde)
      .where(or(eq(relasiIde.sourceIdeaId, row.id), eq(relasiIde.targetIdeaId, row.id))),
    db.select().from(asalIde).where(eq(asalIde.ideId, row.id)),
    db
      .select({
        sectionId: bagianPembelajaran.id,
        title: bagianPembelajaran.title,
        role: bagianPembelajaranIde.role,
      })
      .from(bagianPembelajaranIde)
      .innerJoin(bagianPembelajaran, eq(bagianPembelajaran.id, bagianPembelajaranIde.bagianPembelajaranId))
      .where(eq(bagianPembelajaranIde.ideId, row.id)),
  ]);

  return {
    id: row.id,
    courseId: row.mataKuliahId,
    chapterId: row.babId,
    stableKey: row.stableKey,
    code: row.code,
    canonicalStatement: row.canonicalStatement,
    conciseExplanation: row.conciseExplanation,
    translations: row.translations ?? null,
    latex: row.latex ?? null,
    knowledgeKind: row.knowledgeKind,
    instructionalRole: row.instructionalRole,
    difficultyMetadata: row.difficultyMetadata,
    sourcePolicy: row.sourcePolicy,
    version: row.version,
    status: row.status,
    revision: ideaRevision(row),
    relations: relations.map((rel) => ({
      id: rel.id,
      sourceIdeaId: rel.sourceIdeaId,
      targetIdeaId: rel.targetIdeaId,
      relationType: rel.relationType,
      explanation: rel.explanation,
      status: rel.status,
    })),
    provenanceCount: provenance.length,
    learningSections: sections,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function upsertDirectIdea(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    canPublish: boolean;
    id?: string;
    expectedRevision?: string;
    courseId?: string;
    chapterId?: string;
    code?: string;
    stableKey?: string;
    canonicalStatement?: string;
    conciseExplanation?: string;
    translations?: import("@/lib/ide/contracts").Idea["translations"] | null;
    latex?: string | null;
    knowledgeKind?: IdeaKnowledgeKind;
    instructionalRole?: IdeaInstructionalRole;
    difficultyMetadata?: Record<string, unknown>;
    sourcePolicy?: "source_grounded" | "tutor_authored";
    publish?: boolean;
    reason?: string;
  },
) {
  return db.transaction(async (tx) => {
    if (input.id) {
      const [existing] = await tx.select().from(ide).where(eq(ide.id, input.id)).limit(1);
      if (!existing) {
        throw new DirectAuthoringError("IDEA_NOT_FOUND", `Idea '${input.id}' was not found.`);
      }
      const currentRev = ideaRevision(existing);
      assertExpectedRevision(currentRev, input.expectedRevision);

      const nextStatus = resolvePublishTarget({
        isNew: false,
        currentStatus: existing.status,
        publish: input.publish,
        canPublish: input.canPublish,
      });

      const nextStatement = input.canonicalStatement?.trim() ?? existing.canonicalStatement;
      const nextExplanation = input.conciseExplanation?.trim() ?? existing.conciseExplanation;
      const nextCode = input.code?.trim() ?? existing.code;
      const nextLatex = input.latex === undefined ? existing.latex : input.latex;
      const nextTranslations = input.translations === undefined ? existing.translations : input.translations;
      const nextKind = input.knowledgeKind ?? existing.knowledgeKind;
      const nextRole = input.instructionalRole ?? existing.instructionalRole;
      const nextDifficulty = input.difficultyMetadata ?? existing.difficultyMetadata;

      const semanticHash = sha256Hex(
        JSON.stringify({
          code: nextCode,
          canonicalStatement: nextStatement,
          conciseExplanation: nextExplanation,
          latex: nextLatex,
          knowledgeKind: nextKind,
          instructionalRole: nextRole,
          translations: nextTranslations ?? null,
        }),
      );
      const generationHash = sha256Hex(`${semanticHash}:${Date.now()}`);

      const [updated] = await tx
        .update(ide)
        .set({
          code: nextCode,
          canonicalStatement: nextStatement,
          conciseExplanation: nextExplanation,
          latex: nextLatex,
          translations: nextTranslations,
          knowledgeKind: nextKind,
          instructionalRole: nextRole,
          difficultyMetadata: nextDifficulty,
          status: nextStatus,
          semanticHash,
          generationHash,
          curatorId: input.actorId,
        })
        .where(eq(ide.id, existing.id))
        .returning();

      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "idea",
        entityId: updated.id,
        action: nextStatus === "published" ? "direct_update_live" : "direct_update_draft",
        courseId: updated.mataKuliahId,
        beforeSnapshot: {
          code: existing.code,
          canonicalStatement: existing.canonicalStatement,
          conciseExplanation: existing.conciseExplanation,
          status: existing.status,
          semanticHash: existing.semanticHash,
        },
        afterSnapshot: {
          code: updated.code,
          canonicalStatement: updated.canonicalStatement,
          conciseExplanation: updated.conciseExplanation,
          status: updated.status,
          semanticHash: updated.semanticHash,
        },
        reason: input.reason ?? "Direct idea edit",
      });

      return {
        id: updated.id,
        code: updated.code,
        status: updated.status,
        version: updated.version,
        revision: ideaRevision(updated),
        liveUpdated: updated.status === "published",
      };
    }

    // Create new Idea
    if (!input.courseId || !input.chapterId) {
      throw new DirectAuthoringError("IDEA_SCOPE_REQUIRED", "courseId and chapterId are required when creating an Idea.");
    }
    if (!input.code?.trim() || !input.canonicalStatement?.trim() || !input.conciseExplanation?.trim()) {
      throw new DirectAuthoringError(
        "IDEA_FIELDS_REQUIRED",
        "code, canonicalStatement, and conciseExplanation are required when creating an Idea.",
      );
    }

    const course = await resolveCourse(tx, input.courseId);
    const chapter = await resolveChapter(tx, course.id, input.chapterId);
    const status = resolvePublishTarget({
      isNew: true,
      publish: input.publish,
      canPublish: input.canPublish,
    });

    const newId = generateDirectId("ide");
    const code = input.code.trim();
    const stableKey = input.stableKey?.trim() || `${slugifyText(course.id)}:${slugifyText(code)}:${newId.slice(-6)}`;
    const canonicalStatement = input.canonicalStatement.trim();
    const conciseExplanation = input.conciseExplanation.trim();
    const knowledgeKind = input.knowledgeKind ?? "other";
    const instructionalRole = input.instructionalRole ?? "core";

    const semanticHash = sha256Hex(
      JSON.stringify({
        code,
        canonicalStatement,
        conciseExplanation,
        latex: input.latex ?? null,
        knowledgeKind,
        instructionalRole,
        translations: input.translations ?? null,
      }),
    );
    const generationHash = sha256Hex(`${semanticHash}:${newId}`);

    const [created] = await tx
      .insert(ide)
      .values({
        id: newId,
        mataKuliahId: course.id,
        babId: chapter.id,
        stableKey,
        code,
        canonicalStatement,
        conciseExplanation,
        translations: input.translations ?? null,
        latex: input.latex ?? null,
        knowledgeKind,
        instructionalRole,
        difficultyMetadata: input.difficultyMetadata ?? {},
        version: 1,
        status,
        sourcePolicy: input.sourcePolicy ?? "tutor_authored",
        schemaVersion: "direct-1.0",
        semanticHash,
        generationHash,
        creatorId: input.actorId,
        curatorId: input.actorId,
      })
      .returning();

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "idea",
      entityId: created.id,
      action: status === "published" ? "direct_create_live" : "direct_create_draft",
      courseId: course.id,
      beforeSnapshot: null,
      afterSnapshot: { code: created.code, status: created.status, semanticHash: created.semanticHash },
      reason: input.reason ?? "Direct idea creation",
    });

    return {
      id: created.id,
      code: created.code,
      status: created.status,
      version: created.version,
      revision: ideaRevision(created),
      liveUpdated: created.status === "published",
    };
  });
}

export async function upsertDirectIdeaRelation(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    sourceIdeaId: string;
    targetIdeaId: string;
    relationType: IdeaRelationType;
    explanation?: string | null;
    remove?: boolean;
  },
) {
  if (input.sourceIdeaId === input.targetIdeaId) {
    throw new DirectAuthoringError("IDEA_RELATION_SELF", "sourceIdeaId and targetIdeaId must be different.");
  }
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(relasiIde)
      .where(
        and(
          eq(relasiIde.sourceIdeaId, input.sourceIdeaId),
          eq(relasiIde.targetIdeaId, input.targetIdeaId),
          eq(relasiIde.relationType, input.relationType),
        ),
      )
      .limit(1);

    if (input.remove) {
      if (!existing) {
        return { removed: false, id: null };
      }
      await tx.delete(relasiIde).where(eq(relasiIde.id, existing.id));
      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "idea_relation",
        entityId: existing.id,
        action: "direct_delete",
        beforeSnapshot: { sourceIdeaId: existing.sourceIdeaId, targetIdeaId: existing.targetIdeaId, relationType: existing.relationType },
        afterSnapshot: null,
      });
      return { removed: true, id: existing.id };
    }

    const foundIdeas = await tx
      .select({ id: ide.id, mataKuliahId: ide.mataKuliahId })
      .from(ide)
      .where(inArray(ide.id, [input.sourceIdeaId, input.targetIdeaId]));
    if (foundIdeas.length !== 2) {
      throw new DirectAuthoringError("IDEA_NOT_FOUND", "Both sourceIdeaId and targetIdeaId must exist.");
    }

    if (existing) {
      const [updated] = await tx
        .update(relasiIde)
        .set({ explanation: input.explanation ?? existing.explanation, status: "active" })
        .where(eq(relasiIde.id, existing.id))
        .returning();
      await recordDirectAudit(tx, {
        actorId: input.actorId,
        entityType: "idea_relation",
        entityId: updated.id,
        action: "direct_update",
        beforeSnapshot: { explanation: existing.explanation, status: existing.status },
        afterSnapshot: { explanation: updated.explanation, status: updated.status },
      });
      return { id: updated.id, status: updated.status, created: false };
    }

    const [created] = await tx
      .insert(relasiIde)
      .values({
        id: generateDirectId("relide"),
        sourceIdeaId: input.sourceIdeaId,
        targetIdeaId: input.targetIdeaId,
        relationType: input.relationType,
        explanation: input.explanation ?? null,
        version: 1,
        status: "active",
      })
      .returning();

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "idea_relation",
      entityId: created.id,
      action: "direct_create",
      beforeSnapshot: null,
      afterSnapshot: { sourceIdeaId: created.sourceIdeaId, targetIdeaId: created.targetIdeaId, relationType: created.relationType },
    });

    return { id: created.id, status: created.status, created: true };
  });
}

export async function upsertDirectLearningSection(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    id?: string;
    courseId: string;
    chapterId: string;
    title: string;
    learningObjective: string;
    orderIndex: number;
    slug?: string;
    ideaLinks?: Array<{ ideaId: string; role: "primary" | "supporting" }>;
  },
) {
  return db.transaction(async (tx) => {
    const course = await resolveCourse(tx, input.courseId);
    const chapter = await resolveChapter(tx, course.id, input.chapterId);
    const slug = input.slug?.trim() || slugifyText(input.title, "section");

    let sectionId = input.id;
    if (sectionId) {
      const [existing] = await tx
        .select()
        .from(bagianPembelajaran)
        .where(eq(bagianPembelajaran.id, sectionId))
        .limit(1);
      if (!existing) {
        throw new DirectAuthoringError("LEARNING_SECTION_NOT_FOUND", `Learning section '${sectionId}' was not found.`);
      }
      await tx
        .update(bagianPembelajaran)
        .set({
          title: input.title.trim(),
          learningObjective: input.learningObjective.trim(),
          orderIndex: input.orderIndex,
          slug,
        })
        .where(eq(bagianPembelajaran.id, sectionId));
    } else {
      sectionId = generateDirectId("bagpemb");
      await tx.insert(bagianPembelajaran).values({
        id: sectionId,
        mataKuliahId: course.id,
        babId: chapter.id,
        stableKey: `${slugifyText(chapter.id)}:${slug}:${sectionId.slice(-6)}`,
        title: input.title.trim(),
        slug,
        orderIndex: input.orderIndex,
        learningObjective: input.learningObjective.trim(),
        sourceChunkIds: [],
        version: 1,
        status: "published",
      });
    }

    if (input.ideaLinks) {
      await tx.delete(bagianPembelajaranIde).where(eq(bagianPembelajaranIde.bagianPembelajaranId, sectionId));
      if (input.ideaLinks.length > 0) {
        await tx.insert(bagianPembelajaranIde).values(
          input.ideaLinks.map((link) => ({
            id: generateDirectId("bagpemb-ide"),
            bagianPembelajaranId: sectionId!,
            ideId: link.ideaId,
            role: link.role,
          })),
        );
      }
    }

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "learning_section",
      entityId: sectionId,
      action: input.id ? "direct_update" : "direct_create",
      courseId: course.id,
      afterSnapshot: { title: input.title.trim(), slug, orderIndex: input.orderIndex },
    });

    return { id: sectionId, courseId: course.id, chapterId: chapter.id, slug };
  });
}

export async function setDirectIdeaStatus(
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
    const [existing] = await tx.select().from(ide).where(eq(ide.id, input.id)).limit(1);
    if (!existing) {
      throw new DirectAuthoringError("IDEA_NOT_FOUND", `Idea '${input.id}' was not found.`);
    }
    assertExpectedRevision(ideaRevision(existing), input.expectedRevision);
    assertStatusTransitionScope({
      currentStatus: existing.status,
      targetStatus: input.status,
      canPublish: input.canPublish ?? true,
      canWithdraw: input.canWithdraw ?? true,
    });

    const [updated] = await tx
      .update(ide)
      .set({ status: input.status, curatorId: input.actorId })
      .where(eq(ide.id, existing.id))
      .returning();

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "idea",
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
      revision: ideaRevision(updated),
    };
  });
}
