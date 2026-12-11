import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { findAssessmentLeakKeys } from "@/lib/assessment-serialization";
import { projectQuizPlayerQuestion } from "@/lib/student/assessment-projection";

const source = (path: string) => readFileSync(path, "utf8");

describe("student course access surface contract", () => {
  test("requires an authenticated session on every standard course entry point", () => {
    const overview = source("app/(student)/courses/[id]/(index)/page.tsx");
    const materialList = source("app/(student)/courses/[id]/material/(index)/page.tsx");
    const materialDetail = source("app/(student)/courses/[id]/material/[materialId]/page.tsx");
    const quizList = source("app/(student)/courses/[id]/quiz/(index)/page.tsx");
    const flashcards = source("app/(student)/courses/[id]/flashcard/page.tsx");

    expect(overview).toContain("redirect(`/sign-in?next=${encodeURIComponent(`/courses/${id}`)}`)");
    expect(materialList).toContain("redirect(`/sign-in?next=${encodeURIComponent(`/courses/${id}/material`)}`)");
    expect(materialDetail).toContain("redirect(`/sign-in?next=${encodeURIComponent(`/courses/${id}/material/${materialId}`)}`)");
    expect(materialDetail).toContain("accessTier={access?.tier}");
    expect(source("components/course/material-viewer.tsx")).toContain('accessTier !== "free" && ragEnabled');
    expect(quizList).toContain("redirect(`/sign-in?next=${encodeURIComponent(`/courses/${id}/quiz`)}`)");
    expect(flashcards).toContain("redirect(`/sign-in?next=${encodeURIComponent(`/courses/${id}/flashcard`)}`)");
  });

  test("keeps legacy and canonical Diktat PDFs course-bound", () => {
    const utils = source("lib/course-utils.ts");
    const list = source("app/(student)/courses/[id]/material/(index)/page.tsx");
    const detail = source("app/(student)/courses/[id]/material/[materialId]/page.tsx");
    const route = source("app/api/courses/[id]/diktats/[diktatId]/pdf/route.ts");
    const pdfPath = source("lib/student/diktat-pdf.ts");

    expect(utils).toContain('eq(diktats.status, "ready")');
    expect(utils).toContain("/api/courses/${encodeURIComponent(courseId)}/diktats/${encodeURIComponent(d.id)}/pdf");
    expect(utils).not.toContain("storage.getUrl(d.fileUrl)");
    const listReadModel = source("lib/student/course-material-list.ts");
    expect(list).toContain('import { loadCourseMaterialData } from "@/lib/student/course-material-list"');
    expect(listReadModel).toContain('eq(diktats.status, "ready")');
    expect(listReadModel).toContain("courseDiktatPdfPath(id, d.id, canDownloadDiktat)");
    expect(listReadModel).toContain('courseDiktatPdfPath(id, diktat.id, canDownloadDiktat, diktat.englishPdf ? "en" : "id")');
    expect(pdfPath).toContain("/api/courses/${encodeURIComponent(courseId)}/diktats/${encodeURIComponent(diktatId)}/pdf");
    expect(detail).toContain('eq(diktats.status, "ready")');
    expect(route).toContain('eq(diktats.status, "ready")');
    expect(route).toContain('eq(diktats.courseId, compatibilityCourseId)');
    expect(route).toContain('eq(diktatMateri.mataKuliahId, course.canonicalId)');
  });

  test("uses the same server-approved Free quiz IDs at the client boundary", () => {
    const list = source("app/(student)/courses/[id]/quiz/(index)/page.tsx");
    const client = source("app/(student)/courses/[id]/quiz/quiz-list-client.tsx");
    const detail = source("app/(student)/courses/[id]/quiz/[quizId]/(index)/page.tsx");

    expect(list).toContain("getStudentVisibleCourseQuizzes(id, studentId)");
    expect(list).toContain("freeEligibleTemplateIds");
    expect(client).toContain("freeEligibleTemplateIds");
    expect(client).toContain("freeEligibleIds.has(template.id)");
    expect(detail).toContain("canAccessStudentQuizTemplate(access, template)");
    expect(source("lib/quiz/student-access.ts")).toContain("isFreeQuizTemplate(template, access.freeChapterIds)");
    const scope = source("lib/quiz/question-scope.ts");
    expect(detail).toContain("freeQuizQuestionScope(access, template.selectionRules)");
    expect(source("app/api/quiz/attempts/route.ts")).toContain("freeQuizQuestionScope(access, template.selectionRules)");
    expect(scope).toContain("access.hasFullContentAccess ? access.scopedChapterIds : access.freeChapterIds");
    expect(scope).toContain('eq(aiQuestionBank.isStale, false)');
    expect(scope).toContain("soal.status} = 'published'");
    expect(scope).toContain("bab.status} = 'active'");
    expect(scope).toContain("knowledgeObjects.status} = 'active'");
    expect(scope).toContain("chapters.status} = 'published'");
  });

  test("binds quiz draft and attempt access to the central course policy", () => {
    const page = source("app/(student)/courses/[id]/quiz/[quizId]/(index)/page.tsx");
    const route = source("app/api/quiz/attempts/route.ts");

    expect(page).toContain("resolveCourseAccess");
    expect(page).toContain('courseId: course.canonicalId ?? course.id');
    expect(page).toContain('const isStaff = access.tier === "staff"');
    expect(page).not.toContain("hasAnyPeran");
    expect(page).not.toContain('role === "admin"');
    expect(page).not.toContain('role === "teacher"');
    expect(route).toContain("const isStaff = access.tier === 'staff'");
    expect(route).not.toContain("hasAnyPeran");
    expect(route).not.toContain("role === 'admin'");
    expect(route).not.toContain("role === 'teacher'");
  });

  test("does not serialize answer keys into an active quiz player", () => {
    const page = source("app/(student)/courses/[id]/quiz/[quizId]/(index)/page.tsx");
    const activeBlock = page.slice(page.indexOf("if (targetAttempt?.status === \"in_progress\")"), page.indexOf("// Unified State"));
    expect(activeBlock).toContain("const questions = records(targetAttemptSnapshot!.questionsSnapshot)");
    expect(activeBlock).toContain("questions: questions.map((raw, idx) => projectQuizPlayerQuestion(raw, idx + 1, locale))");
    expect(activeBlock).not.toContain("aiQuestionBank");

    const promptUi = { version: 1, blocks: [{ id: "visual", type: "graph", spec: { title: "Grafik" } }] };
    const payload = JSON.parse(JSON.stringify(projectQuizPlayerQuestion({
      id: "q1",
      question_type: "multiple_choice",
      prompt: "Baca grafik.",
      promptUi,
      options: [{ text: "A", isCorrect: true }, { text: "B", isCorrect: false }],
      correct_indices: [0],
      correctIndex: 0,
      acceptable_answers: ["A"],
      explanation: "Pembahasan",
      explanationUi: { blocks: [{ type: "markdown", content: "Pembahasan" }] },
      gradingRubric: { answer: "A" },
      gradedCorrect: true,
    }, 1, "id")));
    expect(payload).toEqual({
      id: "q1", order: 1, type: "multiple_choice", prompt: "Baca grafik.", promptUi, options: ["A", "B"],
      origin: "zyx_original", sourceEventName: null, sourceReferenceId: null,
    });
    expect(findAssessmentLeakKeys(payload)).toEqual([]);
  });
});
