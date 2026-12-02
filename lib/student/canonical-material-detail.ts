import { canonicalDiktatDisplayTitle } from "@/lib/student/diktat-display-title";
import { and, eq, notLike, or } from "drizzle-orm";
import { db } from "@/db";
import { aiMaterialInstances, artikel, bab, courseMaterials, diktatMateri, diktats, websiteMaterials } from "@/db/schema";

import type { Locale } from "@/lib/i18n/locale";
import { studyText, type StudyTranslations } from "@/lib/study/presentation";
import { hasPublishedEnglishDiktatPdf } from "./diktat-english-pdf";

function presentTitle<T extends { title: string; translations?: StudyTranslations<"title"> | null }>(
  { translations, ...row }: T, locale: Locale,
) {
  return { ...row, title: studyText(locale, row.title, translations, "title") };
}

export async function findCanonicalDetail(courseId: string, materialId: string, locale: Locale = "id", englishPdfCourseIds?: string[]) {
  const [articles, handbooks] = await Promise.all([
    db.select({ id: artikel.id, title: artikel.title, translations: artikel.translations, chapterId: artikel.babId, examScope: artikel.examScope, version: artikel.version, updatedAt: artikel.updatedAt })
      .from(artikel)
      .where(and(eq(artikel.mataKuliahId, courseId), eq(artikel.status, "published"), or(eq(artikel.id, materialId), eq(artikel.slug, materialId))))
      .limit(2),
    db.select({ id: diktatMateri.id, title: diktatMateri.title, translations: diktatMateri.translations, chapterId: diktatMateri.babId, examScope: diktatMateri.examScope, fileKey: diktatMateri.fileKey, version: diktatMateri.version, updatedAt: diktatMateri.updatedAt,
      chapterTitle: bab.title, chapterOrder: bab.orderIndex,
      ...(englishPdfCourseIds && { englishPdf: hasPublishedEnglishDiktatPdf(englishPdfCourseIds) }),
    })
      .from(diktatMateri)
      .leftJoin(bab, eq(diktatMateri.babId, bab.id))
      .where(and(eq(diktatMateri.mataKuliahId, courseId), eq(diktatMateri.status, "published"), eq(diktatMateri.id, materialId)))
      .limit(1),
  ]);
  // Reuse canonical article precedence and reject an ambiguous id or slug.
  if (articles.length > 1) return { ambiguous: true } as const;
  if (articles[0]) return { ...presentTitle(articles[0], locale), group: "materi", policyKind: "article" } as const;
  if (handbooks[0]) {
    const { chapterTitle, chapterOrder, ...handbook } = handbooks[0];
    const title = canonicalDiktatDisplayTitle(handbook.title, { courseId, chapterTitle, chapterOrder, examScope: handbook.examScope });
    return { ...presentTitle({ ...handbook, title }, locale), group: "diktat", policyKind: "diktat" } as const;
  }
  return null;
}

/** Mirror the web viewer's source priority for same-ID compatibility records. */
export async function findLegacyMaterialDetail(legacyCourseId: string, materialId: string, locale: Locale = "id") {
  const [[diktat], [webArticle], [manual], [generatedArticle]] = await Promise.all([
    db.select({ title: diktats.title, translations: diktats.translations, chapterIds: diktats.chapterIds, fileUrl: diktats.fileUrl, revision: diktats.updatedAt }).from(diktats)
      .where(and(eq(diktats.id, materialId), eq(diktats.courseId, legacyCourseId), eq(diktats.status, "ready"))).limit(1),
    db.select({ title: websiteMaterials.title, translations: websiteMaterials.translations, chapterId: websiteMaterials.chapterId, version: websiteMaterials.contentVersion, updatedAt: websiteMaterials.updatedAt }).from(websiteMaterials)
      .where(and(eq(websiteMaterials.id, materialId), eq(websiteMaterials.courseId, legacyCourseId), eq(websiteMaterials.status, "published"))).limit(1),
    db.select({ title: courseMaterials.title, translations: courseMaterials.translations, chapterIds: courseMaterials.chapterIds, fileUrl: courseMaterials.fileUrl, revision: courseMaterials.updatedAt }).from(courseMaterials)
      .where(and(eq(courseMaterials.id, materialId), eq(courseMaterials.courseId, legacyCourseId))).limit(1),
    db.select({ title: aiMaterialInstances.title, translations: aiMaterialInstances.translations, chapterIds: aiMaterialInstances.chapterIds, updatedAt: aiMaterialInstances.updatedAt }).from(aiMaterialInstances)
      .where(and(eq(aiMaterialInstances.id, materialId), eq(aiMaterialInstances.courseId, legacyCourseId), notLike(aiMaterialInstances.title, "[DRAF]%"))).limit(1),
  ]);
  if (diktat) return { ...presentTitle(diktat, locale), source: "legacy-diktat", chapterIds: Array.isArray(diktat.chapterIds) ? diktat.chapterIds as string[] : [] } as const;
  if (webArticle) return { ...presentTitle(webArticle, locale), source: "legacy-article", format: "website", chapterIds: [webArticle.chapterId] } as const;
  if (manual) return { ...presentTitle(manual, locale), source: "manual-pdf", chapterIds: Array.isArray(manual.chapterIds) ? manual.chapterIds : [] } as const;
  if (generatedArticle) return { title: presentTitle(generatedArticle, locale).title.replace(/^\[DRAF\]\s*/u, ""), source: "legacy-article", format: "generated", version: 1, updatedAt: generatedArticle.updatedAt,
    chapterIds: Array.isArray(generatedArticle.chapterIds) ? generatedArticle.chapterIds : [] } as const;
  return null;
}
