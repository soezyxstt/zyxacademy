import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";
import { keepPreviousData, QueryObserver } from "@tanstack/react-query";
import { daysFrom, getJakartaNow, getWeekScheduleDays } from "@/lib/date-utils";
import { createQueryClient } from "@/lib/query/client";
import { queryKeys } from "@/lib/query/keys";
import { scopeStudentSchedule } from "@/lib/schedule/student-schedule-scope";

test("weeks load on demand and a mutation prevents an older request from restoring stale data", async () => {
  const require = createRequire(import.meta.url);
  const { transformSync } = require(process.env.UI_TEST_ESBUILD ?? "esbuild");
  const queryClient = createQueryClient();
  const accountId = "student-1";
  const payload = {
    user: { id: accountId },
    groups: [],
    enrollments: [],
    availableSlots: [],
    groupBookings: [],
    academicSchedules: [],
    weekInfo: {},
  };
  const requests: Array<{ offset: number; courseId?: string; resolve: (value: any) => void }> = [];
  let observer: QueryObserver<any, any, any, any, any> | null = null;
  let capturedQueryOptions: any = null;
  const jsx = (type: unknown, props: any) => ({ type, props });

  const dependencies: Record<string, any> = {
    react: {
      useCallback: (fn: unknown) => fn,
      useMemo: (fn: () => unknown) => fn(),
      useEffect: () => {},
      useRef: (value: unknown) => ({ current: value }),
      useState: (value: unknown) => [typeof value === "function" ? value() : value, () => {}],
    },
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "next/navigation": { useSearchParams: () => new URLSearchParams() },
    "@tanstack/react-query": {
      keepPreviousData,
      useQueryClient: () => queryClient,
      useQuery: (options: any) => {
        capturedQueryOptions = options;
        observer = new QueryObserver(queryClient, options);
        return {
          data: payload,
          isFetching: false,
          isError: false,
          error: null,
          errorUpdatedAt: 0,
          refetch: () => queryClient.refetchQueries({ queryKey: options.queryKey }),
        };
      },
    },
    "@/hooks/use-query-account": { useQueryAccountId: () => accountId },
    "@/lib/query/keys": { queryKeys },
    "@/lib/date-utils": { daysFrom, getJakartaNow, getWeekScheduleDays },
    "@/lib/i18n/client": { useTranslations: () => (key: string) => key, useAppLocale: () => ({ locale: "id" }) },
    "@/components/student-experience-provider": { useStudentExperience: () => ({ mode: "full" }) },
    "@/components/demo/use-demo-community": { useDemoCommunity: () => ({ scope: { courseId: "demo", revision: 1 }, state: {} }) },
    "./actions": { getScheduleData: (offset: number, courseId?: string) => new Promise((resolve) => requests.push({ offset, courseId, resolve })) },
    "@/lib/schedule/student-schedule-scope": { scopeStudentSchedule },
    "@/components/schedule/schedule-calendar-readability.module.css": { default: {} },
    "@/components/schedule/collaborative-booking-modal": { CollaborativeBookingModal: "booking" },
  };

  const module = { exports: {} as any };
  const source = readFileSync("app/(student)/dashboard/schedule/schedule-client.tsx", "utf8");
  runInNewContext(transformSync(source, { loader: "tsx", jsx: "automatic", format: "cjs" }).code, {
    module,
    exports: module.exports,
    Map,
    URLSearchParams,
    console,
    require: (name: string) => dependencies[name] ?? {},
  });

  const tree = module.exports.StudentScheduleClient({
    selectedCourse: { id: "canonical-a", title: "A", compatibleCourseIds: ["canonical-a", "legacy-a"] },
  });

  // Seed another cached week to confirm scheduleAll invalidation marks all weeks stale.
  const otherWeekKey = [...queryKeys.student.schedule("2026-12-28", accountId), "canonical-a"] as const;
  queryClient.setQueryData(otherWeekKey, { stale: true });

  // Subscribe the observer to trigger the on-demand week fetch.
  const unsubscribe = observer!.subscribe(() => {});
  expect(requests.map((row) => [row.offset, row.courseId])).toEqual([[0, "canonical-a"]]);

  const booking = tree.props.children.find((child: any) => child?.type === "booking");
  const saved = booking.props.onSuccess({ bookingId: "new", pendingResources: [] });
  await new Promise((resolve) => setTimeout(resolve, 0));

  // Invalidating after booking must mark other cached weeks stale and trigger a fresh fetch.
  expect(queryClient.getQueryState(otherWeekKey)?.isInvalidated).toBe(true);
  expect(requests.length).toBe(2);

  // Resolving the superseded pre-mutation request must not overwrite cache with stale data.
  requests[0]!.resolve({ stale: true });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(queryClient.getQueryData<unknown>(capturedQueryOptions.queryKey)).toBeUndefined();

  // Resolving the post-mutation request commits fresh data to the Query cache.
  requests[1]!.resolve(payload);
  await saved;
  expect(queryClient.getQueryData<unknown>(capturedQueryOptions.queryKey)).toBe(payload);

  unsubscribe();
  queryClient.clear();
});
