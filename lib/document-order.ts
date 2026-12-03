import type { CourseMaterial } from "@/lib/student-course-fixtures";

type DocumentOrderFields = Pick<CourseMaterial, "kind" | "source">;
type DocumentPlacementFields = Pick<CourseMaterial, "title" | "chapterId" | "chapterIds">;

export type DocumentChapter = {
  id: string;
  title: string;
  orderIndex: number;
  canonicalId?: string | null;
  legacyChapterId?: string | null;
};

const examOrder = { uts: 1, uas: 2, up: 3 };

export function isSoalMaterial(material: CourseMaterial): boolean {
  if (material.kind === "quiz" || material.kind === "tryout") return true;
  if (material.docCategory === "soal" || material.docCategory === "solusi") return true;
  if (material.tabGroup === "bank_soal") return true;
  const subcategory = material.subcategory?.trim().toLowerCase();
  if (subcategory && ["kuis", "kbf", "tutorial", "tryout", "scl"].includes(subcategory)) return true;
  return /\b(soal|latihan|pembahasan|kuis|uts|uas|scl)\b/i.test(material.title);
}

/** Recognize exam reviews even when they also cover numbered chapters. */
export function getDocumentExam(material: CourseMaterial): keyof typeof examOrder | null {
  const subcategory = material.subcategory?.trim().toLowerCase();
  if (subcategory === "uts" || subcategory === "uas" || subcategory === "up") return subcategory;
  if (/\b(uts|ujian tengah semester|midterm review)\b/i.test(material.title)) return "uts";
  if (/\b(uas|ujian akhir semester|final exam review)\b/i.test(material.title)) return "uas";
  if (/\bup\b/i.test(material.title) && isSoalMaterial(material)) return "up";
  return null;
}

export function createDocumentChapterResolver(chapters: readonly DocumentChapter[]) {
  const byId = new Map<string, DocumentChapter>();
  const byOrder = new Map<number, DocumentChapter>();
  for (const chapter of chapters) {
    if (chapter.canonicalId) byId.set(chapter.canonicalId, chapter);
    if (chapter.legacyChapterId) byId.set(chapter.legacyChapterId, chapter);
    if (!byOrder.has(chapter.orderIndex)) byOrder.set(chapter.orderIndex, chapter);
  }
  for (const chapter of chapters) byId.set(chapter.id, chapter);

  return (material: DocumentPlacementFields): { chapter?: DocumentChapter; orderIndex?: number } => {
    const ids = Array.isArray(material.chapterIds) ? material.chapterIds : [];
    let earliest: DocumentChapter | undefined;
    for (const id of ids) {
      const chapter = byId.get(id);
      if (chapter && (!earliest || chapter.orderIndex < earliest.orderIndex)) earliest = chapter;
    }
    if (!earliest && material.chapterId) earliest = byId.get(material.chapterId);
    if (earliest) return { chapter: earliest, orderIndex: earliest.orderIndex };

    const match = material.title.match(/\b(?:bab|chapter)\s*(\d+)\b/i);
    if (!match) return {};
    const orderIndex = Number(match[1]);
    return { chapter: byOrder.get(orderIndex), orderIndex };
  };
}

/** Order flat lists by chapter, exam, then unassigned. Keep authored priority within each group. */
export function sortDocumentsByChapter<T extends CourseMaterial>(
  documents: readonly T[],
  chapters: readonly DocumentChapter[],
): T[] {
  const resolveChapter = createDocumentChapterResolver(chapters);
  return prioritizeAuthoredDocuments(documents)
    .map((document) => {
      const exam = getDocumentExam(document);
      const orderIndex = exam ? undefined : resolveChapter(document).orderIndex;
      return {
        document,
        group: exam ? examOrder[exam] : orderIndex === undefined ? 4 : 0,
        orderIndex: orderIndex ?? 0,
      };
    })
    .sort((a, b) => a.group - b.group || a.orderIndex - b.orderIndex)
    .map(({ document }) => document);
}

/**
 * Pin authored learning content before uploaded documents, while preserving
 * the caller's ordering within each group (for example exam year in All).
 */
export function prioritizeAuthoredDocuments<T extends DocumentOrderFields>(documents: readonly T[]): T[] {
  const authored: T[] = [];
  const other: T[] = [];

  for (const document of documents) {
    if (
      document.kind === "article" ||
      document.source === "canonical-article" ||
      document.source === "canonical-diktat" ||
      document.source === "legacy-diktat"
    ) {
      authored.push(document);
    } else {
      other.push(document);
    }
  }

  return [...authored, ...other];
}
