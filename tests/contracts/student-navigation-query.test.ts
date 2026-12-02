import { beforeEach, expect, mock, test } from "bun:test";
import type { Locale } from "@/lib/i18n/locale";

let actor: { user: { id: string } } | null = { user: { id: "student-a" } };
const env = { FEATURE_LIVE: "0" };
let locale: Locale = "id";
const getCourse = mock(async (id: string, language: Locale) => id === "missing" ? null : ({ id, title: language === "en" ? "Mechanics" : "Mekanika", privateBody: "not navigation data" }));
const listStudentEnrollments = mock(async (_userId: string, _executor: undefined, _now: undefined, language: Locale) =>
  [{ id: "course-a", title: language === "en" ? "Mechanics" : "Mekanika", access: "standard", email: "private@example.test" }]);
mock.module("@/lib/auth-session", () => ({ getAuthSession: async () => actor }));
mock.module("@/lib/course-utils", () => ({ getCourse }));
mock.module("@/lib/student/course-catalog", () => ({ listStudentEnrollments }));
mock.module("@/lib/env", () => ({ env }));
mock.module("@/lib/i18n/server", () => ({ getAppLocale: async () => locale }));
const { GET } = await import("@/app/api/student/navigation/route");

beforeEach(() => {
  actor = { user: { id: "student-a" } };
  env.FEATURE_LIVE = "0";
  locale = "id";
  getCourse.mockClear();
  listStudentEnrollments.mockClear();
});

test("unauthenticated and stale-account navigation requests never reach storage", async () => {
  actor = null;
  expect((await GET(new Request("http://localhost/api/student/navigation"))).status).toBe(401);
  actor = { user: { id: "student-b" } };
  expect((await GET(new Request("http://localhost/api/student/navigation?courseId=course-a", { headers: { "x-student-id": "student-a" } }))).status).toBe(409);
  expect(getCourse).not.toHaveBeenCalled();
  expect(listStudentEnrollments).not.toHaveBeenCalled();
});

test("enrollment reads use the authenticated account and expose only navigation metadata", async () => {
  const response = await GET(new Request("http://localhost/api/student/navigation", { headers: { "x-student-id": "student-a" } }));
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.get("X-Zyx-Course-Live")).toBe("0");
  expect(await response.json()).toEqual([{ id: "course-a", title: "Mekanika" }]);
  expect(listStudentEnrollments).toHaveBeenCalledWith("student-a", undefined, undefined, "id");
  expect(getCourse).not.toHaveBeenCalled();
});

test("course fallback strips learning bodies and preserves a missing-course result", async () => {
  env.FEATURE_LIVE = "1";
  locale = "en";
  const response = await GET(new Request("http://localhost/api/student/navigation?courseId=course%2Fa"));
  expect(await response.json()).toEqual({ id: "course/a", title: "Mechanics" });
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(response.headers.get("X-Zyx-Course-Live")).toBe("1");
  expect(await (await GET(new Request("http://localhost/api/student/navigation?courseId=missing"))).json()).toBeNull();
  expect(listStudentEnrollments).not.toHaveBeenCalled();
});
