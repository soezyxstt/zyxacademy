import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { MobileNavTitle } from "@/components/mobile-nav-title";
import { CourseMobileTabNav } from "@/components/navigation/student";
import { env } from "@/lib/env";
import { isFeatureFlagActive } from "@/lib/feature-flags";
import { getCourse } from "@/lib/course-utils";
import { PKA_COURSE_ID } from "@/lib/pka-config";

export const dynamic = "force-dynamic";

/**
 * Static segment for the Tutorial PKA course. Wins over /courses/[id] per
 * Next.js static-over-dynamic precedence, so this course gets its own tab set
 * while inheriting the regular (student) shell (sidebar + ambient background).
 */
export default async function PkaCourseLayout({ children }: { children: ReactNode }) {
  const course = await getCourse(PKA_COURSE_ID);
  if (!course) notFound();

  return (
    <>
      <MobileNavTitle title={course.title} />
      <CourseMobileTabNav
        courseId={course.id}
        courseTitle={course.title}
        isPka
        showLive={isFeatureFlagActive(env.FEATURE_LIVE)}
      />
      {children}
    </>
  );
}
