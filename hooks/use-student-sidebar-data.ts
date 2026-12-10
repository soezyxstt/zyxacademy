"use client";

import { useAppLocale } from "@/lib/i18n/client";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSeededCourseNav } from "@/components/course/course-nav-context";
import { studentSidebarSummaryQuery, studentTodayQuery } from "@/lib/student/today-query";
import { studentCourseQuery, studentEnrollmentsQuery } from "@/lib/student/navigation-query";
import { createActivityRefresh } from "@/lib/student/activity-refresh";
import { ZYX_ACTIVITY_UPDATED_EVENT, type ActivityDetail } from "@/lib/activity-signal";
import { queryKeys } from "@/lib/query/keys";

const EMPTY_COURSES: Array<{ id: string; title: string }> = [];

export function useStudentSidebarData({ userId, activeCourseId, pathname, enabled }: {
  userId?: string; activeCourseId?: string; pathname: string; enabled: boolean;
}) {
  const client = useQueryClient();
  const { locale } = useAppLocale();
  const live = enabled && !!userId;
  const onDashboard = pathname === "/dashboard";
  const todayQueryOptions = studentTodayQuery(userId ?? "");
  const sidebarQuery = useQuery({
    ...studentSidebarSummaryQuery(userId ?? ""),
    enabled: live && !onDashboard,
    initialData: () => (userId ? client.getQueryData(todayQueryOptions.queryKey) : undefined),
    initialDataUpdatedAt: () => (userId ? client.getQueryState(todayQueryOptions.queryKey)?.dataUpdatedAt : undefined),
  });
  const dashboardTodayQuery = useQuery({
    ...todayQueryOptions,
    enabled: live && onDashboard,
  });
  const today = onDashboard ? dashboardTodayQuery : sidebarQuery;
  const fallback = useQuery({ ...studentEnrollmentsQuery(userId ?? "", locale), enabled: live && today.isError });
  const { refetch: refreshFallback } = fallback;
  // A failed activity read must not revive enrollment data from an older scope.
  useEffect(() => {
    if (live && today.isError) void refreshFallback({ cancelRefetch: false });
  }, [live, today.isError, today.errorUpdatedAt, pathname, activeCourseId, refreshFallback]);
  const enrollments = today.data?.enrollments;
  const localizedEnrollments = useMemo(() => enrollments?.map(({ id, title, titleEn }) => ({
    id, title: locale === "en" ? titleEn ?? title : title,
  })) ?? EMPTY_COURSES, [enrollments, locale]);
  const courses = today.isError
    ? (!fallback.isError && !fallback.isFetching && fallback.dataUpdatedAt >= today.errorUpdatedAt ? fallback.data ?? EMPTY_COURSES : EMPTY_COURSES)
    : localizedEnrollments;
  const enrolled = courses.find(course => course.id === activeCourseId);
  const seededCourse = useSeededCourseNav(activeCourseId, locale);
  const resolvedCourse = enrolled ?? seededCourse;
  const hasResolvedCourse = Boolean(resolvedCourse);
  const courseScopeKey = activeCourseId ? `${activeCourseId}:${locale}` : undefined;
  // Wait for child layout effects (CourseNavSeed) to commit before falling back
  // to the navigation API for the current course and locale.
  const [courseFallbackReadyFor, setCourseFallbackReadyFor] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!courseScopeKey || hasResolvedCourse) return;
    let active = true;
    queueMicrotask(() => {
      if (active) setCourseFallbackReadyFor(courseScopeKey);
    });
    return () => {
      active = false;
    };
  }, [courseScopeKey, hasResolvedCourse]);
  const courseFallbackReady = !!courseScopeKey && courseFallbackReadyFor === courseScopeKey;
  const course = useQuery({
    ...studentCourseQuery(userId ?? "", activeCourseId ?? "", locale),
    enabled: live && courseFallbackReady && !resolvedCourse,
  });

  useEffect(() => {
    if (!live || !userId) return;
    const sidebarOptions = studentSidebarSummaryQuery(userId);
    const todayOptions = studentTodayQuery(userId);
    const activity = createActivityRefresh(async signal => {
      await Promise.all([
        client.invalidateQueries({ queryKey: sidebarOptions.queryKey, exact: true, refetchType: "none" }),
        client.invalidateQueries({ queryKey: todayOptions.queryKey, exact: true, refetchType: "active" }),
      ]);
      if (!signal.aborted && !onDashboard && client.isMutating({ mutationKey: queryKeys.student.completeToday(userId), exact: true }) === 0) {
        await client.query(sidebarOptions);
      }
    });
    const onFocus = () => { void activity.refresh(); };
    const onVisibility = () => { if (document.visibilityState === "visible") onFocus(); };
    const onActivity = (event: Event) => {
      if (!(event as CustomEvent<ActivityDetail>).detail?.queryCacheUpdated) {
        void activity.refresh(true);
        void client.invalidateQueries({ queryKey: queryKeys.student.studyPaths(userId) });
      }
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(ZYX_ACTIVITY_UPDATED_EVENT, onActivity);
    return () => {
      activity.dispose();
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(ZYX_ACTIVITY_UPDATED_EVENT, onActivity);
    };
  }, [live, userId, client, onDashboard]);

  return {
    courses,
    activeCourse: resolvedCourse ?? course.data ?? undefined,
    streak: today.data?.streak.current ?? null,
    weeklyActivity: today.data?.weeklyActivity ?? [],
  };
}
