import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { pageTitle } from "@/lib/site";
import { getTranslations } from "@/lib/i18n/server";
import { CourseDetailHeader } from "@/components/admin/course-detail/course-detail-header";
import { QuizzesTab } from "@/components/admin/course-detail/quizzes-tab";
import { getCourseDetailData } from "../../../actions";

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("adminAcademic");
  return { title: pageTitle(t("metadata.pages.quizzesTitle")) };
}

export default async function AdminCourseQuizzesPage({ params }: Props) {
  try {
    await assertAdmin();
  } catch {
    redirect("/admin");
  }

  const { slug } = await params;
  const data = await getCourseDetailData(slug, {
    includeChapters: true,
    includeMaterials: false,
    includeQuizzes: true,
    includeQuestionCount: false,
    includeDemoEligibility: false,
  });
  if (!data) notFound();

  return (
    <div className="min-w-0 space-y-(--compact-gap)">
      <CourseDetailHeader title={data.course.title} />
      <QuizzesTab
        courseId={data.course.id}
        courseSlug={slug}
        courseTitle={data.course.title}
        chapters={data.chapters}
        initialQuizzes={data.quizzes as any}
      />
    </div>
  );
}
