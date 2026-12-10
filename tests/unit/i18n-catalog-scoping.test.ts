import { describe, expect, test } from "bun:test";
import {
  ADMIN_ACADEMIC_NAMESPACES,
  AUTH_NAMESPACES,
  MARKETING_CHROME_SECTIONS,
  MARKETING_HOME_SECTIONS,
  MARKETING_ROUTE_SECTIONS,
  MCP_CONSENT_NAMESPACES,
  NATIVE_AUTH_SECTIONS,
  PUBLIC_FORM_NAMESPACES,
  ROOT_NOTIFICATION_SECTIONS,
  ROOT_SHARED_NAMESPACES,
  SETTINGS_AUTH_SECTIONS,
  SETTINGS_NOTIFICATION_SECTIONS,
  STUDENT_COURSE_SHELL_SECTIONS,
  STUDENT_COURSE_TAB_SECTIONS,
  buildScopedMessages,
  studentCourseTabSpec,
  ADMIN_BLOG_NAMESPACES,
  ADMIN_CONTENT_NAMESPACES,
  ADMIN_COURSE_NAMESPACES,
  ADMIN_COURSE_REVIEW_NAMESPACES,
  ADMIN_DISCUSSIONS_NAMESPACES,
  ADMIN_EVAL_NAMESPACES,
  ADMIN_FORMS_NAMESPACES,
  ADMIN_MEDIA_NAMESPACES,
  ADMIN_MEET_NAMESPACES,
  ADMIN_NAMESPACES,
  ADMIN_OPS_NAMESPACES,
  ADMIN_PRICING_NAMESPACES,
  DEFAULT_NAMESPACES,
  STUDENT_COURSE_NAMESPACES,
  STUDENT_LIVE_NAMESPACES,
  STUDENT_NAMESPACES,
  STUDENT_PKA_NAMESPACES,
  STUDENT_SCHEDULE_NAMESPACES,
  STUDENT_SHELL_NAMESPACES,
  TUTOR_COURSE_NAMESPACES,
  TUTOR_DISCUSSIONS_NAMESPACES,
  TUTOR_NAMESPACES,
  TUTOR_SCHEDULE_NAMESPACES,
  loadCatalog,
  pickCatalogSections,
} from "@/lib/i18n/catalogs";

describe("i18n catalog scoping", () => {
  test("root role namespace sets exclude heavy route-specific and cross-role catalogs", () => {
    expect([...ADMIN_NAMESPACES]).toEqual(["admin", "discussions"]);
    expect([...STUDENT_SHELL_NAMESPACES]).toEqual(["student", "discussions", "onboarding", "zyra"]);
    expect([...TUTOR_NAMESPACES]).toEqual(["tutor", "discussions", "onboarding"]);

    // Full student set remains available for interactive demo and offline shells.
    expect(STUDENT_NAMESPACES).toContain("studentCourse");
    expect(STUDENT_NAMESPACES).toContain("learning");
    expect(STUDENT_NAMESPACES).toContain("studentExtras");
  });

  test("sub-layout namespace sets cover all scoped route catalogs", () => {
    const allScoped = new Set<string>([
      ...ADMIN_NAMESPACES,
      ...ADMIN_OPS_NAMESPACES,
      ...ADMIN_ACADEMIC_NAMESPACES,
      ...ADMIN_COURSE_NAMESPACES,
      ...ADMIN_COURSE_REVIEW_NAMESPACES,
      ...ADMIN_EVAL_NAMESPACES,
      ...ADMIN_CONTENT_NAMESPACES,
      ...ADMIN_BLOG_NAMESPACES,
      ...ADMIN_FORMS_NAMESPACES,
      ...ADMIN_MEET_NAMESPACES,
      ...ADMIN_MEDIA_NAMESPACES,
      ...ADMIN_PRICING_NAMESPACES,
      ...ADMIN_DISCUSSIONS_NAMESPACES,
      ...STUDENT_SHELL_NAMESPACES,
      ...STUDENT_COURSE_NAMESPACES,
      ...STUDENT_PKA_NAMESPACES,
      ...STUDENT_LIVE_NAMESPACES,
      ...STUDENT_SCHEDULE_NAMESPACES,
      ...TUTOR_NAMESPACES,
      ...TUTOR_COURSE_NAMESPACES,
      ...TUTOR_SCHEDULE_NAMESPACES,
      ...TUTOR_DISCUSSIONS_NAMESPACES,
    ]);

    for (const ns of allScoped) {
      expect(DEFAULT_NAMESPACES as readonly string[]).toContain(ns);
    }
  });

  test("pickCatalogSections returns only requested top-level sections and handles missing catalogs", () => {
    const picked = pickCatalogSections(
      { a: { x: 1 }, b: { y: 2 }, c: { z: 3 } },
      ["a", "c", "missing"],
    );
    expect(picked).toEqual({ a: { x: 1 }, c: { z: 3 } });
    expect(pickCatalogSections(undefined, ["a"])).toEqual({});
    expect(pickCatalogSections(null as unknown as Record<string, unknown>, ["a"])).toEqual({});
    expect(buildScopedMessages({}, { learning: ["reader"] })).toEqual({ learning: {} });
  });

  test("root payload namespaces exclude route-scoped auth, public forms, and consent", () => {
    expect([...ROOT_SHARED_NAMESPACES]).toEqual(["core", "common", "ui", "notifications", "search"]);
    expect([...PUBLIC_FORM_NAMESPACES]).toEqual(["publicForms"]);
    expect([...MCP_CONSENT_NAMESPACES]).toEqual(["consent"]);
    expect([...AUTH_NAMESPACES]).toEqual(["auth"]);
    expect(ROOT_NOTIFICATION_SECTIONS).toContain("bell");
    expect(SETTINGS_NOTIFICATION_SECTIONS).toContain("quietHours");
    expect(SETTINGS_AUTH_SECTIONS).toEqual(["credentials"]);
    expect(NATIVE_AUTH_SECTIONS).toEqual(["native"]);
  });

  test("marketing route sections exist and chrome stays nav-only", async () => {
    expect([...MARKETING_CHROME_SECTIONS]).toEqual(["nav"]);
    expect(MARKETING_HOME_SECTIONS).toContain("home");
    expect(MARKETING_HOME_SECTIONS).not.toContain("privacy");
    expect(MARKETING_HOME_SECTIONS).not.toContain("terms");
    for (const locale of ["id", "en"] as const) {
      const marketing = await loadCatalog(locale, "marketing");
      const all = [
        ...MARKETING_CHROME_SECTIONS,
        ...MARKETING_HOME_SECTIONS,
        ...Object.values(MARKETING_ROUTE_SECTIONS).flat(),
      ];
      for (const section of new Set(all)) {
        expect(section in marketing, `${locale} marketing.${section}`).toBe(true);
      }
    }
  });

  test("course shell and tab specs cover parent slices and existing sections", async () => {
    expect(STUDENT_COURSE_SHELL_SECTIONS.studentCourse).toContain("tutorDrawer");
    expect(STUDENT_COURSE_SHELL_SECTIONS.studentCourse).toContain("course");
    expect(STUDENT_COURSE_SHELL_SECTIONS.learning).toContain("courseCatalog");
    expect(STUDENT_COURSE_SHELL_SECTIONS.learning).toContain("catalog");
    expect(STUDENT_COURSE_SHELL_SECTIONS.learning).toContain("courseOverview");
    expect(studentCourseTabSpec("quiz").learning).toContain("summary");
    expect(studentCourseTabSpec("tryout").learning).toEqual(
      expect.arrayContaining(["focusedReview", "review", "reviewPage"]),
    );
    expect(ADMIN_MEDIA_NAMESPACES).toContain("adminOps");
    expect(ADMIN_FORMS_NAMESPACES).toContain("publicForms");
    for (const locale of ["id", "en"] as const) {
      for (const namespace of ["studentCourse", "learning", "studentExtras"]) {
        const catalog = await loadCatalog(locale, namespace);
        const sections = new Set<string>([
          ...(STUDENT_COURSE_SHELL_SECTIONS[namespace] ?? []),
          ...Object.values(STUDENT_COURSE_TAB_SECTIONS).flatMap(spec => spec[namespace] ?? []),
        ]);
        for (const section of sections) {
          expect(section in catalog, `${locale} ${namespace}.${section}`).toBe(true);
        }
      }
    }
    for (const tab of Object.keys(STUDENT_COURSE_TAB_SECTIONS)) {
      const spec = studentCourseTabSpec(tab);
      for (const [namespace, sections] of Object.entries(STUDENT_COURSE_SHELL_SECTIONS)) {
        expect(spec[namespace]).toEqual(expect.arrayContaining([...sections]));
      }
    }
    expect(studentCourseTabSpec("quiz").studentExtras).toEqual(["pka"]);
    const scoped = buildScopedMessages(
      { learning: { reader: { a: 1 }, quiz: { b: 2 } } },
      { learning: ["reader"] },
    );
    expect(scoped).toEqual({ learning: { reader: { a: 1 } } });
  });

  test("all root layout shell slices exist in both id and en catalogs", async () => {
    const requiredSlices: Array<[string, string[]]> = [
      ["adminOps", ["opsAi", "opsUI", "analyticsSync", "links"]],
      ["student", ["preferences", "notificationPreferences"]],
      ["studentCourse", ["tutorDrawer", "course"]],
      ["learning", ["courseCatalog", "catalog"]],
      ["schedule", ["enrollment"]],
    ];

    for (const locale of ["id", "en"] as const) {
      for (const [namespace, keys] of requiredSlices) {
        const catalog = await loadCatalog(locale, namespace);
        const picked = pickCatalogSections(catalog, keys);
        expect(Object.keys(picked).sort()).toEqual([...keys].sort());
      }
    }
  });
});
