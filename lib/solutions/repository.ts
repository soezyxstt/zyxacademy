import { localizeContentPresentation } from "@/lib/materials/content-translations";
import { studyText } from "@/lib/study/presentation";
import type { Locale } from "@/lib/i18n/locale";
import { and, asc, eq, exists, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { bab, mataKuliah, solutionCollections } from "@/db/schema";
import { solutionCollectionSchema } from "@/lib/materials/solution-collection";
import { canAccessCourseContent, resolveCourseAccess } from "@/lib/student/course-access";

/** Returns metadata only, scoped to published products the authenticated learner can read. */
export async function listPublishedSolutionCollections(input: { courseId: string; userId: string; locale?: Locale }) {
  const access = await resolveCourseAccess({ courseId: input.courseId, userId: input.userId });
  if (!access.isAuthenticated || !access.hasCourseAccess || !access.canonicalCourseId) return [];
  const rows = await db.select({ id: solutionCollections.id, productId: solutionCollections.productId, version: solutionCollections.version, title: solutionCollections.title, translations: solutionCollections.translations, courseId: solutionCollections.courseId, chapterId: solutionCollections.chapterId, legacyChapterId: bab.legacyChapterId, chapterTitle: bab.title, chapterTranslations: bab.translations, chapterOrder: bab.orderIndex, publishedAt: solutionCollections.publishedAt })
    .from(solutionCollections).innerJoin(bab, eq(solutionCollections.chapterId, bab.id))
    .innerJoin(mataKuliah, eq(solutionCollections.courseId, mataKuliah.id))
    .where(and(eq(solutionCollections.courseId, access.canonicalCourseId), eq(solutionCollections.status, "published"), eq(bab.status, "active"), eq(mataKuliah.status, "active"), eq(bab.mataKuliahId, access.canonicalCourseId)))
    .orderBy(asc(bab.orderIndex), asc(solutionCollections.title), asc(solutionCollections.id));
  return rows
    .filter(row => canAccessCourseContent(access, "article", [row.chapterId, row.legacyChapterId].filter((id): id is string => Boolean(id))))
    .map(({ translations, chapterTranslations, ...row }) => ({
      ...row,
      title: studyText(input.locale ?? "id", row.title, translations, "title"),
      chapterTitle: studyText(input.locale ?? "id", row.chapterTitle, chapterTranslations, "title"),
    }));
}

/** No question-bank lookup is performed; inaccessible and absent products both return null. */
export async function getPublishedSolutionCollection(input: { courseId: string; collectionId: string; userId: string; locale?: Locale }) {
  const access = await resolveCourseAccess({ courseId: input.courseId, userId: input.userId });
  if (!access.isAuthenticated || !access.hasCourseAccess || !access.canonicalCourseId) return null;
  const prior = alias(solutionCollections, "prior_collection");
  const matchingIdentity = or(
    eq(solutionCollections.id, input.collectionId),
    eq(solutionCollections.productId, input.collectionId),
    exists(db.select({ id: prior.id }).from(prior).where(and(
      eq(prior.id, input.collectionId), eq(prior.status, "withdrawn"),
      eq(prior.productId, solutionCollections.productId), eq(prior.courseId, solutionCollections.courseId),
    ))),
  );
  const [row, ambiguity] = await db.select({ id: solutionCollections.id, productId: solutionCollections.productId, version: solutionCollections.version, title: solutionCollections.title, translations: solutionCollections.translations, content: solutionCollections.content, courseTranslations: mataKuliah.translations, chapterTranslations: bab.translations, chapterId: solutionCollections.chapterId, legacyChapterId: bab.legacyChapterId })
    .from(solutionCollections).innerJoin(bab, eq(solutionCollections.chapterId, bab.id))
    .innerJoin(mataKuliah, eq(solutionCollections.courseId, mataKuliah.id))
    .where(and(matchingIdentity, eq(solutionCollections.courseId, access.canonicalCourseId), eq(solutionCollections.status, "published"), eq(bab.status, "active"), eq(mataKuliah.status, "active"), eq(bab.mataKuliahId, access.canonicalCourseId))).limit(2);
  if (!row || ambiguity || !canAccessCourseContent(access, "article", [row.chapterId, row.legacyChapterId].filter((id): id is string => Boolean(id)))) return null;
  const parsed = solutionCollectionSchema.safeParse(row.content);
  if (!parsed.success || parsed.data.id !== row.productId || parsed.data.title !== row.title || ![row.chapterId, row.legacyChapterId].includes(parsed.data.chapter.id) || ![access.canonicalCourseId, access.legacyCourseId].includes(parsed.data.course.id) || !parsed.data.items.length || parsed.data.items.some(item => item.visuals.some(visual => visual.kind === "source_figure"))) return null;
  const locale = input.locale ?? "id";
  const collection = localizeContentPresentation(parsed.data, locale);
  return { id: row.id, version: row.version, collection: {
    ...collection,
    title: studyText(locale, collection.title, row.translations, "title"),
    course: { ...collection.course, title: studyText(locale, collection.course.title, row.courseTranslations, "title") },
    chapter: { ...collection.chapter, title: studyText(locale, collection.chapter.title, row.chapterTranslations, "title") },
  } };
}
