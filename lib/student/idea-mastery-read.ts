import { and, asc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { bab, concepts, conceptLocalizations, ide, pemahamanIde, relasiIde } from "@/db/schema";
import { resolveStudentCourse } from "@/lib/student/course-catalog";
import { indexMasteryTopics } from "@/lib/student/mastery-topic-labels";
import type { Locale } from "@/lib/i18n/locale";
import { studyText } from "@/lib/study/presentation";

export type StudentMasteryConcept = {
  conceptName: string;
  conceptSlug: string | null;
  masteryScore: number | null;
  confidence: number | null;
  trend: "improving" | "stable" | "declining" | null;
  blockedBy: string[];
};

export type StudentMasteryGroup = {
  chapter: { id: string; title: string; orderIndex: number };
  concepts: StudentMasteryConcept[];
};

export type StudentIdeaMasteryReadModel = {
  groups: StudentMasteryGroup[];
};

export async function getStudentIdeaMasteryReadModel(
  studentId: string,
  courseId: string,
  locale: Locale,
): Promise<StudentIdeaMasteryReadModel | null> {
  const course = await resolveStudentCourse(courseId);
  if (!course?.canonicalId) return null;

  const fallbackNames = alias(conceptLocalizations, "fallback_names");
  const [rows, relations] = await Promise.all([
    db
      .select({
        id: ide.id,
        chapterId: ide.babId,
        statement: ide.canonicalStatement,
        translations: ide.translations,
        fallbackName: fallbackNames.displayName,
        conceptDisplayName: conceptLocalizations.displayName,
        conceptSlug: concepts.canonicalSlug,
        score: pemahamanIde.skor,
        confidence: pemahamanIde.keyakinan,
        chapterTitle: bab.title,
        chapterTranslations: bab.translations,
        chapterOrder: bab.orderIndex,
      })
      .from(ide)
      .innerJoin(bab, eq(ide.babId, bab.id))
      .leftJoin(concepts, eq(ide.conceptId, concepts.id))
      .leftJoin(
        conceptLocalizations,
        and(eq(conceptLocalizations.conceptId, concepts.id), eq(conceptLocalizations.lang, locale))
      )
      .leftJoin(fallbackNames, and(eq(fallbackNames.conceptId, concepts.id), eq(fallbackNames.lang, locale === "id" ? "en" : "id")))
      .leftJoin(
        pemahamanIde,
        and(eq(pemahamanIde.ideId, ide.id), eq(pemahamanIde.penggunaId, studentId)),
      )
      .where(
        and(
          eq(ide.mataKuliahId, course.canonicalId),
          eq(ide.status, "published"),
          eq(bab.status, "active"),
        ),
      )
      .orderBy(asc(bab.orderIndex), asc(ide.code)),
    db
      .select({ sourceIdeaId: relasiIde.sourceIdeaId, targetIdeaId: relasiIde.targetIdeaId })
      .from(relasiIde)
      .innerJoin(ide, eq(relasiIde.sourceIdeaId, ide.id))
      .where(
        and(
          eq(ide.mataKuliahId, course.canonicalId),
          eq(ide.status, "published"),
          eq(relasiIde.status, "active"),
          eq(relasiIde.relationType, "prerequisite"),
        ),
      ),
  ]);

  if (rows.length === 0) return null;

  const byId = indexMasteryTopics(rows.map(({ translations, chapterTranslations, ...row }) => ({
    ...row,
    statement: studyText(locale, row.statement, translations, "canonicalStatement"),
    chapterTitle: studyText(locale, row.chapterTitle, chapterTranslations, "title"),
  })));
  const prerequisites = new Map<string, string[]>();
  for (const relation of relations) {
    const source = byId.get(relation.sourceIdeaId);
    const target = byId.get(relation.targetIdeaId);
    if (!source || !target) continue;
    if (source.score !== null && source.score < 40) {
      const current = prerequisites.get(target.id) ?? [];
      current.push(source.conceptName);
      prerequisites.set(target.id, current);
    }
  }

  const groupMap = new Map<string, StudentMasteryGroup>();
  for (const row of byId.values()) {
    let group = groupMap.get(row.chapterId);
    if (!group) {
      group = {
        chapter: {
          id: row.chapterId,
          title: row.chapterTitle,
          orderIndex: row.chapterOrder,
        },
        concepts: [],
      };
      groupMap.set(row.chapterId, group);
    }
    group.concepts.push({
      conceptName: row.conceptName,
      conceptSlug: row.conceptSlug,
      masteryScore: row.score,
      confidence: row.confidence,
      trend: null,
      blockedBy: prerequisites.get(row.id) ?? [],
    });
  }

  return { groups: [...groupMap.values()] };
}
