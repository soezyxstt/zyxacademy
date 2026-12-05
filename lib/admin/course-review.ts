import "server-only";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import { count } from "drizzle-orm";
import { db } from "@/lib/db";
import {
  artikel,
  asalIde,
  bab,
  diktatMateri,
  flashcard,
  ide,
  imporBundle,
  potonganSumber,
  relasiIde,
  setFlashcard,
  solutionCollections,
  sumberMateri,
} from "@/db/schema";
import type { ResolvedCourseIdentity } from "@/lib/admin/course-identity";
import { matchesCourseIdentity } from "@/lib/admin/course-identity";
import {
  getDirectArticleBlock,
  getDirectArticleOutline,
} from "@/lib/authoring/direct/article-service";
import { getDirectDiktat } from "@/lib/authoring/direct/diktat-service";
import { getDirectFlashcardSet } from "@/lib/authoring/direct/flashcard-service";
import { getDirectIdea } from "@/lib/authoring/direct/idea-service";
import { getDirectSolution } from "@/lib/authoring/direct/solution-service";
import { normalizeDate } from "@/lib/date-utils";
import type { ArticlePart } from "@/lib/materials/article-parts";
import {
  type CourseReviewChapter,
  type CourseReviewDetail,
  type CourseReviewItem,
  type CourseReviewKind,
  type LegacyPendingBundle,
} from "./course-review-shared";

const PENDING_BUNDLE_STATUSES = ["received", "validated", "approved", "draft"] as const;
const ITEM_LIMIT = 1000;

// Statuses in the review bucket per kind. Solution collections only ever
// carry draft, published, or withdrawn, so only draft needs review there.
const REVIEW_BUCKET_STATUSES: Record<CourseReviewKind, readonly string[]> = {
  idea: ["draft", "in_review", "needs_review"],
  article: ["draft", "in_review", "needs_review"],
  diktat: ["draft", "in_review", "needs_review"],
  flashcard: ["draft", "in_review", "needs_review"],
  solution: ["draft"],
};

export type CourseReviewData = {
  chapters: CourseReviewChapter[];
  items: CourseReviewItem[];
  needsReviewCounts: Record<CourseReviewKind, number>;
  legacyPending: LegacyPendingBundle[];
};

export type CourseReviewLocale = "id" | "en";

function chapterLabel(title: string, orderIndex: number, locale: CourseReviewLocale): string {
  const trimmed = title.trim();
  if (/^(bab|chapter)\s+\d+/i.test(trimmed) || orderIndex <= 0) return trimmed;
  return `${locale === "en" ? "Chapter" : "Bab"} ${orderIndex} · ${trimmed}`;
}

function readableExcerpt(excerpt: string): string {
  return excerpt
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/^:::.*$/gm, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function reportTitle(report: Record<string, unknown> | null | undefined): string | null {
  if (!report) return null;
  for (const key of ["bundleTitle", "chapterTitle", "title", "name", "unitTitle"] as const) {
    const value = report[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

export async function loadCourseReview(
  identity: ResolvedCourseIdentity,
  locale: CourseReviewLocale = "id",
): Promise<CourseReviewData> {
  const canonicalId = identity.canonicalId;
  const chapterRows = canonicalId
    ? await db
        .select({ id: bab.id, title: bab.title, orderIndex: bab.orderIndex })
        .from(bab)
        .where(eq(bab.mataKuliahId, canonicalId))
        .orderBy(asc(bab.orderIndex), asc(bab.title))
    : [];
  const chapters: CourseReviewChapter[] = chapterRows.map((row) => ({
    id: row.id,
    label: chapterLabel(row.title, row.orderIndex, locale),
    orderIndex: row.orderIndex,
  }));
  const labelById = new Map(chapters.map((chapter) => [chapter.id, chapter.label]));

  if (!canonicalId) {
    return {
      chapters,
      items: [],
      needsReviewCounts: { idea: 0, article: 0, diktat: 0, flashcard: 0, solution: 0 },
      legacyPending: await loadLegacyPending(identity),
    };
  }

  const [ideaRows, articleRows, diktatRows, flashcardRows, solutionRows, cardCounts, legacyPending, ideaReviewCountRows, articleReviewCountRows, diktatReviewCountRows, flashcardReviewCountRows, latestSolutionRows] = await Promise.all([
    db
      .select({
        id: ide.id,
        code: ide.code,
        statement: ide.canonicalStatement,
        babId: ide.babId,
        status: ide.status,
        updatedAt: ide.updatedAt,
      })
      .from(ide)
      .where(eq(ide.mataKuliahId, canonicalId))
      .orderBy(sql`case when ${ide.status} in ('draft', 'in_review', 'needs_review') then 0 else 1 end`, desc(ide.updatedAt))
      .limit(ITEM_LIMIT),
    db
      .select({
        id: artikel.id,
        title: artikel.title,
        babId: artikel.babId,
        status: artikel.status,
        structureStatus: artikel.structureStatus,
        updatedAt: artikel.updatedAt,
      })
      .from(artikel)
      .where(eq(artikel.mataKuliahId, canonicalId))
      .orderBy(sql`case when ${artikel.status} in ('draft', 'in_review', 'needs_review') then 0 else 1 end`, desc(artikel.updatedAt))
      .limit(ITEM_LIMIT),
    db
      .select({
        id: diktatMateri.id,
        title: diktatMateri.title,
        babId: diktatMateri.babId,
        status: diktatMateri.status,
        updatedAt: diktatMateri.updatedAt,
      })
      .from(diktatMateri)
      .where(eq(diktatMateri.mataKuliahId, canonicalId))
      .orderBy(sql`case when ${diktatMateri.status} in ('draft', 'in_review', 'needs_review') then 0 else 1 end`, desc(diktatMateri.updatedAt))
      .limit(ITEM_LIMIT),
    db
      .select({
        id: setFlashcard.id,
        title: setFlashcard.title,
        babId: setFlashcard.babId,
        status: setFlashcard.status,
        updatedAt: setFlashcard.updatedAt,
      })
      .from(setFlashcard)
      .where(eq(setFlashcard.mataKuliahId, canonicalId))
      .orderBy(sql`case when ${setFlashcard.status} in ('draft', 'in_review', 'needs_review') then 0 else 1 end`, desc(setFlashcard.updatedAt))
      .limit(ITEM_LIMIT),
    db
      .select({
        id: solutionCollections.id,
        productId: solutionCollections.productId,
        version: solutionCollections.version,
        title: solutionCollections.title,
        chapterId: solutionCollections.chapterId,
        status: solutionCollections.status,
        content: solutionCollections.content,
        updatedAt: solutionCollections.updatedAt,
      })
      .from(solutionCollections)
      .where(eq(solutionCollections.courseId, canonicalId))
      .orderBy(
        sql`case when ${solutionCollections.status} in ('draft') then 0 else 1 end`,
        desc(solutionCollections.version),
        desc(solutionCollections.updatedAt),
      )
      .limit(ITEM_LIMIT),
    db
      .select({ setId: flashcard.setFlashcardId, value: count() })
      .from(flashcard)
      .innerJoin(setFlashcard, eq(flashcard.setFlashcardId, setFlashcard.id))
      .where(eq(setFlashcard.mataKuliahId, canonicalId))
      .groupBy(flashcard.setFlashcardId),
    loadLegacyPending(identity),
    db
      .select({ value: count() })
      .from(ide)
      .where(and(eq(ide.mataKuliahId, canonicalId), inArray(ide.status, [...REVIEW_BUCKET_STATUSES.idea] as never[]))),
    db
      .select({ value: count() })
      .from(artikel)
      .where(and(eq(artikel.mataKuliahId, canonicalId), inArray(artikel.status, [...REVIEW_BUCKET_STATUSES.article] as never[]))),
    db
      .select({ value: count() })
      .from(diktatMateri)
      .where(and(eq(diktatMateri.mataKuliahId, canonicalId), inArray(diktatMateri.status, [...REVIEW_BUCKET_STATUSES.diktat] as never[]))),
    db
      .select({ value: count() })
      .from(setFlashcard)
      .where(and(eq(setFlashcard.mataKuliahId, canonicalId), inArray(setFlashcard.status, [...REVIEW_BUCKET_STATUSES.flashcard] as never[]))),
    // Latest version per product, so the solution count stays correct past
    // the item limit and duplicate versions count once.
    db
      .selectDistinctOn([solutionCollections.productId], {
        productId: solutionCollections.productId,
        status: solutionCollections.status,
      })
      .from(solutionCollections)
      .where(eq(solutionCollections.courseId, canonicalId))
      .orderBy(
        asc(solutionCollections.productId),
        desc(solutionCollections.version),
        desc(solutionCollections.updatedAt),
      ),
  ]);

  const cardCountBySet = new Map(cardCounts.map((row) => [row.setId, row.value]));

  // Keep only the highest version per productId (latest updatedAt on a tie).
  const keptSolutionByProduct = new Map<string, (typeof solutionRows)[number]>();
  for (const row of solutionRows) {
    const kept = keptSolutionByProduct.get(row.productId);
    if (
      !kept ||
      row.version > kept.version ||
      (row.version === kept.version && normalizeDate(row.updatedAt).getTime() > normalizeDate(kept.updatedAt).getTime())
    ) {
      keptSolutionByProduct.set(row.productId, row);
    }
  }
  const keptSolutionIds = new Set([...keptSolutionByProduct.values()].map((row) => row.id));
  const dedupedSolutionRows = solutionRows.filter((row) => keptSolutionIds.has(row.id));

  const items: CourseReviewItem[] = [
    ...ideaRows.map((row) => ({
      kind: "idea" as const,
      id: row.id,
      title: row.code,
      subtitle: row.statement,
      chapterId: row.babId,
      chapterLabel: labelById.get(row.babId) ?? null,
      status: row.status,
      updatedAt: normalizeDate(row.updatedAt).toISOString(),
    })),
    ...articleRows.map((row) => ({
      kind: "article" as const,
      id: row.id,
      title: row.title,
      subtitle: row.structureStatus === "structured" ? null : row.structureStatus,
      chapterId: row.babId,
      chapterLabel: row.babId ? labelById.get(row.babId) ?? null : null,
      status: row.status,
      updatedAt: normalizeDate(row.updatedAt).toISOString(),
    })),
    ...diktatRows.map((row) => ({
      kind: "diktat" as const,
      id: row.id,
      title: row.title,
      subtitle: null,
      chapterId: row.babId,
      chapterLabel: row.babId ? labelById.get(row.babId) ?? null : null,
      status: row.status,
      updatedAt: normalizeDate(row.updatedAt).toISOString(),
    })),
    ...flashcardRows.map((row) => ({
      kind: "flashcard" as const,
      id: row.id,
      title: row.title,
      subtitle: null,
      chapterId: row.babId,
      chapterLabel: row.babId ? labelById.get(row.babId) ?? null : null,
      status: row.status,
      updatedAt: normalizeDate(row.updatedAt).toISOString(),
      metaCount: cardCountBySet.get(row.id) ?? 0,
      metaKind: "cards" as const,
    })),
    ...dedupedSolutionRows.map((row) => ({
      kind: "solution" as const,
      id: row.id,
      title: row.title,
      subtitle: null,
      chapterId: row.chapterId,
      chapterLabel: labelById.get(row.chapterId) ?? null,
      status: row.status,
      updatedAt: normalizeDate(row.updatedAt).toISOString(),
      metaCount:
        row.content && typeof row.content === "object" && "items" in row.content && Array.isArray((row.content as { items: unknown[] }).items)
          ? (row.content as { items: unknown[] }).items.length
          : 0,
      metaKind: "items" as const,
    })),
  ];

  // Counts come from DB queries over the full tables so they stay correct
  // past the item limit. Solutions count only the latest version per product.
  const needsReviewCounts: Record<CourseReviewKind, number> = {
    idea: ideaReviewCountRows[0]?.value ?? 0,
    article: articleReviewCountRows[0]?.value ?? 0,
    diktat: diktatReviewCountRows[0]?.value ?? 0,
    flashcard: flashcardReviewCountRows[0]?.value ?? 0,
    solution: latestSolutionRows.filter((row) =>
      (REVIEW_BUCKET_STATUSES.solution as readonly string[]).includes(row.status),
    ).length,
  };

  return { chapters, items, needsReviewCounts, legacyPending };
}

async function loadLegacyPending(identity: ResolvedCourseIdentity): Promise<LegacyPendingBundle[]> {
  const rows = await db
    .select({
      id: imporBundle.id,
      bundleId: imporBundle.bundleId,
      bundleType: imporBundle.bundleType,
      status: imporBundle.status,
      validationReport: imporBundle.validationReport,
      updatedAt: imporBundle.updatedAt,
    })
    .from(imporBundle)
    .where(
      and(
        inArray(imporBundle.bundleType, ["idea", "product"]),
        inArray(imporBundle.status, [...PENDING_BUNDLE_STATUSES]),
        inArray(imporBundle.courseId, identity.allIds),
      ),
    )
    .orderBy(desc(imporBundle.updatedAt))
    .limit(20);

  return rows
    .filter((row): row is typeof row & { bundleType: "idea" | "product" } => row.bundleType === "idea" || row.bundleType === "product")
    .map((row) => ({
      importId: row.id,
      bundleType: row.bundleType,
      title: reportTitle(row.validationReport) ?? row.bundleId,
      status: row.status,
      updatedAt: normalizeDate(row.updatedAt).toISOString(),
    }));
}

async function chapterInfo(identity: ResolvedCourseIdentity, locale: CourseReviewLocale = "id") {
  if (!identity.canonicalId) return new Map<string, CourseReviewChapter>();
  const rows = await db
    .select({ id: bab.id, title: bab.title, orderIndex: bab.orderIndex })
    .from(bab)
    .where(eq(bab.mataKuliahId, identity.canonicalId));
  return new Map(
    rows.map((row) => [
      row.id,
      { id: row.id, label: chapterLabel(row.title, row.orderIndex, locale), orderIndex: row.orderIndex },
    ]),
  );
}

export async function loadCourseReviewDetail(
  identity: ResolvedCourseIdentity,
  kind: CourseReviewKind,
  itemId: string,
  locale: CourseReviewLocale = "id",
): Promise<CourseReviewDetail | null> {
  const chapterById = await chapterInfo(identity, locale);
  const labelFor = (chapterId: string | null) => (chapterId ? chapterById.get(chapterId)?.label ?? null : null);

  try {
    if (kind === "idea") {
      const idea = await getDirectIdea(db, itemId);
      if (!matchesCourseIdentity(idea.courseId, identity)) return null;
      const [provenanceRows, relationRows] = await Promise.all([
        db
          .select({
            id: asalIde.id,
            title: sumberMateri.title,
            pageNumber: potonganSumber.pageNumber,
            excerpt: potonganSumber.content,
          })
          .from(asalIde)
          .innerJoin(potonganSumber, eq(asalIde.sourceChunkId, potonganSumber.id))
          .innerJoin(sumberMateri, eq(potonganSumber.sumberMateriId, sumberMateri.id))
          .where(eq(asalIde.ideId, idea.id))
          .orderBy(asc(potonganSumber.pageNumber)),
        db
          .select()
          .from(relasiIde)
          .where(or(eq(relasiIde.sourceIdeaId, idea.id), eq(relasiIde.targetIdeaId, idea.id))),
      ]);
      const relatedIds = [
        ...new Set(relationRows.flatMap((row) => [row.sourceIdeaId, row.targetIdeaId])),
      ];
      const relatedRows = relatedIds.length
        ? await db.select({ id: ide.id, code: ide.code }).from(ide).where(inArray(ide.id, relatedIds))
        : [];
      const codeById = new Map(relatedRows.map((row) => [row.id, row.code]));
      const english = [
        idea.translations?.en?.canonicalStatement,
        idea.translations?.en?.conciseExplanation,
      ].filter((value): value is string => Boolean(value?.trim()));

      return {
        kind: "idea",
        id: idea.id,
        title: idea.code,
        chapterId: idea.chapterId,
        chapterLabel: labelFor(idea.chapterId),
        status: idea.status,
        revision: idea.revision,
        updatedAt: idea.updatedAt,
        code: idea.code,
        statement: idea.canonicalStatement,
        explanation: idea.conciseExplanation,
        latex: idea.latex,
        knowledgeKind: idea.knowledgeKind,
        instructionalRole: idea.instructionalRole,
        english,
        provenance: provenanceRows.map((row) => ({
          id: row.id,
          title: row.title,
          pageNumber: row.pageNumber,
          excerpt: readableExcerpt(row.excerpt),
        })),
        relations: relationRows.map((row) => ({
          id: row.id,
          type: row.relationType,
          sourceCode: codeById.get(row.sourceIdeaId) ?? row.sourceIdeaId,
          targetCode: codeById.get(row.targetIdeaId) ?? row.targetIdeaId,
          explanation: row.explanation,
        })),
      };
    }

    if (kind === "article") {
      const outline = await getDirectArticleOutline(db, itemId);
      if (!matchesCourseIdentity(outline.courseId, identity)) return null;
      const sections = await Promise.all(
        outline.sections.map(async (section) => ({
          id: section.id,
          title: section.title,
          learningObjective: section.learningObjective,
          blocks: await Promise.all(
            section.blocks.map(async (block) => {
              const full = await getDirectArticleBlock(db, { articleId: outline.id, blockId: block.id });
              return {
                id: block.id,
                blockType: block.blockType,
                title: block.title,
                content: full.content,
                parts: (full.parts ?? null) as ArticlePart[] | null,
              };
            }),
          ),
        })),
      );
      const unsectioned = await Promise.all(
        outline.unsectionedBlocks.map(async (block) => {
          const full = await getDirectArticleBlock(db, { articleId: outline.id, blockId: block.id });
          return {
            id: block.id,
            blockType: block.blockType,
            title: block.title,
            content: full.content,
            parts: (full.parts ?? null) as ArticlePart[] | null,
          };
        }),
      );
      if (unsectioned.length) {
        sections.push({ id: "unsectioned", title: "", learningObjective: "", blocks: unsectioned });
      }
      let contentMarkdown: string | null = null;
      if (sections.length === 0) {
        const [row] = await db
          .select({ contentMarkdown: artikel.contentMarkdown })
          .from(artikel)
          .where(eq(artikel.id, outline.id))
          .limit(1);
        contentMarkdown = row?.contentMarkdown ?? null;
      }
      return {
        kind: "article",
        id: outline.id,
        title: outline.title,
        chapterId: outline.chapterId,
        chapterLabel: labelFor(outline.chapterId),
        status: outline.status,
        revision: outline.revision,
        updatedAt: outline.updatedAt,
        sections,
        contentMarkdown,
      };
    }

    if (kind === "diktat") {
      const diktat = await getDirectDiktat(db, itemId);
      if (!matchesCourseIdentity(diktat.courseId, identity)) return null;
      return {
        kind: "diktat",
        id: diktat.id,
        title: diktat.title,
        chapterId: diktat.chapterId,
        chapterLabel: labelFor(diktat.chapterId),
        status: diktat.status,
        revision: diktat.revision,
        updatedAt: diktat.updatedAt,
        contentMarkdown: diktat.contentMarkdown,
        fileKey: diktat.fileKey,
      };
    }

    if (kind === "flashcard") {
      const set = await getDirectFlashcardSet(db, itemId);
      if (!matchesCourseIdentity(set.courseId, identity)) return null;
      return {
        kind: "flashcard",
        id: set.id,
        title: set.title,
        chapterId: set.chapterId,
        chapterLabel: labelFor(set.chapterId),
        status: set.status,
        revision: set.revision,
        updatedAt: set.updatedAt,
        cards: set.cards.map((card) => ({
          id: card.id,
          front: card.front,
          back: card.back,
          explanation: card.explanation,
        })),
      };
    }

    // solution: accept entity id, productId, or legacy bundle import id.
    let solution = await getDirectSolution(db, { id: itemId }).catch(() => null);
    if (!solution) {
      const [byImport] = await db
        .select({ productId: solutionCollections.productId, courseId: solutionCollections.courseId })
        .from(solutionCollections)
        .where(eq(solutionCollections.importId, itemId))
        .orderBy(desc(solutionCollections.version))
        .limit(1);
      if (byImport) solution = await getDirectSolution(db, { id: byImport.productId }).catch(() => null);
    }
    if (!solution || !("items" in solution) || !matchesCourseIdentity(solution.courseId, identity)) return null;
    const [solutionRow] = await db
      .select({ updatedAt: solutionCollections.updatedAt })
      .from(solutionCollections)
      .where(eq(solutionCollections.id, solution.id))
      .limit(1);
    return {
      kind: "solution",
      id: solution.id,
      title: solution.title,
      chapterId: solution.chapterId,
      chapterLabel: labelFor(solution.chapterId),
      status: solution.status,
      revision: solution.revision,
      updatedAt: normalizeDate(solutionRow?.updatedAt ?? new Date(0)).toISOString(),
      items: solution.items as import("@/lib/materials/solution-collection").SolutionCollectionItem[],
    };
  } catch {
    return null;
  }
}

/** Counts pending legacy bundle drafts for a course, used by the native read contract. */
export async function countLegacyPendingBundles(identity: ResolvedCourseIdentity): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(imporBundle)
    .where(
      and(
        inArray(imporBundle.bundleType, ["idea", "product"]),
        inArray(imporBundle.status, [...PENDING_BUNDLE_STATUSES]),
        inArray(imporBundle.courseId, identity.allIds),
      ),
    );
  return row?.value ?? 0;
}
