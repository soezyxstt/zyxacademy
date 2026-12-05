import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { CourseDetailHeader } from "@/components/admin/course-detail/course-detail-header";
import { CourseSectionNav } from "@/components/admin/course-section-nav";
import { CourseReviewWorkspace } from "@/components/admin/course-review-workspace";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { resolveCourseIdentity } from "@/lib/admin/course-identity";
import { loadCourseReview, loadCourseReviewDetail } from "@/lib/admin/course-review";
import {
  parseCourseReviewStatusFilter,
  resolveCourseReviewKind,
} from "@/lib/admin/course-review-shared";
import { pageTitle } from "@/lib/site";
import { getTranslations } from "@/lib/i18n/server";
import { getCourseDetailData } from "../../actions";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    kind?: string;
    tab?: string;
    section?: string;
    status?: string;
    chapter?: string;
    item?: string;
  }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations("adminAcademic");
  const { slug } = await params;
  try {
    const identity = await resolveCourseIdentity(slug);
    if (!identity) {
      return { title: pageTitle(t("metadata.pages.reviewNotFound")) };
    }
    return {
      title: pageTitle(t("metadata.pages.reviewCourseTitle", { course: identity.title })),
      description: t("metadata.pages.reviewDescription", { course: identity.title }),
    };
  } catch {
    return { title: pageTitle(t("metadata.pages.reviewFallbackTitle")) };
  }
}

export default async function AdminCourseReviewPage({ params, searchParams }: Props) {
  try {
    await assertAdmin();
  } catch {
    redirect("/admin");
  }

  const [reviewText, navigationText] = await Promise.all([
    getTranslations("adminAcademic.materials"),
    getTranslations("admin.navigation"),
  ]);
  const { slug } = await params;
  const { kind, tab, section, status, chapter, item } = await searchParams;

  const [courseData, identity] = await Promise.all([
    getCourseDetailData(slug),
    resolveCourseIdentity(slug),
  ]);

  if (!courseData || !identity) {
    notFound();
  }

  const resolvedKind = resolveCourseReviewKind(kind, tab ?? section);
  const [data, detail] = await Promise.all([
    loadCourseReview(identity),
    item ? loadCourseReviewDetail(identity, resolvedKind, item) : Promise.resolve(null),
  ]);

  if (item && !detail) {
    notFound();
  }

  return (
    <div className="min-w-0 space-y-(--compact-gap)">
      <CourseDetailHeader
        course={courseData.course}
        breadcrumbs={[
          { label: navigationText("courses"), href: "/admin/courses" },
          { label: identity.title, href: `/admin/courses/${encodeURIComponent(identity.slug)}` },
          { label: reviewText("reviewTitle") },
        ]}
      />
      <CourseSectionNav slug={slug} section="tulis" />
      <CourseReviewWorkspace
        slug={identity.slug}
        chapters={data.chapters}
        items={data.items}
        needsReviewCounts={data.needsReviewCounts}
        legacyPending={data.legacyPending}
        initialKind={detail?.kind ?? resolvedKind}
        initialStatus={parseCourseReviewStatusFilter(status)}
        initialChapterId={chapter ?? null}
        detail={detail}
      />
    </div>
  );
}
