import type { CourseMaterial } from "@/lib/student-course-fixtures";

type DocumentOrderFields = Pick<CourseMaterial, "kind" | "source">;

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
