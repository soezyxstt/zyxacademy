import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db as defaultDb } from "@/lib/db";
import { storage as defaultStorage, type StorageProvider } from "@/lib/storage";
import {
  artikel,
  diktatMateri,
  ide,
  imporBundle,
  setFlashcard,
  solutionCollections,
} from "@/db/schema";
import { validateIdeaBundleZip } from "@/lib/bundle/idea-bundle-v2";
import { validateProductBundle } from "@/lib/bundle/product-validator";
import {
  DirectAuthoringError,
  recordDirectAudit,
  resolveCourse,
  type DirectDb,
} from "./shared";
import { upsertDirectIdea, upsertDirectLearningSection } from "./idea-service";
import { patchDirectArticleBlock, upsertDirectArticle, upsertDirectArticleSection } from "./article-service";
import { upsertDirectDiktat } from "./diktat-service";
import { upsertDirectFlashcard, upsertDirectFlashcardSet } from "./flashcard-service";
import { upsertDirectSolution } from "./solution-service";

const PENDING_BUNDLE_STATUSES = ["received", "validated", "approved", "draft"] as const;

async function assertBundleCourseMatches(
  dbArg: DirectDb,
  manifestCourseId: string,
  bundleCourseId: string | null | undefined,
): Promise<void> {
  const manifestCourse = await resolveCourse(dbArg, manifestCourseId);
  const matches =
    Boolean(bundleCourseId) &&
    (bundleCourseId === manifestCourse.id ||
      (manifestCourse.legacyCourseId !== null && bundleCourseId === manifestCourse.legacyCourseId));
  if (!matches) {
    throw new DirectAuthoringError(
      "BUNDLE_COURSE_MISMATCH",
      `Bundle manifest course '${manifestCourseId}' does not match bundle course '${bundleCourseId}'.`,
    );
  }
}

export async function getDirectMigrationStatus(
  db: DirectDb = defaultDb,
  input: { courseId?: string } = {},
) {
  const course = input.courseId ? await resolveCourse(db, input.courseId) : null;
  const courseIds = course
    ? [course.id, ...(course.legacyCourseId ? [course.legacyCourseId] : [])]
    : null;

  const [
    ideaCountRows,
    articleCountRows,
    diktatCountRows,
    flashcardSetCountRows,
    solutionCountRows,
    legacySolutionCountRows,
    pendingBundleRows,
  ] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(ide)
      .where(course ? eq(ide.mataKuliahId, course.id) : undefined),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(artikel)
      .where(course ? eq(artikel.mataKuliahId, course.id) : undefined),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(diktatMateri)
      .where(course ? eq(diktatMateri.mataKuliahId, course.id) : undefined),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(setFlashcard)
      .where(course ? eq(setFlashcard.mataKuliahId, course.id) : undefined),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(solutionCollections)
      .where(course ? eq(solutionCollections.courseId, course.id) : undefined),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(solutionCollections)
      .where(
        course
          ? and(eq(solutionCollections.courseId, course.id), isNotNull(solutionCollections.importId))
          : isNotNull(solutionCollections.importId),
      ),
    db
      .select({
        id: imporBundle.id,
        bundleId: imporBundle.bundleId,
        bundleType: imporBundle.bundleType,
        courseId: imporBundle.courseId,
        status: imporBundle.status,
        version: imporBundle.version,
        updatedAt: imporBundle.updatedAt,
      })
      .from(imporBundle)
      .where(
        and(
          inArray(imporBundle.bundleType, ["idea", "product"]),
          inArray(imporBundle.status, [...PENDING_BUNDLE_STATUSES]),
          courseIds ? inArray(imporBundle.courseId, courseIds) : undefined,
        ),
      )
      .orderBy(desc(imporBundle.updatedAt))
      .limit(100),
  ]);

  return {
    courseId: course?.id ?? null,
    directReadyCounts: {
      ideas: ideaCountRows[0]?.count ?? 0,
      articles: articleCountRows[0]?.count ?? 0,
      diktats: diktatCountRows[0]?.count ?? 0,
      flashcardSets: flashcardSetCountRows[0]?.count ?? 0,
      solutionCollections: solutionCountRows[0]?.count ?? 0,
    },
    legacySolutionCollectionsWithImportId: legacySolutionCountRows[0]?.count ?? 0,
    note: "All existing published Ideas, Articles, Diktats, Flashcards, and Solution Collections in the database are immediately editable with direct tools (idea.*, article.*, diktat.*, flashcard.*, solution.*). Pending unpublished bundle drafts below can be migrated with content.migrate_bundle_draft.",
    pendingBundleDrafts: pendingBundleRows.map((row) => ({
      importId: row.id,
      bundleId: row.bundleId,
      bundleType: row.bundleType,
      courseId: row.courseId,
      status: row.status,
      version: row.version,
      updatedAt: row.updatedAt.toISOString(),
    })),
  };
}

export async function migrateBundleDraftToDirect(
  db: DirectDb = defaultDb,
  input: {
    actorId: string;
    importId: string;
    storageProvider?: Pick<StorageProvider, "download">;
  },
) {
  const [bundleRow] = await db.select().from(imporBundle).where(eq(imporBundle.id, input.importId)).limit(1);
  if (!bundleRow) {
    throw new DirectAuthoringError("BUNDLE_IMPORT_NOT_FOUND", `Bundle import '${input.importId}' was not found.`);
  }
  if (bundleRow.bundleType !== "idea" && bundleRow.bundleType !== "product") {
    throw new DirectAuthoringError(
      "BUNDLE_TYPE_UNSUPPORTED",
      `Bundle import '${bundleRow.id}' has type '${bundleRow.bundleType}'. Only 'idea' and 'product' drafts can be migrated.`,
    );
  }
  if (bundleRow.status === "published") {
    return {
      importId: bundleRow.id,
      alreadyPublished: true,
      message: "This bundle is already published. Its entities are already in relational tables and can be edited directly via idea.*, article.*, diktat.*, flashcard.*, or solution.* tools.",
      migratedEntities: [],
    };
  }
  if (!(PENDING_BUNDLE_STATUSES as readonly string[]).includes(bundleRow.status)) {
    throw new DirectAuthoringError(
      "BUNDLE_STATUS_NOT_MIGRATABLE",
      `Bundle import '${bundleRow.id}' has status '${bundleRow.status}' and cannot be migrated.`,
    );
  }

  const provider = input.storageProvider ?? defaultStorage;
  if (!provider.download) {
    throw new DirectAuthoringError("STORAGE_UNAVAILABLE", "Storage download is unavailable to read legacy bundle archive.");
  }

  const bytes = await provider.download(bundleRow.sourceUriOrKey);
  const migratedEntities: Array<{ entityType: string; id: string; titleOrCode: string }> = [];

  await db.transaction(async (tx) => {
    const txDb = tx as unknown as DirectDb;

    const [locked] = await tx
      .select({
        id: imporBundle.id,
        status: imporBundle.status,
        bundleType: imporBundle.bundleType,
        courseId: imporBundle.courseId,
        sourceUriOrKey: imporBundle.sourceUriOrKey,
      })
      .from(imporBundle)
      .where(eq(imporBundle.id, bundleRow.id))
      .limit(1)
      .for("update");
    if (!locked) {
      throw new DirectAuthoringError("BUNDLE_IMPORT_NOT_FOUND", `Bundle import '${input.importId}' was not found.`);
    }
    if (!(PENDING_BUNDLE_STATUSES as readonly string[]).includes(locked.status)) {
      throw new DirectAuthoringError(
        "BUNDLE_STATUS_NOT_MIGRATABLE",
        `Bundle import '${bundleRow.id}' has status '${locked.status}' and cannot be migrated.`,
      );
    }
    if (
      locked.bundleType !== bundleRow.bundleType ||
      locked.courseId !== bundleRow.courseId ||
      locked.sourceUriOrKey !== bundleRow.sourceUriOrKey
    ) {
      throw new DirectAuthoringError(
        "BUNDLE_CHANGED_DURING_MIGRATION",
        `Bundle import '${bundleRow.id}' changed while its archive was being read. Retry the migration.`,
      );
    }

    if (bundleRow.bundleType === "idea") {
      const validation = validateIdeaBundleZip(bytes);
      if (!validation.success) {
        throw new DirectAuthoringError(
          "LEGACY_IDEA_BUNDLE_INVALID",
          validation.issues[0]?.message ?? "Legacy idea bundle failed validation.",
        );
      }
      const validated = validation.data;
      await assertBundleCourseMatches(txDb, validated.manifest.courseId, bundleRow.courseId);
      const courseId = validated.manifest.courseId;

      for (const ideaItem of validated.entities.ideas) {
        const created = await upsertDirectIdea(txDb, {
          actorId: input.actorId,
          canPublish: false,
          courseId,
          chapterId: ideaItem.chapterId,
          code: ideaItem.code,
          stableKey: `${ideaItem.stableKey}-migrated`,
          canonicalStatement: ideaItem.canonicalStatement,
          conciseExplanation: ideaItem.conciseExplanation,
          translations: ideaItem.translations ?? null,
          latex: ideaItem.latex ?? null,
          knowledgeKind: ideaItem.knowledgeKind,
          instructionalRole: ideaItem.instructionalRole,
          difficultyMetadata: ideaItem.difficultyMetadata ?? {},
          sourcePolicy: ideaItem.sourcePolicy,
          publish: false,
          reason: `Migrated from idea bundle draft ${bundleRow.id}`,
        });
        migratedEntities.push({ entityType: "idea", id: created.id, titleOrCode: created.code });
      }

      for (const section of validated.entities.learningSections ?? []) {
        const createdSec = await upsertDirectLearningSection(txDb, {
          actorId: input.actorId,
          courseId,
          chapterId: section.chapterId,
          title: section.title,
          learningObjective: section.learningObjective,
          orderIndex: section.orderIndex,
          slug: `${section.slug}-migrated`,
        });
        migratedEntities.push({ entityType: "learning_section", id: createdSec.id, titleOrCode: section.title });
      }
    } else {
      const validation = validateProductBundle(bytes);
      if (!validation.success) {
        throw new DirectAuthoringError(
          "LEGACY_PRODUCT_BUNDLE_INVALID",
          validation.issues[0]?.message ?? "Legacy product bundle failed validation.",
        );
      }
      const validated = validation.data;
      await assertBundleCourseMatches(txDb, validated.manifest.courseId, bundleRow.courseId);
      const courseId = validated.manifest.courseId;
      const flashcardSetIdMap = new Map<string, string>();

      for (const product of validated.products) {
        if (product.productType === "article") {
          const createdArt = await upsertDirectArticle(txDb, {
            actorId: input.actorId,
            canPublish: false,
            courseId,
            chapterId: product.chapterId ?? null,
            title: product.title,
            contentMarkdown: "contentMarkdown" in product && typeof product.contentMarkdown === "string"
              ? product.contentMarkdown
              : `# ${product.title}`,
            translations: product.translations ?? null,
            visuals: "visuals" in product && Array.isArray(product.visuals) ? product.visuals : [],
            publish: false,
            reason: `Migrated from product bundle draft ${bundleRow.id}`,
          });

          for (const sec of product.sections ?? []) {
            const createdSec = await upsertDirectArticleSection(txDb, {
              actorId: input.actorId,
              canPublish: false,
              articleId: createdArt.id,
              sectionKey: sec.id,
              sectionKind: sec.kind,
              title: sec.title,
              learningObjective: sec.learningObjective,
              orderIndex: sec.orderIndex,
              estimatedReadingMinutes: "estimatedMinutes" in sec && typeof sec.estimatedMinutes === "number" ? sec.estimatedMinutes : 3,
              slug: sec.slug,
            });
            for (const blk of sec.blocks ?? []) {
              await patchDirectArticleBlock(txDb, {
                actorId: input.actorId,
                canPublish: false,
                articleId: createdArt.id,
                sectionId: createdSec.sectionId,
                blockKey: blk.id,
                blockType: blk.blockType,
                title: blk.title ?? null,
                orderIndex: blk.orderIndex,
                content: blk.contentMarkdown,
                parts: "parts" in blk && Array.isArray(blk.parts) ? blk.parts : undefined,
                visualIds: "visualIds" in blk && Array.isArray(blk.visualIds) ? blk.visualIds : undefined,
                reason: `Migrated block from bundle draft ${bundleRow.id}`,
              });
            }
          }
          migratedEntities.push({ entityType: "article", id: createdArt.id, titleOrCode: createdArt.title });
        } else if (product.productType === "diktat") {
          const createdDik = await upsertDirectDiktat(txDb, {
            actorId: input.actorId,
            canPublish: false,
            courseId,
            chapterId: product.chapterId ?? null,
            title: product.title,
            contentMarkdown: product.contentMarkdown,
            translations: product.translations ?? null,
            publish: false,
            reason: `Migrated from product bundle draft ${bundleRow.id}`,
          });
          migratedEntities.push({ entityType: "diktat", id: createdDik.id, titleOrCode: createdDik.title });
        } else if (product.productType === "flashcard_set") {
          const createdSet = await upsertDirectFlashcardSet(txDb, {
            actorId: input.actorId,
            canPublish: false,
            courseId,
            chapterId: product.chapterId ?? null,
            title: product.title,
            translations: product.translations ?? null,
            publish: false,
            reason: `Migrated from product bundle draft ${bundleRow.id}`,
          });
          flashcardSetIdMap.set(product.id, createdSet.id);
          migratedEntities.push({ entityType: "flashcard_set", id: createdSet.id, titleOrCode: createdSet.title });
        } else if (product.productType === "solution_collection") {
          const createdSol = await upsertDirectSolution(txDb, {
            actorId: input.actorId,
            canPublish: false,
            courseId,
            chapterId: product.chapterId,
            title: product.title,
            translations: product.translations ?? null,
            items: product.collection.items,
            publish: false,
            reason: `Migrated from product bundle draft ${bundleRow.id}`,
          });
          migratedEntities.push({ entityType: "solution_collection", id: createdSol.id, titleOrCode: createdSol.title });
        }
      }

      for (const product of validated.products) {
        if (product.productType === "flashcard") {
          let targetSetId = product.setId ? flashcardSetIdMap.get(product.setId) : undefined;
          if (!targetSetId) {
            const fallbackSet = await upsertDirectFlashcardSet(txDb, {
              actorId: input.actorId,
              canPublish: false,
              courseId,
              chapterId: product.chapterId ?? null,
              title: "Flashcard",
              publish: false,
              reason: `Migrated fallback set from product bundle draft ${bundleRow.id}`,
            });
            targetSetId = fallbackSet.id;
            if (product.setId) flashcardSetIdMap.set(product.setId, targetSetId);
          }
          const createdCard = await upsertDirectFlashcard(txDb, {
            actorId: input.actorId,
            canPublish: false,
            setId: targetSetId,
            front: product.front,
            back: product.back,
            explanation: product.explanation ?? null,
            translations: product.translations ?? null,
            publish: false,
            reason: `Migrated from product bundle draft ${bundleRow.id}`,
          });
          migratedEntities.push({ entityType: "flashcard", id: createdCard.id, titleOrCode: product.front.slice(0, 60) });
        }
      }
    }

    await tx
      .update(imporBundle)
      .set({ status: "withdrawn" })
      .where(eq(imporBundle.id, bundleRow.id));

    await recordDirectAudit(tx, {
      actorId: input.actorId,
      entityType: "impor_bundle",
      entityId: bundleRow.id,
      action: "migrated_to_direct",
      courseId: bundleRow.courseId,
      beforeSnapshot: { status: bundleRow.status, bundleType: bundleRow.bundleType },
      afterSnapshot: { status: "withdrawn", migratedCount: migratedEntities.length },
      reason: "Migrated legacy bundle draft to direct entity authoring",
    });
  });

  return {
    importId: bundleRow.id,
    alreadyPublished: false,
    migratedCount: migratedEntities.length,
    migratedEntities,
  };
}
