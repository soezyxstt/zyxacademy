"use client";

import type { DemoSummary } from "./demo-shell";
import type { DemoCatalogue } from "@/lib/demo/catalogue";
import { StudentCourseOverviewView } from "@/components/course/student-course-overview-view";
import { CoursePrimaryActions } from "@/components/course/course-primary-actions";
import { CourseAttentionStrip } from "@/components/course/course-attention-strip";
import { ChapterOutlineList } from "@/components/course/chapter-outline-list";
import { useStudentExperience } from "@/components/student-experience-provider";
import { useTranslations } from "@/lib/i18n/client";
import { demoChapterOutline } from "@/lib/demo/chapter-outline";
import { demoProgress } from "@/lib/demo/progress-overlay";
import { useDemoSession } from "./demo-session";

export function DemoCourseOverview({ experience: { content, snapshot }, catalogue }: { experience: DemoSummary; catalogue: DemoCatalogue }) {
  const copy = useTranslations("marketing.demo.controls");
  const { overlay } = useDemoSession();
  const { href, route } = useStudentExperience();
  const t = useTranslations("studentCourse");
  const progress = demoProgress(snapshot, overlay);
  const base = `/courses/${snapshot.courseId}`;
  const destination = (path: string) => href?.(path) ?? path;
  const article = content.article;
  const firstChapter = catalogue.chapters[0];
  const outlineCatalogue = article && firstChapter && !catalogue.materials.some(item => item.id === article.id)
    ? { ...catalogue, materials: [...catalogue.materials, { id: article.id, title: article.title, chapterId: firstChapter.id, kind: "article" as const }] }
    : catalogue;
  const chapters = demoChapterOutline({ courseId: snapshot.courseId, catalogue: outlineCatalogue, articleId: article?.id ?? "",
    overlay, articleHref: article ? destination(`${base}/material/${article.id}`) : destination(`${base}/material`), partialPercent: snapshot.inProgressDocuments[0]?.completionPercent ?? 0,
    progressLabel: percent => t("course.chapterOutline.percentRead", { percent }),
  });
  return <StudentCourseOverviewView href={href} course={content.course} hasFullContentAccess
    highlights={<>
      <CoursePrimaryActions className="mb-6"
        reading={{ tag: copy("readingTag"), title: article?.title ?? snapshot.inProgressDocuments[0]?.title ?? catalogue.chapters[0]?.title ?? content.course.title, meta: copy("completed", { percent: snapshot.inProgressDocuments[0]?.completionPercent ?? 0 }), actionLabel: "", href: destination(`${base}/material`) }}
        quiz={{ tag: copy("quizTag"), title: snapshot.availableAssessments[0]?.title ?? "", meta: copy("availableQuizzes", { count: snapshot.availableAssessments.filter(item => item.type === "quiz").length }), actionLabel: "", href: destination(`${base}/quiz`) }}
        schedule={{ tag: copy("scheduleTag"), title: t("course.actions.tutorial"), meta: copy("availableSchedule"), actionLabel: t("course.actions.tutorial"), href: destination(`/dashboard/schedule?course=${snapshot.courseId}`) }}
      />
      <CourseAttentionStrip className="mb-6" attention={{ items: [{ kind: "flashcard", label: copy("dueFlashcards", { count: progress.dueCount }), actionLabel: copy("reviewNow"), href: route("flashcards") }] }} />
    </>}
    chapterOutline={<ChapterOutlineList chapters={chapters} />}
  />;
}
