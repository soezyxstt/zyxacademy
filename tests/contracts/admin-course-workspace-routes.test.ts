import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

function source(path: string) {
  return readFileSync(path, "utf8");
}

const courseRoot = "app/(admin)/admin/(academic)/courses/[slug]";

describe("admin course workspace routes", () => {
  test("renders the course overview at the root without the former tab client", () => {
    const page = source(`${courseRoot}/page.tsx`);
    expect(page).toContain("<CourseOverviewTab");
    expect(page).not.toContain("<ChaptersTab");
    expect(page).not.toContain("CourseDetailClient");
    expect(page).not.toContain("<Tabs");
    expect(existsSync("components/admin/course-detail/course-detail-client.tsx")).toBe(false);
  });

  test("maps legacy tab queries to direct routes", () => {
    const page = source(`${courseRoot}/page.tsx`);
    expect(page).toContain('materials: "documents"');
    expect(page).toContain('quizzes: "quizzes"');
    expect(page).toContain('questions: "questions"');
    expect(page).toContain('analytics: "results"');
    expect(page).toContain('settings: "settings"');
  });

  test("provides all direct management pages", () => {
    const pages = [
      ["page.tsx", "CourseOverviewTab"],
      ["bab/page.tsx", "ChaptersTab"],
      ["documents/page.tsx", "CourseDocumentsClient"],
      ["quizzes/page.tsx", "QuizzesTab"],
      ["questions/page.tsx", "QuestionsTab"],
      ["flashcards/page.tsx", "FlashcardsTab"],
      ["results/page.tsx", "AnalyticsTab"],
      ["settings/page.tsx", "SettingsTab"],
    ] as const;

    for (const [path, component] of pages) {
      const page = source(`${courseRoot}/${path}`);
      expect(page).toContain("assertAdmin");
      expect(page).toContain(path === "settings/page.tsx" ? "getCourseSettingsData(slug)" : "getCourseDetailData");
      if (path === "settings/page.tsx") expect(page).not.toContain("getCourseDetailData");
      expect(page).toContain("notFound()");
      expect(page).toContain(`<${component}`);
      expect(page).toContain("CourseDetailHeader");
    }
  });

  test("composes the document list inside the course catalog", () => {
    expect(source("app/(student)/courses/[id]/material/course-documents-client.tsx")).toContain("<DocumentListClient");
    expect(source(`${courseRoot}/documents/page.tsx`)).toContain("isAdmin");
  });

  test("keeps quiz create, edit, and insight links course-scoped", () => {
    const quizzes = source("components/admin/course-detail/quizzes-tab.tsx");
    const results = source("components/admin/course-detail/analytics-tab.tsx");
    const createPage = source(`${courseRoot}/quizzes/new/page.tsx`);
    const editPage = source(`${courseRoot}/quizzes/[id]/edit/page.tsx`);

    expect(quizzes).toContain("/analytics/${encodeURIComponent(quiz.id)}");
    expect(results).toContain("/analytics/${encodeURIComponent(quiz.id)}");
    expect(createPage).toContain("/${encodeURIComponent(slug)}/quizzes");
    expect(editPage).toContain("/${encodeURIComponent(slug)}/quizzes");
    expect(editPage).toContain("courseData.quizzes.some");
  });

  test("adds admin-only course-scoped tryout authoring", () => {
    const page = source(`${courseRoot}/tryouts/page.tsx`);
    const policy = source("lib/tutor/tryout-authoring.ts");

    expect(page).toContain("await assertAdmin()");
    expect(page).toContain("getCourseDetailData(slug)");
    expect(page).toContain("<TryoutsClient");
    expect(page).toContain("notFound()");
    expect(page).toContain('eq(exams.courseId, courseId)');
    expect(page).toContain('eq(exams.type, "tryout")');
    expect(page).toContain(".where(selectableTryoutBankCondition(courseIds))");
    expect(policy).toContain("inArray(aiQuestionBank.courseId, courseIds)");
    expect(policy).toContain('eq(aiQuestionBank.reviewStatus, "published")');
  });

  test("adds the tryout route to the admin course navigation titles", () => {
    const sidebar = source("components/admin-sidebar.tsx");
    const mobileNavbar = source("components/navigation/route-title-model.ts");

    expect(sidebar).toContain('child("tryouts")');
    expect(mobileNavbar).toContain('if (subpath.startsWith("/tryouts")) return roleTitle("admin", "tryouts", "Tryouts");');
  });

  test("publishes essay attachments through the existing tryout answer flow", () => {
    const importAction = source("app/actions/tutor-management.ts");
    const snapshot = source("lib/tutor/tryout-bank-snapshot.ts");
    const answerForm = [
      "components/course/tryout-form.tsx",
      "features/student-assessment/ui/shared/tryout-form-parts.tsx",
    ]
      .map((path) => source(path))
      .join("\n");

    expect(importAction).toContain("buildTryoutBankSnapshot(exam.courseId, row)");
    expect(snapshot).toContain('acceptsFile: row.questionType === "essay"');
    expect(answerForm).toContain('placeholder={t("tryout.essayPlaceholder")}');
    expect(answerForm).toContain('accept=".pdf,.png,.jpg,.jpeg,.webp"');
    expect(JSON.parse(source("messages/id/studentCourse.json")).tryout.essayPlaceholder).toBe("Tuliskan penjelasan, langkah matematika, atau esai Anda di sini...");
  });
});
