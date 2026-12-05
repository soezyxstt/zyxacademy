import type { CourseMaterial } from "@/lib/student-course-fixtures";

export type MaterialHierarchyTier =
  | "solution_collection"
  | "article"
  | "diktat"
  | "materi_pdf"
  | "soal_pdf";

/** Determines if a material is a question, quiz, tryout, or assessment asset. */
export function isSoalMaterial(material: CourseMaterial): boolean {
  if (material.kind === "quiz" || material.kind === "tryout") return true;
  if (material.docCategory === "soal" || material.docCategory === "solusi") return true;
  if (material.tabGroup === "bank_soal") return true;
  const sub = material.subcategory?.toLowerCase().trim();
  if (sub && ["kuis", "kbf", "tutorial", "tryout", "scl"].includes(sub)) return true;
  if (/\b(soal|latihan|pembahasan|kuis|uts|uas|scl)\b/i.test(material.title)) return true;
  return false;
}

export function getMaterialHierarchyTier(material: CourseMaterial): MaterialHierarchyTier {
  if (material.kind === "solution_collection") return "solution_collection";
  // 1. Diktat: Canonical diktat or diktat review document (check before article
  // because canonical diktats use kind="article" for interactive web reading).
  if (
    material.docCategory === "diktat" ||
    material.source === "canonical-diktat" ||
    (material as { kind?: string }).kind === "diktat"
  ) {
    return "diktat";
  }

  // 2. Artikel: Structured / canonical article, or written interactive reading
  if (
    material.kind === "article" ||
    material.source === "canonical-article" ||
    (material.docCategory === "materi" && material.kind !== "pdf")
  ) {
    return "article";
  }

  // 4. Soal PDF: Problem sheets, quizzes, exam papers, SCL, latihan soal, solusi
  if (isSoalMaterial(material)) {
    return "soal_pdf";
  }

  // 3. Materi PDF: Lecture slides, notes, textbook chapters, or generic PDF reading
  return "materi_pdf";
}

export function cleanDocTitle(title: string, courseTitle?: string, tier?: MaterialHierarchyTier) {
  let cleaned = title.trim();
  if (courseTitle && cleaned.toLowerCase().startsWith(courseTitle.toLowerCase())) {
    const rest = cleaned.slice(courseTitle.length);
    if (/^(?:[\s:,-]|$)/.test(rest)) {
      cleaned = rest.replace(/^[\s:,-]+/, "").trim();
    }
  }
  // Keep authored chapter prefixes ("Bab X: ..." / "Chapter X: ...") on articles for ID/EN parity.
  if (tier !== "article") {
    cleaned = cleaned.replace(/^Bab\s+\d+[:\s,-]+/i, "").trim();
  }
  return cleaned || title;
}
