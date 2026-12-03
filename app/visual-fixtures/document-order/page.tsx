import { NextIntlClientProvider } from "next-intl";
import { notFound } from "next/navigation";
import { CourseDocumentsClient } from "@/app/(student)/courses/[id]/material/course-documents-client";
import { loadMessages } from "@/lib/i18n/catalogs";
import type { CourseMaterial } from "@/lib/student-course-fixtures";

const courseId = "document-order";
const chapters = [
  { id: "chapter-10", title: "Transcendental functions", orderIndex: 10 },
  { id: "chapter-2", title: "Functions and limits", orderIndex: 2, canonicalId: "canonical-2" },
  { id: "chapter-1", title: "Real numbers", orderIndex: 1, legacyChapterId: "legacy-1" },
];

const content = [
  { id: "final", title: "Final exam review", subcategory: "uas", chapterIds: ["chapter-10"] },
  { id: "ten", title: "Chapter 10. Transcendental functions" },
  { id: "two", title: "Chapter 2. Functions and limits", chapterId: "canonical-2" },
  { id: "midterm", title: "Midterm review", subcategory: "uts", chapterIds: ["chapter-1", "chapter-2"] },
  { id: "one", title: "Chapter 1. Real numbers", chapterIds: ["legacy-1"] },
];

const tabs = ["materi", "diktat", "bank_soal", "pdf"] as const;
const materials: CourseMaterial[] = tabs.flatMap((tabGroup) => content.map(({ id, ...fields }) => ({
  ...fields,
  id: `${tabGroup}-${id}`,
  courseId,
  kind: tabGroup === "materi" ? "article" : "pdf",
  tabGroup,
  completed: false,
  href: `/visual-fixtures/document-order?document=${tabGroup}-${id}`,
})));

export default async function DocumentOrderFixture({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; role?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { tab, role } = await searchParams;
  return (
    <NextIntlClientProvider locale="en" messages={await loadMessages("en")} timeZone="UTC">
      <main className="mx-auto w-full max-w-7xl px-4">
        <CourseDocumentsClient
          courseId={courseId}
          materials={materials}
          chapters={chapters}
          defaultTab={tab}
          isAdmin={role === "admin"}
          forcePageNavigation
        />
      </main>
    </NextIntlClientProvider>
  );
}
