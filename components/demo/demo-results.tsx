"use client";

import { useTranslations } from "@/lib/i18n/client";
import { useStudentExperience } from "@/components/student-experience-provider";
import { useDemoQuizHistory } from "./use-demo-quiz-history";
import { History } from "lucide-react";
import type { DemoSummary } from "./demo-shell";
import { CoursePageShell } from "@/components/course/course-page-shell";
import { StudentCourseResultsList, type StudentResultRow } from "@/components/course/student-course-results-list";
import { TranslatedText } from "@/components/i18n/translated-text";

export function DemoResults({ experience: { content, snapshot } }: { experience: DemoSummary }) {
  const t = useTranslations("marketing.demo.controls");
  const experience = useStudentExperience();
  const attempts = useDemoQuizHistory(snapshot);
  const rows: StudentResultRow[] = attempts.map(attempt => ({ id: attempt.id, examTitle: t("resultTitle", { chapter: content.course.chapterTitle }), examType: "quiz", status: attempt.status, score: attempt.score, submittedAt: attempt.submittedAt.toISOString() }));
  if (experience.overlay?.events.some(event => event.id === "fictional-tryout-complete")) rows.unshift({ id: "fictional-local-tryout", examTitle: t("practiceTryout"), examType: "tryout", status: "pending_review", score: null, submittedAt: snapshot.asOf });
  return <CoursePageShell title={<TranslatedText namespace="learning" messageKey="results.title" values={{ course: content.course.title }} />} icon={History}>
    <StudentCourseResultsList href={experience.href} id={snapshot.courseId} allSubmissions={rows} />
  </CoursePageShell>;
}
