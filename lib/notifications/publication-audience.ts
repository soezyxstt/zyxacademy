import { and, eq, gt, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { enrollments, pendaftaranMurid, pengguna } from "@/db/schema";
import { resolveCourseIdentity } from "@/lib/student/course-access";

export async function resolveCoursePublicationAudience(courseId: string, now = new Date(), client: typeof db = db) {
  const course = await resolveCourseIdentity(courseId, client);
  if (course.status !== "active" || !Number.isFinite(now.getTime())) return null;
  const [canonical, legacy] = await Promise.all([
    course.canonicalCourseId ? client.selectDistinct({ id: pendaftaranMurid.penggunaId })
      .from(pendaftaranMurid).innerJoin(pengguna, eq(pengguna.id, pendaftaranMurid.penggunaId))
      .where(and(eq(pendaftaranMurid.mataKuliahId, course.canonicalCourseId),
        inArray(pendaftaranMurid.status, ["active", "completed"]),
        or(isNull(pendaftaranMurid.endAt), gt(pendaftaranMurid.endAt, now)),
        eq(pengguna.status, "active"))) : [],
    client.selectDistinct({ id: enrollments.userId }).from(enrollments)
      .leftJoin(pengguna, eq(pengguna.id, enrollments.userId))
      .where(and(eq(enrollments.courseId, course.legacyCourseId ?? course.courseId),
        gt(enrollments.expiresAt, now),
        or(isNull(pengguna.id), eq(pengguna.status, "active")))),
  ]);
  return { id: course.publicCourseId, title: course.courseTitle, ...(course.courseTitleEn && { titleEn: course.courseTitleEn }), recipientIds: [...new Set([...canonical, ...legacy].map(row => row.id))] };
}
