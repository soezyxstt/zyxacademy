import { describe, expect, test } from "bun:test";
import { prioritizeAuthoredDocuments } from "@/lib/document-order";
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
});
