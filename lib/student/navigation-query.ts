import type { Locale } from "@/lib/i18n/locale";
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { studentNavigationEndpoint } from "@/components/navigation/student/student-nav-model";
import { requestJson } from "@/lib/query/http";
import { queryKeys } from "@/lib/query/keys";

const courseSummarySchema = z.object({ id: z.string().min(1), title: z.string() });

export function studentEnrollmentsQuery(userId: string, locale: Locale = "id") {
  return queryOptions({
    queryKey: queryKeys.student.enrollments(userId, locale),
    queryFn: ({ signal }) => requestJson(studentNavigationEndpoint, z.array(courseSummarySchema), {
      signal, headers: { "x-student-id": userId, "x-app-locale": locale },
    }),
    enabled: !!userId,
    staleTime: 0,
  });
}

export function studentCourseQuery(userId: string, courseId: string, locale: Locale = "id") {
  return queryOptions({
    queryKey: queryKeys.student.course(userId, courseId, locale),
    queryFn: ({ signal }) => requestJson(`${studentNavigationEndpoint}?${new URLSearchParams({ courseId })}`, courseSummarySchema.nullable(), {
      signal, headers: { "x-student-id": userId, "x-app-locale": locale },
    }),
    enabled: !!userId && !!courseId,
    staleTime: 5 * 60_000,
  });
}
