import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { pageTitle } from "@/lib/site";
import { getTranslations } from "@/lib/i18n/server";
import { CourseDetailHeader } from "@/components/admin/course-detail/course-detail-header";
import { CourseDocumentsClient } from "@/app/(student)/courses/[id]/material/course-documents-client";
import { resolveCourseIdentity } from "@/lib/admin/course-identity";
import { listAdminCourseMaterials } from "@/lib/admin/course-material-preview";
import { getCourseDetailData } from "../../../actions";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string; view?: string }>;
};

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("adminAcademic");
  return { title: pageTitle(t("metadata.pages.documentsTitle")) };
}

export default async function AdminCourseDocumentsPage({ params, searchParams }: Props) {
  try {
    await assertAdmin();
  } catch {
    redirect("/admin");
  }

  const { slug } = await params;
  const { tab, view } = await searchParams;
  const [data, identity] = await Promise.all([
    getCourseDetailData(slug, {
      includeChapters: true,
      includeMaterials: false,
      includeQuizzes: false,
      includeQuestionCount: false,
      includeDemoEligibility: false,
    }),
    resolveCourseIdentity(slug),
  ]);
  if (!data || !identity) notFound();
  const materials = await listAdminCourseMaterials(identity);
  const chapters = data.chapters.map((chapter) => ({
    id: chapter.id,
    title: chapter.title,
    orderIndex: chapter.orderIndex,
    legacyChapterId: chapter.legacyChapterId,
  }));

  return (
    <div className="min-w-0 space-y-(--compact-gap)">
      <CourseDetailHeader title={data.course.title} />
      <Suspense fallback={null}>
        <CourseDocumentsClient
          courseId={identity.primaryId}
          courseSlug={slug}
          courseTitle={data.course.title}
          materials={materials}
          chapters={chapters}
          defaultTab={tab}
          defaultView={view}
          forcePageNavigation
          isAdmin
        />
      </Suspense>
    </div>
  );
}

