import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { pageTitle } from "@/lib/site";
import { getTranslations } from "@/lib/i18n/server";
import { CourseDetailHeader } from "@/components/admin/course-detail/course-detail-header";
import { CourseSectionNav } from "@/components/admin/course-section-nav";
import { AnalyticsTab } from "@/components/admin/course-detail/analytics-tab";
import { getCourseDetailData } from "../../actions";

type Props = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("adminAcademic");
  return { title: pageTitle(t("metadata.pages.resultsTitle")) };
}

export default async function AdminCourseResultsPage({ params }: Props) {
  try {
    await assertAdmin();
  } catch {
    redirect("/admin");
  }

  const { slug } = await params;
  const data = await getCourseDetailData(slug);
  if (!data) notFound();

  return (
    <div className="min-w-0 space-y-(--compact-gap)">
      <CourseDetailHeader course={data.course} />
      <CourseSectionNav slug={slug} section="pantau" />
      <AnalyticsTab
        courseId={data.course.id}
        courseSlug={slug}
        courseTitle={data.course.title}
        quizzes={data.quizzes as any}
        stats={{
          totalAttempts: data.stats.totalAttempts,
          avgScore: data.stats.avgScore,
          passRate: data.stats.passRate,
        }}
      />
    </div>
  );
}
