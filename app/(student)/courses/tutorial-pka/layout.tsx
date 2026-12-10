import type { ReactNode } from "react";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { MobileNavTitle } from "@/components/mobile-nav-title";
import { CourseMobileTabNav } from "@/components/navigation/student";
import { LocaleMessagesScope } from "@/components/providers/locale-provider";
import { env } from "@/lib/env";
import { isFeatureFlagActive } from "@/lib/feature-flags";
import { getCourse } from "@/lib/course-utils";
import { STUDENT_PKA_NAMESPACES } from "@/lib/i18n/catalogs";
import { getAppLocale, getAppMessages } from "@/lib/i18n/server";
import { PKA_COURSE_ID } from "@/lib/pka-config";
import { requirePkaLayoutAccess } from "@/lib/pka-enrollment";

export const dynamic = "force-dynamic";

function normalizeLayoutPathname(pathname: string | null): string | null {
  if (!pathname) return null;
  const withoutLocale = pathname.replace(/^\/(?:en|id)(?=\/)/, "");
  return withoutLocale.length > 1 ? withoutLocale.replace(/\/+$/, "") : withoutLocale;
}

/**
 * Static segment for the Tutorial PKA course. Wins over /courses/[id] per
 * Next.js static-over-dynamic precedence, so this course gets its own tab set
 * while inheriting the regular (student) shell (sidebar + ambient background).
 */
export default async function PkaCourseLayout({ children }: { children: ReactNode }) {
  // Auth and enrollment gate first, before course data, locale messages, or
  // any client chrome renders. Unenrolled students get a single server
  // redirect to the registration route instead of mounting this shell and
  // navigating again on the client.
  const requestPathname = (await headers()).get("x-pathname");
  await requirePkaLayoutAccess(normalizeLayoutPathname(requestPathname));

  const [course, locale] = await Promise.all([
    getCourse(PKA_COURSE_ID),
    getAppLocale(),
  ]);
  if (!course) notFound();
  const messages = await getAppMessages(locale, STUDENT_PKA_NAMESPACES);

  return (
    <LocaleMessagesScope initialLocale={locale} messages={messages}>
      <MobileNavTitle title={course.title} />
      <CourseMobileTabNav
        courseId={course.id}
        courseTitle={course.title}
        isPka
        showLive={isFeatureFlagActive(env.FEATURE_LIVE)}
      />
      {children}
    </LocaleMessagesScope>
  );
}
