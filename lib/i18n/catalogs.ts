import type { Locale } from "@/lib/i18n/locale";

export type MessageCatalog = Record<string, unknown>;

type CatalogModule = { default: MessageCatalog };
type CatalogLoader = () => Promise<CatalogModule>;

const catalogLoaders: Record<Locale, Record<string, CatalogLoader>> = {
  id: {
    core: () => import("../../messages/id/core.json"),
    common: () => import("../../messages/id/common.json"),
    auth: () => import("../../messages/id/auth.json"),
    student: () => import("../../messages/id/student.json"),
    onboarding: () => import("../../messages/id/onboarding.json"),
    studentCourse: () => import("../../messages/id/studentCourse.json"),
    studentExtras: () => import("../../messages/id/studentExtras.json"),
    learning: () => import("../../messages/id/learning.json"),
    zyra: () => import("../../messages/id/zyra.json"),
    admin: () => import("../../messages/id/admin.json"),
    adminAcademic: () => import("../../messages/id/adminAcademic.json"),
    adminReviewProduct: () => import("../../messages/id/adminReviewProduct.json"),
    adminOps: () => import("../../messages/id/adminOps.json"),
    adminEval: () => import("../../messages/id/adminEval.json"),
    adminForms: () => import("../../messages/id/adminForms.json"),
    adminMedia: () => import("../../messages/id/adminMedia.json"),
    tutor: () => import("../../messages/id/tutor.json"),
    consent: () => import("../../messages/id/consent.json"),
    notifications: () => import("../../messages/id/notifications.json"),
    discussions: () => import("../../messages/id/discussions.json"),
    search: () => import("../../messages/id/search.json"),
    publicForms: () => import("../../messages/id/publicForms.json"),
    marketing: () => import("../../messages/id/marketing.json"),
    schedule: () => import("../../messages/id/schedule.json"),
    ui: () => import("../../messages/id/ui.json"),
  },
  en: {
    core: () => import("../../messages/en/core.json"),
    common: () => import("../../messages/en/common.json"),
    auth: () => import("../../messages/en/auth.json"),
    student: () => import("../../messages/en/student.json"),
    onboarding: () => import("../../messages/en/onboarding.json"),
    studentCourse: () => import("../../messages/en/studentCourse.json"),
    studentExtras: () => import("../../messages/en/studentExtras.json"),
    learning: () => import("../../messages/en/learning.json"),
    zyra: () => import("../../messages/en/zyra.json"),
    admin: () => import("../../messages/en/admin.json"),
    adminAcademic: () => import("../../messages/en/adminAcademic.json"),
    adminReviewProduct: () => import("../../messages/en/adminReviewProduct.json"),
    adminOps: () => import("../../messages/en/adminOps.json"),
    adminEval: () => import("../../messages/en/adminEval.json"),
    adminForms: () => import("../../messages/en/adminForms.json"),
    adminMedia: () => import("../../messages/en/adminMedia.json"),
    tutor: () => import("../../messages/en/tutor.json"),
    consent: () => import("../../messages/en/consent.json"),
    notifications: () => import("../../messages/en/notifications.json"),
    discussions: () => import("../../messages/en/discussions.json"),
    search: () => import("../../messages/en/search.json"),
    publicForms: () => import("../../messages/en/publicForms.json"),
    marketing: () => import("../../messages/en/marketing.json"),
    schedule: () => import("../../messages/en/schedule.json"),
    ui: () => import("../../messages/en/ui.json"),
  },
};

export const ROOT_SHARED_NAMESPACES = [
  "core", "common", "ui", "notifications", "search",
] as const;

// Only the notification bell and the device push toggle render on global
// chrome; the push, email, and quiet-hours sections load in route scopes.
export const ROOT_NOTIFICATION_SECTIONS = [
  "title", "bell", "markAllRead", "close", "unread", "loading", "empty", "relative", "chromeSubscription",
] as const;

export const PUBLIC_FORM_NAMESPACES = ["publicForms"] as const;

export const MCP_CONSENT_NAMESPACES = ["consent"] as const;

export const AUTH_NAMESPACES = ["auth"] as const;

export const NATIVE_AUTH_SECTIONS = ["native"] as const;

export const SETTINGS_AUTH_SECTIONS = ["credentials"] as const;

export const SETTINGS_NOTIFICATION_SECTIONS = [...ROOT_NOTIFICATION_SECTIONS, "quietHours"] as const;

export const MARKETING_NAMESPACES = ["marketing"] as const;

// The marketing layout only ships the navbar chrome; every marketing segment
// loads its own sections in a sub-layout so unrelated pages stay out of the
// serialized payload.
export const MARKETING_CHROME_SECTIONS = ["nav"] as const;

export const MARKETING_HOME_SECTIONS = [
  "home", "pricing", "discounts", "testimonial", "graph",
] as const;

export const MARKETING_ROUTE_SECTIONS = {
  plans: ["plans", "pricing", "discounts"],
  about: ["about"],
  blog: ["blog", "demo"],
  testimonial: ["testimonial"],
  demo: ["demo"],
  download: ["download"],
  privacy: ["legal"],
  terms: ["legal"],
  formsPlayground: ["formsPlayground"],
  signOut: ["signOut"],
} as const;

// Full student catalog set retained for interactive demo and offline shells.
export const STUDENT_NAMESPACES = [
  "student", "studentCourse", "studentExtras", "learning", "zyra", "discussions", "onboarding", "schedule",
] as const;

// Root student shell namespaces; heavy course, schedule, and PKA catalogs load in sub-layouts.
export const STUDENT_SHELL_NAMESPACES = [
  "student", "discussions", "onboarding", "zyra",
] as const;

export const STUDENT_COURSE_NAMESPACES = [
  "studentCourse", "learning", "schedule",
] as const;

export const STUDENT_PKA_NAMESPACES = [
  "studentCourse", "learning", "schedule", "studentExtras",
] as const;

export const STUDENT_LIVE_NAMESPACES = [
  "studentExtras",
] as const;

export const STUDENT_SCHEDULE_NAMESPACES = [
  "schedule",
] as const;

// Root tutor shell namespaces; course and schedule catalogs load in sub-layouts.
export const TUTOR_NAMESPACES = [
  "tutor", "discussions", "onboarding",
] as const;

export const TUTOR_COURSE_NAMESPACES = [
  "student", "studentCourse", "learning", "zyra", "schedule", "adminEval",
] as const;

export const TUTOR_SCHEDULE_NAMESPACES = [
  "schedule", "student",
] as const;

export const TUTOR_DISCUSSIONS_NAMESPACES = [
  "student",
] as const;

// Root admin shell namespaces; route-specific catalogs load in their sub-layouts.
export const ADMIN_NAMESPACES = [
  "admin", "discussions",
] as const;

export const ADMIN_OPS_NAMESPACES = [
  "adminOps", "zyra",
] as const;

export const ADMIN_ACADEMIC_NAMESPACES = [
  "adminAcademic",
] as const;

export const ADMIN_COURSE_NAMESPACES = [
  "learning", "studentCourse", "zyra", "adminMedia",
] as const;

export const ADMIN_COURSE_REVIEW_NAMESPACES = [
  "adminReviewProduct",
] as const;

export const ADMIN_EVAL_NAMESPACES = [
  "adminEval", "learning", "studentCourse", "zyra",
] as const;

export const ADMIN_CONTENT_NAMESPACES = [
  "adminOps", "learning", "studentCourse", "zyra",
] as const;

export const ADMIN_BLOG_NAMESPACES = [
  "adminOps", "adminAcademic", "learning", "studentCourse", "zyra", "marketing",
] as const;

export const ADMIN_FORMS_NAMESPACES = [
  "adminForms", "adminOps", "publicForms",
] as const;

export const ADMIN_MEET_NAMESPACES = [
  "adminOps",
] as const;

export const ADMIN_MEDIA_NAMESPACES = [
  "adminMedia", "adminOps",
] as const;

export const ADMIN_PRICING_NAMESPACES = [
  "adminMedia", "adminOps",
] as const;

export const ADMIN_DISCUSSIONS_NAMESPACES = [
  "student",
] as const;

export const DEFAULT_NAMESPACES = [
  "core", "common", "auth", "student", "studentCourse", "studentExtras",
  "learning", "zyra", "admin", "adminAcademic", "adminReviewProduct", "adminOps", "adminEval",
  "adminForms", "adminMedia", "tutor", "consent", "notifications", "discussions", "search",
  "publicForms", "marketing", "schedule", "ui", "onboarding",
] as const;

export function pickCatalogSections(
  catalog: MessageCatalog | undefined,
  keys: readonly string[],
): MessageCatalog {
  const picked: MessageCatalog = {};
  if (!catalog || typeof catalog !== "object") return picked;
  for (const key of keys) {
    if (key in catalog) {
      picked[key] = catalog[key];
    }
  }
  return picked;
}

// Sections used by the shared course article, Zyra, and overview surfaces.
// The course layout ships only these; each tab layout adds its own sections
// on top. Scopes replace a whole namespace, so a tab spec must always be a
// superset of the shell sections for every namespace it scopes.
export const STUDENT_COURSE_SHELL_SECTIONS: Record<string, readonly string[]> = {
  studentCourse: [
    "tutorDrawer", "course", "articleReader", "learningCanvas", "inlineZyra",
    "selectionToolbar", "mathPalette", "termPopover",
  ],
  learning: [
    "courseCatalog", "catalog", "courseOverview", "reader", "courseShortcut", "courseAccess", "quizPage",
    "visualControls", "formative", "studyTime", "assessmentVisual", "scene3d", "simulation",
    "physicsSimulation", "epsilonDelta",
  ],
};

export const STUDENT_COURSE_TAB_SECTIONS: Record<string, Record<string, readonly string[]>> = {
  material: {
    learning: ["documents", "pdfPreview", "materialDetail", "materialPage"],
  },
  concept: {
    learning: ["conceptPage"],
  },
  quiz: {
    studentCourse: ["quizAnalytics", "attemptReview"],
    learning: ["quiz", "quizList", "quizStart", "quizTake", "focusedReview", "results", "reviewPage", "summary"],
    studentExtras: ["pka"],
  },
  tryout: {
    studentCourse: ["tryout"],
    learning: ["tryoutList", "tryoutTake", "tryoutPage", "quizList", "quizTake", "focusedReview", "review", "reviewPage"],
  },
  flashcard: {
    learning: ["flashcards"],
  },
  video: {
    studentCourse: ["courseVideos", "videoPlayerControls"],
    learning: ["videoPage"],
  },
  mastery: {
    learning: ["mastery"],
  },
  path: {
    learning: ["path"],
  },
  progress: {
    learning: ["progress"],
  },
  leaderboard: {
    learning: ["leaderboard"],
  },
  solutions: {
    learning: ["solutionCollection"],
  },
  "my-results": {
    studentCourse: ["quizAnalytics", "attemptReview"],
    learning: ["results", "review", "reviewPage", "summary", "quizTake", "focusedReview"],
    studentExtras: ["pka"],
  },
  playground: {
    studentCourse: ["playgroundRoute"],
  },
};

export function studentCourseTabSpec(tab: string): Record<string, readonly string[]> {
  const additions = STUDENT_COURSE_TAB_SECTIONS[tab] ?? {};
  const spec: Record<string, readonly string[]> = {};
  for (const [namespace, sections] of Object.entries(STUDENT_COURSE_SHELL_SECTIONS)) {
    spec[namespace] = [...new Set([...sections, ...(additions[namespace] ?? [])])];
  }
  for (const [namespace, sections] of Object.entries(additions)) {
    if (!(namespace in spec)) spec[namespace] = [...sections];
  }
  return spec;
}

export function buildScopedMessages(
  catalogs: Record<string, MessageCatalog> | undefined,
  spec: Record<string, readonly string[]>,
): Record<string, MessageCatalog> {
  return Object.fromEntries(
    Object.entries(spec).map(([namespace, sections]) => [
      namespace,
      pickCatalogSections(catalogs?.[namespace], sections),
    ]),
  );
}

export async function loadCatalog(locale: Locale, namespace: string): Promise<MessageCatalog> {
  const load = catalogLoaders[locale][namespace];
  if (!load) throw new Error(`Unknown i18n namespace: ${namespace}`);
  return (await load()).default;
}

export async function loadMessages(locale: Locale, namespaces?: readonly string[]): Promise<Record<string, MessageCatalog>> {
  const selectedNamespaces = namespaces ?? DEFAULT_NAMESPACES;
  const entries = await Promise.all(selectedNamespaces.map(async (namespace) => {
    return [namespace, await loadCatalog(locale, namespace)] as const;
  }));
  return Object.fromEntries(entries);
}
