import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { headers } from "next/headers";
import { PageHeader } from "@/components/page-header";
import { ApplicationPage } from "@/components/application-page";
import { pageTitle } from "@/lib/site";
import { getTranslations } from "@/lib/i18n/server";
import { requireTutorCourseAccess } from "@/lib/auth/request-cache";
import { TutorLiveConsole } from "@/components/tutor/tutor-live-console";
import { getCourse } from "@/lib/course-utils";

type Props = { params: Promise<{ courseId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { courseId } = await params;
  const t = await getTranslations("tutor.routeTitles");
  return {
    title: pageTitle(t("liveQuiz")),
    description: t("liveQuizDescription", { courseId }),
  };
}

export default async function TutorLivePage({ params }: Props) {
  const { courseId } = await params;

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) redirect("/tutor");

  let access;
  try {
    access = await requireTutorCourseAccess(session.user.id, courseId, {
      allowAdmin: false,
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("TUTOR_ACCESS_DENIED")) {
      redirect("/tutor");
    }
    throw error;
  }

  const [course, t] = await Promise.all([
    getCourse(access.courseId ?? courseId),
    getTranslations("tutor.routeTitles"),
  ]);

  return (
    <ApplicationPage>
      <PageHeader
        title={course ? t("courseLiveQuiz", { course: course.title }) : t("liveQuiz")}
        backHref={`/tutor/${courseId}`}
        backLabel={t("overview")}
      />

      <TutorLiveConsole courseId={courseId} courseTitle={course?.title} />
    </ApplicationPage>
  );
}
