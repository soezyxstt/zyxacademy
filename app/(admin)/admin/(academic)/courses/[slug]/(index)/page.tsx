import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { pageTitle } from "@/lib/site";
import { getAppLocale, getTranslations } from "@/lib/i18n/server";
import { assertAdmin } from "@/lib/auth/admin-guards-server";
import { getCourseDetailData } from "../../actions";
import { getCourseTitleOnly } from "../metadata";
import { CourseDetailHeader } from "@/components/admin/course-detail/course-detail-header";
import { CourseOverviewTab } from "@/components/admin/course-detail/course-overview-tab";
import { resolveCourseIdentity } from "@/lib/admin/course-identity";
import { loadCourseReview } from "@/lib/admin/course-review";
import { courseReviewStatusBucket } from "@/lib/admin/course-review-shared";
import { listAdminCourseMaterials } from "@/lib/admin/course-material-preview";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ tab?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations("adminAcademic");
  const { slug } = await params;
  try {
    const course = await getCourseTitleOnly(slug);
    if (!course) {
      return { title: pageTitle(t("metadata.pages.courseNotFound")) };
    }
    return {
      title: pageTitle(t("metadata.pages.manageCourseTitle", { course: course.title })),
      description: t("metadata.pages.manageCourseDescription", { course: course.title }),
    };
  } catch {
    return { title: pageTitle(t("metadata.pages.manageCourseFallbackTitle")) };
  }
}

export default async function AdminCourseDetailPage({
  params,
  searchParams,
}: Props) {
  try {
    await assertAdmin();
  } catch {
    redirect("/admin");
  }

  const t = await getTranslations("adminAcademic");
  function chapterLabel(title: string, orderIndex: number): string {
    const trimmed = title.trim();
    if (/^(bab|chapter)\s+\d+/i.test(trimmed) || orderIndex <= 0) return trimmed;
    return t("courseOverview.chapterLabel", { order: orderIndex, title: trimmed });
  }

  const { slug } = await params;
  const { tab } = await searchParams;

  const legacyTabRoutes: Record<string, string> = {
    materials: "documents",
    quizzes: "quizzes",
    questions: "questions",
    flashcards: "flashcards",
    analytics: "results",
    settings: "settings",
  };
  const legacyTarget = tab ? legacyTabRoutes[tab] : undefined;
  if (legacyTarget) {
    redirect(`/admin/courses/${encodeURIComponent(slug)}/${legacyTarget}`);
  }

  const [data, identity] = await Promise.all([
    getCourseDetailData(slug, {
      includeChapters: true,
      includeMaterials: false,
      includeQuizzes: true,
      includeQuestions: false,
      includeQuestionCount: true,
      includeDemoEligibility: false,
    }),
    resolveCourseIdentity(slug),
  ]);
  if (!data || !identity) {
    notFound();
  }

  const [catalog, review] = await Promise.all([
    listAdminCourseMaterials(identity),
    loadCourseReview(identity, await getAppLocale()),
  ]);

  const aliases = new Map(
    data.chapters.flatMap((chapter) =>
      chapter.legacyChapterId && chapter.legacyChapterId !== chapter.id
        ? [[chapter.legacyChapterId, chapter.id] as const]
        : [],
    ),
  );
  const materialsByChapter = new Map<string, number>();
  for (const material of catalog) {
    const rawIds = [...(material.chapterIds ?? []), ...(material.chapterId ? [material.chapterId] : [])];
    const resolved = new Set(rawIds.map((id) => aliases.get(id) ?? id));
    for (const chapterId of resolved) {
      materialsByChapter.set(chapterId, (materialsByChapter.get(chapterId) ?? 0) + 1);
    }
  }

  const toOverviewItem = (item: (typeof review.items)[number]) => ({
    kind: item.kind,
    id: item.id,
    title: item.title,
    chapterLabel: item.chapterLabel,
    updatedAt: item.updatedAt,
  });
  const needsReviewItems = review.items
    .filter((item) => courseReviewStatusBucket(item.status) === "review")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 6)
    .map(toOverviewItem);
  const recentItems = [...review.items]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 4)
    .map(toOverviewItem);
  const needsReviewTotal = Object.values(review.needsReviewCounts).reduce((sum, count) => sum + count, 0);

  return (
    <div className="min-w-0 space-y-(--compact-gap)">
      <CourseDetailHeader title={data.course.title} />
      <CourseOverviewTab
        slug={slug}
        stats={{
          chapters: data.stats.totalChapters,
          materials: catalog.length,
          questions: data.stats.totalQuestions,
          quizzes: data.stats.totalQuizzes,
          passRate: data.stats.passRate,
        }}
        needsReviewTotal={needsReviewTotal}
        needsReviewItems={needsReviewItems}
        recentItems={recentItems}
        chapterRows={data.chapters.map((chapter) => ({
          id: chapter.id,
          label: chapterLabel(chapter.title, chapter.orderIndex),
          materials: materialsByChapter.get(chapter.id) ?? 0,
        }))}
      />
    </div>
  );
}
