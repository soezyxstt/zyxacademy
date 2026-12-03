import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  cleanDocTitle,
  getMaterialHierarchyTier,
} from "@/lib/student/material-hierarchy";
import type { CourseMaterial } from "@/lib/student-course-fixtures";

describe("student bilingual QA regressions", () => {
  test("classifies canonical diktats as diktat even when kind is article for interactive web reading", () => {
    const canonicalDiktat: CourseMaterial = {
      id: "diktat-fi1101-bab10:v10",
      courseId: "fi1101",
      title: "Teori Kinetik Gas",
      kind: "article",
      docCategory: "diktat",
      tabGroup: "diktat",
      source: "canonical-diktat",
      completed: false,
      isPastYear: false,
      isPreview: false,
    };
    const canonicalArticle: CourseMaterial = {
      id: "article-fi1101-bab10:v10",
      courseId: "fi1101",
      title: "Bab 10: Teori Kinetik Gas",
      kind: "article",
      docCategory: "materi",
      tabGroup: "materi",
      completed: false,
      isPastYear: false,
      isPreview: false,
    };
    const legacyDiktatPdf: CourseMaterial = {
      id: "legacy-diktat-1",
      courseId: "fi1101",
      title: "Diktat Lama",
      kind: "pdf",
      docCategory: "diktat",
      completed: false,
      isPastYear: false,
      isPreview: true,
    };

    expect(getMaterialHierarchyTier(canonicalDiktat)).toBe("diktat");
    expect(getMaterialHierarchyTier(canonicalArticle)).toBe("article");
    expect(getMaterialHierarchyTier(legacyDiktatPdf)).toBe("diktat");
  });

  test("preserves Bab X: chapter prefix on articles for ID/EN parity while stripping course prefix", () => {
    expect(cleanDocTitle("Bab 10: Teori Kinetik Gas", "Fisika Dasar I", "article")).toBe(
      "Bab 10: Teori Kinetik Gas",
    );
    expect(cleanDocTitle("Chapter 10: Kinetic Theory of Gases", "Fisika Dasar I", "article")).toBe(
      "Chapter 10: Kinetic Theory of Gases",
    );
    expect(
      cleanDocTitle("Fisika Dasar I: Bab 10: Teori Kinetik Gas", "Fisika Dasar I", "article"),
    ).toBe("Bab 10: Teori Kinetik Gas");
    expect(cleanDocTitle("Teori Kinetik Gas", "Fisika Dasar I", "diktat")).toBe("Teori Kinetik Gas");
    expect(cleanDocTitle("Bab 2 - Slide Kuliah", "Fisika Dasar I", "materi_pdf")).toBe("Slide Kuliah");
  });

  test("avoids jsonb ? operator ambiguity and uses explicit text cast in English diktat PDF lookup", () => {
    const source = readFileSync(
      join(process.cwd(), "lib/student/diktat-english-pdf.ts"),
      "utf8",
    );
    expect(source).not.toContain("? 'productV4PdfEvidence'");
    expect(source).toContain("-> 'productV4PdfEvidence') is not null");
    expect(source).toContain("::text");
  });

  test("diktat PDF route honors implicit English app locale when language query is omitted", () => {
    const source = readFileSync(
      join(process.cwd(), "app/api/courses/[id]/diktats/[diktatId]/pdf/route.ts"),
      "utf8",
    );
    expect(source).toContain("getAppLocale");
    expect(source).toContain("implicitEnglish");
    expect(source).toContain("courseDiktatPdfPath(courseId, target, download, explicitLanguage ?? \"id\")");
  });

  test("classic quiz active player enriches and renders AssessmentUiRenderer for promptUi", () => {
    const pageSource = readFileSync(
      join(process.cwd(), "app/(student)/courses/[id]/quiz/[quizId]/page.tsx"),
      "utf8",
    );
    const partsSource = readFileSync(
      join(process.cwd(), "features/student-assessment/ui/shared/quiz-player-parts.tsx"),
      "utf8",
    );
    expect(pageSource).toContain("activePromptUiById");
    expect(pageSource).toContain("promptUi: aiQuestionBank.promptUi");
    expect(partsSource).toContain("AssessmentUiRenderer");
    expect(partsSource).toContain("q.promptUi");
  });

  test("learning message bundles define localized readingMinutes in both Indonesian and English", () => {
    const idMessages = JSON.parse(
      readFileSync(join(process.cwd(), "messages/id/learning.json"), "utf8"),
    ) as { documents?: { readingMinutes?: string } };
    const enMessages = JSON.parse(
      readFileSync(join(process.cwd(), "messages/en/learning.json"), "utf8"),
    ) as { documents?: { readingMinutes?: string } };
    expect(idMessages.documents?.readingMinutes).toBe("{count} menit baca");
    expect(enMessages.documents?.readingMinutes).toBe("{count} min read");
  });
});
