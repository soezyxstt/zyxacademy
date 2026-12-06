import type { ArticlePart } from "@/lib/materials/article-parts";
import type { SolutionCollectionItem } from "@/lib/materials/solution-collection";
import { productVersionId } from "@/lib/bundle/product-identity";

export const COURSE_REVIEW_KINDS = ["idea", "article", "diktat", "flashcard", "solution"] as const;
export type CourseReviewKind = (typeof COURSE_REVIEW_KINDS)[number];

export type CourseReviewStatusFilter = "review" | "all" | "draft" | "published" | "withdrawn";

export type CourseReviewChapter = {
  id: string;
  label: string;
  orderIndex: number;
};

export type CourseReviewItem = {
  kind: CourseReviewKind;
  id: string;
  title: string;
  subtitle: string | null;
  chapterId: string | null;
  chapterLabel: string | null;
  status: string;
  updatedAt: string;
  /** Flashcard card count or solution item count, formatted by the client. */
  metaCount?: number;
  metaKind?: "cards" | "items";
};

export type LegacyPendingBundle = {
  importId: string;
  bundleType: "idea" | "product";
  title: string;
  status: string;
  updatedAt: string;
};

export type CourseReviewDetailBase = {
  kind: CourseReviewKind;
  id: string;
  title: string;
  chapterId: string | null;
  chapterLabel: string | null;
  status: string;
  revision: string;
  updatedAt: string;
};

export type CourseReviewIdeaDetail = CourseReviewDetailBase & {
  kind: "idea";
  code: string;
  statement: string;
  explanation: string;
  latex: string | null;
  knowledgeKind: string;
  instructionalRole: string;
  english: string[];
  provenance: { id: string; title: string; pageNumber: number | null; excerpt: string }[];
  relations: { id: string; type: string; sourceCode: string; targetCode: string; explanation: string | null }[];
};

export type CourseReviewArticleDetail = CourseReviewDetailBase & {
  kind: "article";
  sections: {
    id: string;
    title: string;
    learningObjective: string | null;
    blocks: {
      id: string;
      blockType: string;
      title: string | null;
      content: string;
      parts: ArticlePart[] | null;
    }[];
  }[];
  contentMarkdown: string | null;
};

export type CourseReviewDiktatDetail = CourseReviewDetailBase & {
  kind: "diktat";
  contentMarkdown: string;
  fileKey: string | null;
};

export type CourseReviewFlashcardDetail = CourseReviewDetailBase & {
  kind: "flashcard";
  cards: { id: string; front: string; back: string; explanation: string | null }[];
};

export type CourseReviewSolutionDetail = CourseReviewDetailBase & {
  kind: "solution";
  items: SolutionCollectionItem[];
};

export type CourseReviewDetail =
  | CourseReviewIdeaDetail
  | CourseReviewArticleDetail
  | CourseReviewDiktatDetail
  | CourseReviewFlashcardDetail
  | CourseReviewSolutionDetail;

export function isCourseReviewKind(value: string | null | undefined): value is CourseReviewKind {
  return Boolean(value && (COURSE_REVIEW_KINDS as readonly string[]).includes(value));
}

/** Maps legacy ?tab=idea|product and ?section= values onto direct entity kinds. */
export function resolveCourseReviewKind(
  kind: string | null | undefined,
  tab: string | null | undefined,
): CourseReviewKind {
  if (isCourseReviewKind(kind)) return kind;
  if (tab === "idea") return "idea";
  if (tab === "product") return "article";
  return "idea";
}

export function courseReviewStatusBucket(status: string): "review" | "published" | "withdrawn" {
  if (status === "published") return "published";
  if (status === "withdrawn" || status === "retired" || status === "superseded") return "withdrawn";
  return "review";
}

export function matchesCourseReviewStatusFilter(status: string, filter: CourseReviewStatusFilter): boolean {
  if (filter === "all") return true;
  if (filter === "review") return courseReviewStatusBucket(status) === "review";
  if (filter === "published") return status === "published";
  if (filter === "withdrawn") return courseReviewStatusBucket(status) === "withdrawn";
  return status === "draft";
}

export function parseCourseReviewStatusFilter(value: string | null | undefined): CourseReviewStatusFilter {
  if (value === "all" || value === "draft" || value === "published" || value === "withdrawn") return value;
  return "review";
}

export type LegacyBundleTarget = {
  kind: CourseReviewKind;
  itemId: string;
};

/**
 * Pure mapping from a legacy bundle item to a review workspace target.
 * Published product entities persist as productVersionId(id, version):
 * v1 keeps the raw id, v>=2 appends ":v{version}". Solutions keep using
 * the bundle id as the item; the detail loader resolves it via importId.
 */
export function resolveLegacyBundleTarget(
  entityType: string,
  entityId: string,
  entityVersion: number,
  bundleId: string,
): LegacyBundleTarget | null {
  switch (entityType) {
    case "idea":
      return { kind: "idea", itemId: entityId };
    case "article":
      return { kind: "article", itemId: productVersionId(entityId, entityVersion) };
    case "diktat":
      return { kind: "diktat", itemId: productVersionId(entityId, entityVersion) };
    case "flashcard_set":
      return { kind: "flashcard", itemId: productVersionId(entityId, entityVersion) };
    case "solution_collection":
    case "solution":
      return { kind: "solution", itemId: bundleId };
    default:
      return null;
  }
}

/** First mappable item wins; unmappable entity types are skipped. */
export function resolveFirstLegacyBundleTarget(
  items: readonly { entityType: string; entityId: string; entityVersion: number }[],
  bundleId: string,
): LegacyBundleTarget | null {
  for (const item of items) {
    const target = resolveLegacyBundleTarget(item.entityType, item.entityId, item.entityVersion, bundleId);
    if (target) return target;
  }
  return null;
}
