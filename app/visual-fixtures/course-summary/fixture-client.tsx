"use client";

import { CourseOverviewTab } from "@/components/admin/course-detail/course-overview-tab";

export function CourseSummaryFixture() {
  return (
    <main className="mx-auto w-full max-w-7xl p-4">
      <CourseOverviewTab
        slug="kalkulus-1"
        stats={{ chapters: 4, materials: 18, questions: 132, quizzes: 9, passRate: 76 }}
        needsReviewTotal={5}
        needsReviewItems={[
          {
            kind: "idea",
            id: "idea-limit",
            title: "Kalkulus · limit-fungsi",
            chapterLabel: "Bab 2 · Limit dan Turunan",
            updatedAt: "2026-12-01T08:00:00.000Z",
          },
          {
            kind: "article",
            id: "article-limit",
            title: "Memahami limit fungsi",
            chapterLabel: "Bab 2 · Limit dan Turunan",
            updatedAt: "2026-12-02T08:00:00.000Z",
          },
          {
            kind: "flashcard",
            id: "set-limit",
            title: "Limit dasar",
            chapterLabel: "Bab 2 · Limit dan Turunan",
            updatedAt: "2026-12-02T09:00:00.000Z",
          },
        ]}
        recentItems={[
          {
            kind: "diktat",
            id: "diktat-limit",
            title: "Diktat Limit dan Kontinuitas",
            chapterLabel: "Bab 2 · Limit dan Turunan",
            updatedAt: "2026-12-03T12:00:00.000Z",
          },
          {
            kind: "idea",
            id: "idea-turunan",
            title: "Kalkulus · turunan-fungsi",
            chapterLabel: "Bab 2 · Limit dan Turunan",
            updatedAt: "2026-12-02T15:00:00.000Z",
          },
          {
            kind: "solution",
            id: "solution-limit",
            title: "Pembahasan limit fungsi rasional",
            chapterLabel: "Bab 2 · Limit dan Turunan",
            updatedAt: "2026-12-02T07:30:00.000Z",
          },
          {
            kind: "article",
            id: "article-fungsi",
            title: "Fungsi dan grafiknya",
            chapterLabel: "Bab 1 · Bilangan dan Fungsi",
            updatedAt: "2026-11-30T08:00:00.000Z",
          },
        ]}
        chapterRows={[
          { id: "bab-1", label: "Bab 1 · Bilangan dan Fungsi", materials: 6 },
          { id: "bab-2", label: "Bab 2 · Limit dan Turunan", materials: 9 },
          { id: "bab-3", label: "Bab 3 · Turunan", materials: 3 },
          { id: "bab-4", label: "Bab 4 · Integral", materials: 0 },
        ]}
      />
    </main>
  );
}
