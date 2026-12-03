import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findAssessmentLeakKeys, sanitizeQuizPromptUi, serializeStudentQuizAttempt } from "@/lib/assessment-serialization";
import { resolveQuizPromptContent } from "@/lib/quiz/player-state";
import { projectQuizPlayerQuestion } from "@/lib/student/assessment-projection";
import { courseDiktatPdfPath } from "@/lib/student/diktat-pdf";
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
    expect(cleanDocTitle("Bab 10: Teori Kinetik Gas", "Fisika Dasar I", "diktat")).toBe("Teori Kinetik Gas");
    expect(cleanDocTitle("Bab 2 - Slide Kuliah", "Fisika Dasar I", "materi_pdf")).toBe("Slide Kuliah");
  });

  test("strips a course name only at a title boundary", () => {
    expect(cleanDocTitle("Fisika Dasar II: Gelombang", "Fisika Dasar I", "article")).toBe(
      "Fisika Dasar II: Gelombang",
    );
    expect(cleanDocTitle("Fisika Dasar I", "Fisika Dasar I")).toBe("Fisika Dasar I");
    for (const separator of [": ", ", ", " - ", " "]) {
      expect(cleanDocTitle(`FISIKA DASAR I${separator}Gelombang`, "Fisika Dasar I")).toBe("Gelombang");
    }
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

  test("PDF alias URLs preserve explicit and omitted language for inline and download requests", () => {
    const base = "/api/courses/course/diktats/diktat%3Av2/pdf";
    for (const [download, language, expected] of [
      [false, undefined, ""],
      [false, "id", "?language=id"],
      [false, "en", "?language=en"],
      [true, undefined, "?download=1"],
      [true, "id", "?download=1&language=id"],
      [true, "en", "?download=1&language=en"],
    ] as const) {
      expect(courseDiktatPdfPath("course", "diktat:v2", download, language, { preserveExplicitLanguage: true })).toBe(base + expected);
    }
    expect(courseDiktatPdfPath("course", "diktat:v2", true, "id")).toBe(base + "?download=1");
  });

  test("active quiz payloads use the saved prompt UI after the bank changes", () => {
    const bankVisual = { series: [{ label: "Saved curve" }] };
    const bankPromptUi = { version: 1, blocks: [{ id: "curve", type: "graph", spec: bankVisual }] };
    const snapshot = {
      id: "question",
      prompt: "Baca grafik.",
      promptUi: sanitizeQuizPromptUi(bankPromptUi),
      options: ["Naik", "Turun"],
      correct_indices: [0],
      acceptable_answers: ["Naik"],
      explanation: "Rahasia",
      explanationUi: bankPromptUi,
      gradingRubric: { internal: true },
      gamificationProvenance: { objective: "internal" },
      english: { prompt: "Read the graph.", options: ["Rises", "Falls"], explanation: "Hidden" },
    };
    expect(snapshot.promptUi).toEqual(bankPromptUi);
    bankVisual.series[0].label = "Edited curve";

    const attempt = { status: "in_progress", questionsSnapshot: [snapshot] };
    const player = projectQuizPlayerQuestion(snapshot, 1, "id");
    const [active] = serializeStudentQuizAttempt(attempt).questionsSnapshot;
    expect(player.promptUi).toEqual({ version: 1, blocks: [{ id: "curve", type: "graph", spec: { series: [{ label: "Saved curve" }] } }] });
    expect(active.promptUi).toEqual(player.promptUi);
    expect(findAssessmentLeakKeys([player, active])).toEqual([]);
    expect(active).not.toHaveProperty("english");

    expect(projectQuizPlayerQuestion(snapshot, 1, "en")).toMatchObject({
      prompt: "Read the graph.", promptUi: null, options: ["Rises", "Falls"],
    });
    expect(serializeStudentQuizAttempt(attempt, { locale: "en" }).questionsSnapshot[0]).toMatchObject({
      prompt: "Read the graph.", promptUi: null, options: ["Rises", "Falls"],
    });
    expect(projectQuizPlayerQuestion({ ...snapshot, english: { options: ["Rises", "Falls"] } }, 1, "en").promptUi).toEqual(player.promptUi);
    const { promptUi: _promptUi, ...legacy } = snapshot;
    expect(projectQuizPlayerQuestion(legacy, 1, "id")).toMatchObject({ prompt: snapshot.prompt, promptUi: null });
  });

  test("rejects protected fields nested inside an otherwise valid visual", () => {
    const promptUi = { blocks: [{ type: "graph", spec: { series: [{ grading_metadata: { correctIndex: 0 } }] } }] };
    const question = { id: "question", prompt: "Baca grafik.", promptUi, options: ["A", "B"] };
    expect(sanitizeQuizPromptUi(promptUi)).toBeNull();
    expect(projectQuizPlayerQuestion(question, 1, "id").promptUi).toBeNull();
    expect(serializeStudentQuizAttempt({ status: "in_progress", questionsSnapshot: [question] }).questionsSnapshot[0].promptUi).toBeNull();
  });

  test("keeps the Markdown stem alongside a visual-only prompt", () => {
    const visual = { id: "graph", type: "graph", caption: "Grafik kecepatan", spec: {} };
    const spec = { version: 1, blocks: [visual] };
    const prompt = "Berapakah percepatannya?";
    expect(resolveQuizPromptContent(prompt, spec)).toEqual({ markdown: prompt, spec });
    expect(resolveQuizPromptContent(" ", spec)).toEqual({ markdown: null, spec });
    expect(resolveQuizPromptContent(prompt, { blocks: [{ type: "graph" }] })).toEqual({ markdown: prompt, spec: null });
    expect(resolveQuizPromptContent(prompt, null)).toEqual({ markdown: prompt, spec: null });
  });

  test("renders a complete structured stem once", () => {
    const prompt = "Berapakah percepatannya?";
    const spec = {
      version: 1,
      blocks: [
        { id: "stem", type: "markdown", content: prompt },
        { id: "graph", type: "graph", spec: {} },
      ],
    };
    expect(resolveQuizPromptContent(prompt, spec)).toEqual({ markdown: null, spec });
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
