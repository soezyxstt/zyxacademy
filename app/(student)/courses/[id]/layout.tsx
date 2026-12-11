import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { MobileNavTitle } from "@/components/mobile-nav-title";
import { CourseNavSeed } from "@/components/course/course-nav-context";
import { CourseMobileTabNav } from "@/components/navigation/student";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { getCourse } from "@/lib/course-utils";
import { getAuthSession } from "@/lib/auth-session";
import { env } from "@/lib/env";
import { isFeatureFlagActive } from "@/lib/feature-flags";
import { STUDENT_COURSE_SHELL_SECTIONS, buildScopedMessages } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";

type Props = {
  children: ReactNode;
  params: Promise<{ id: string }>;
};

export default async function CourseLayout({ children, params }: Props) {
  const { id } = await params;

  // Run session check, locale lookup, and course lookup concurrently while preserving strict auth priority.
  const sessionPromise = getAuthSession();
  const localePromise = getAppLocale();
  const coursePromise = getCourse(id).then(
    (data) => ({ ok: true as const, data }),
    (err: unknown) => ({ ok: false as const, error: err }),
  );

  const session = await sessionPromise;
  if (!session?.user?.id) {
    redirect(`/sign-in?next=${encodeURIComponent(`/courses/${id}`)}`);
  }

  const [courseResult, locale] = await Promise.all([coursePromise, localePromise]);
  if (!courseResult.ok) {
    throw courseResult.error;
  }
  const course = courseResult.data;
  if (!course) notFound();
  const catalogs = await getAppMessages(locale, Object.keys(STUDENT_COURSE_SHELL_SECTIONS));
  const messages = buildScopedMessages(catalogs, STUDENT_COURSE_SHELL_SECTIONS);

  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      <CourseNavSeed id={course.id} title={course.title} locale={locale} />
      <MobileNavTitle title={course.title} />
      <CourseMobileTabNav
        courseId={course.id}
        courseTitle={course.title}
        showStudyPath
        showMastery
        showLive={isFeatureFlagActive(env.FEATURE_LIVE)}
      />
      {children}
    </LocaleMessagesScope>
  );
}
