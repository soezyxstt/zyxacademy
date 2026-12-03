import { describe, expect, test } from "bun:test";
import { createDocumentChapterResolver, prioritizeAuthoredDocuments, sortDocumentsByChapter } from "@/lib/document-order";
import type { CourseMaterial } from "@/lib/student-course-fixtures";

describe("document display ordering", () => {
  const material = (id: string, fields: Partial<CourseMaterial> = {}): CourseMaterial => ({
    id,
    title: id,
    courseId: "course",
    kind: "pdf",
    completed: false,
    ...fields,
  });

  test("pins authored articles and diktats before uploaded PDFs, including uploads tagged diktat", () => {
    const uploaded = material("uploaded", { year: 2026 });
    const archivedExam = material("archived", { docCategory: "soal", subcategory: "uts", year: 2025 });
    const uploadedDiktat = material("upload-diktat", { docCategory: "diktat" });
    const diktat = material("diktat", { docCategory: "diktat", source: "canonical-diktat", subcategory: "uts" });
    const article = material("article", { kind: "article", source: "canonical-article", subcategory: "uts", locked: true });
    const legacyDiktat = material("legacy", { docCategory: "diktat", source: "legacy-diktat" });
    const input = [uploaded, article, archivedExam, uploadedDiktat, diktat, legacyDiktat];
    const result = prioritizeAuthoredDocuments(input);

    expect(result.map(({ id }) => id)).toEqual(["article", "diktat", "legacy", "uploaded", "archived", "upload-diktat"]);
    expect(result[0]).toBe(article);
    expect(result[0]?.locked).toBe(true);
    expect(input[0]).toBe(uploaded);
  });

  test("leaves the order of categories without authored content unchanged", () => {
    const input = [material("quiz", { kind: "quiz" }), material("pdf-new", { year: 2025 }), material("pdf-old", { year: 2024 })];
    expect(prioritizeAuthoredDocuments(input)).toEqual(input);
    expect(prioritizeAuthoredDocuments([])).toEqual([]);
  });

  const chapters = [
    { id: "ch10", title: "Ten", orderIndex: 10 },
    { id: "ch2", title: "Two", orderIndex: 2, canonicalId: "canonical2" },
    { id: "ch1", title: "One", orderIndex: 1, legacyChapterId: "legacy1" },
  ];

  test("sorts numeric chapters before UTS, UAS, UP, and general resources", () => {
    const input = [
      material("general", { kind: "article" }),
      material("final", { title: "Final exam review", chapterId: "ch1", kind: "article" }),
      material("chapter-ten", { title: "Chapter 10. Ten", kind: "article" }),
      material("chapter-two", { title: "Bab 2: Two", chapterIds: ["missing"] }),
      material("midterm", { title: "Review", subcategory: "UTS", chapterIds: ["ch1", "ch2"] }),
      material("chapter-one", { title: "Chapter 10: Earlier in the outline", chapterId: "legacy1" }),
      material("remedial", { title: "Soal UP", chapterId: "ch1" }),
    ];

    expect(sortDocumentsByChapter(input, chapters).map(({ id }) => id)).toEqual([
      "chapter-one", "chapter-two", "chapter-ten", "midterm", "final", "remedial", "general",
    ]);
    expect(input[0]?.id).toBe("general");
  });

  test("uses the earliest linked chapter and keeps existing priority within it", () => {
    const later = material("later", { chapterId: "ch10", kind: "article" });
    const firstPdf = material("first-pdf", { chapterIds: ["ch10", "canonical2"] });
    const secondPdf = material("second-pdf", { chapterId: "ch2" });
    const authored = material("authored", { chapterId: "ch2", kind: "article", locked: true });
    const input = [later, firstPdf, secondPdf, authored];

    expect(createDocumentChapterResolver(chapters)(firstPdf).chapter?.id).toBe("ch2");
    expect(sortDocumentsByChapter(input, chapters)).toEqual([authored, firstPdf, secondPdf, later]);
  });
});
