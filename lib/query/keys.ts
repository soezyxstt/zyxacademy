import type { Locale } from "@/lib/i18n/locale";
import type { QueryKey } from "@tanstack/react-query";

const root = ["zyx"] as const;
const account = (userId: string) => [...root, "account", userId] as const;
const scope = (userId?: string | null) => (userId ? account(userId) : ([...root, "session"] as const));
const student = (userId: string) => [...account(userId), "student"] as const;
const quizzes = (userId: string) => [...account(userId), "quizzes"] as const;
const articles = (userId: string) => [...account(userId), "articles"] as const;
const flashcards = (userId: string) => [...account(userId), "flashcards"] as const;
const admin = (userId: string) => [...account(userId), "admin"] as const;
const discussions = (userId: string) => [...account(userId), "discussions"] as const;
const tutor = (userId?: string | null) => [...scope(userId), "tutor"] as const;
const notifications = (userId?: string | null) => [...scope(userId), "notifications"] as const;
const social = (userId?: string | null) => [...scope(userId), "social"] as const;
const gamification = (userId?: string | null) => [...scope(userId), "gamification"] as const;
const videos = (userId?: string | null) => [...scope(userId), "videos"] as const;
const coding = (userId?: string | null) => [...scope(userId), "coding"] as const;
const live = (userId?: string | null) => [...scope(userId), "live"] as const;
const pka = (userId?: string | null) => [...scope(userId), "pka"] as const;
const schedule = (userId?: string | null) => [...scope(userId), "schedule"] as const;

type Filters = Readonly<Record<string, string | number | boolean | null | undefined>>;

/** Keys describe the response owner, domain and every input that changes it. */
export const queryKeys = {
  all: root,
  account,
  auth: {
    savedAccounts: (userId: string) => [...account(userId), "auth", "saved-accounts"] as const,
    sessions: (userId?: string | null) => [...scope(userId), "auth", "sessions"] as const,
    credentials: (userId?: string | null) => [...scope(userId), "auth", "credentials"] as const,
    mutation: (action: string, userId?: string | null) => [...scope(userId), "auth", "mutation", action] as const,
  },
  public: {
    all: [...root, "public"] as const,
    pricing: () => [...root, "public", "pricing-discounts"] as const,
    formSubmit: (formId: string) => [...root, "public", "forms", formId, "submit"] as const,
    locale: () => [...root, "public", "locale"] as const,
  },
  student: {
    all: student,
    today: (userId: string) => [...student(userId), "today"] as const,
    completeToday: (userId: string) => [...student(userId), "today", "complete"] as const,
    interventions: (userId: string) => [...student(userId), "interventions"] as const,
    enrollments: (userId: string, locale: Locale = "id") => [...student(userId), "enrollments", ...(locale === "en" ? ["en"] : [])] as const,
    course: (userId: string, courseId: string, locale: Locale = "id") => [...student(userId), "course", courseId, ...(locale === "en" ? ["en"] : [])] as const,
    studyPaths: (userId: string) => [...student(userId), "study-path"] as const,
    studyPath: (userId: string, courseId: string, days?: number) => [...student(userId), "study-path", courseId, { days: days ?? null }] as const,
    profile: (userId?: string | null) => [...scope(userId), "student", "profile"] as const,
    groups: (userId?: string | null) => [...scope(userId), "student", "groups"] as const,
    feedback: (userId?: string | null) => [...scope(userId), "student", "feedback"] as const,
    solutions: (collectionId: string, userId?: string | null) => [...scope(userId), "student", "solutions", collectionId] as const,
    schedule: (weekStart: string, userId?: string | null) => [...scope(userId), "student", "schedule", weekStart] as const,
    scheduleAll: (userId?: string | null) => [...scope(userId), "student", "schedule"] as const,
  },
  quizzes: {
    all: quizzes,
    attempt: (userId: string, attemptId: string, locale?: Locale) => [...quizzes(userId), "attempt", attemptId, ...(locale ? [locale] : [])] as const,
    analytics: (userId: string, attemptId: string, locale?: Locale) => [...quizzes(userId), "analytics", attemptId, ...(locale ? [locale] : [])] as const,
    submit: (userId: string, attemptId: string) => [...quizzes(userId), "submit", attemptId] as const,
  },
  articles: {
    all: articles,
    progress: (userId: string, articleId: string, version: number) => [...articles(userId), "progress", articleId, version] as const,
  },
  materials: {
    all: (userId: string) => [...account(userId), "materials"] as const,
    progress: (userId: string, materialId: string) => [...account(userId), "materials", "progress", materialId] as const,
    summary: (userId: string, chapterId: string, locale?: Locale) => [...account(userId), "materials", "summary", chapterId, ...(locale ? [locale] : [])] as const,
    mutation: (action: string, courseId?: string, userId?: string | null) => [...scope(userId), "materials", "mutation", action, ...(courseId ? [courseId] : [])] as const,
  },
  flashcards: {
    all: flashcards,
    sets: (userId: string, courseId: string) => [...flashcards(userId), "sets", courseId] as const,
    due: (userId: string, courseId: string) => [...flashcards(userId), "due", courseId] as const,
    mutation: (action: string, courseId?: string, userId?: string | null) => [...scope(userId), "flashcards", "mutation", action, ...(courseId ? [courseId] : [])] as const,
  },
  discussions: {
    all: discussions,
    threadLists: (userId: string) => [...discussions(userId), "thread-lists"] as const,
    countsAll: (userId: string) => [...discussions(userId), "counts"] as const,
    counts: (userId: string, courseId?: string) => [...discussions(userId), "counts", { courseId: courseId ?? null }] as const,
    mutation: (action: string, userId?: string | null) => [...scope(userId), "discussions", "mutation", action] as const,
  },
  zyra: {
    allowance: (userId: string, courseId?: string) => [...account(userId), "zyra", "allowance", { courseId: courseId ?? null }] as const,
    proposalsAll: (userId: string) => [...account(userId), "zyra", "proposals"] as const,
    proposals: (userId: string, courseId?: string) => [...account(userId), "zyra", "proposals", { courseId: courseId ?? null }] as const,
  },
  tutor: {
    all: tutor,
    materials: (courseId: string, userId?: string | null) => [...tutor(userId), "materials", courseId] as const,
    quizTemplates: (courseId: string, userId?: string | null) => [...tutor(userId), "quiz-templates", courseId] as const,
    questionBank: (courseId: string, userId?: string | null) => [...tutor(userId), "question-bank", courseId] as const,
    tryouts: (courseId: string, userId?: string | null) => [...tutor(userId), "tryouts", courseId] as const,
    grading: (courseId: string, userId?: string | null) => [...tutor(userId), "grading", courseId] as const,
    schedule: (userId?: string | null) => [...tutor(userId), "schedule"] as const,
    analytics: (courseId: string, userId?: string | null) => [...tutor(userId), "analytics", courseId] as const,
  },
  schedule: {
    all: schedule,
    mutation: (action: string, userId?: string | null) => [...schedule(userId), "mutation", action] as const,
  },
  notifications: {
    all: notifications,
    preferences: (userId?: string | null) => [...notifications(userId), "preferences"] as const,
    quietHours: (userId?: string | null) => [...notifications(userId), "quiet-hours"] as const,
    history: (userId?: string | null) => [...notifications(userId), "history"] as const,
    unread: (userId?: string | null) => [...notifications(userId), "unread"] as const,
    pushToken: (userId?: string | null) => [...notifications(userId), "push-token"] as const,
    mutation: (action: string, userId?: string | null) => [...notifications(userId), "mutation", action] as const,
  },
  social: {
    all: social,
    followList: (userId?: string | null, direction?: string) => [...social(userId), "follow-list", ...(direction ? [direction] : [])] as const,
    settings: (userId?: string | null) => [...social(userId), "settings"] as const,
    mutation: (action: string, userId?: string | null) => [...social(userId), "mutation", action] as const,
  },
  gamification: {
    all: gamification,
    cosmetics: (userId?: string | null) => [...gamification(userId), "cosmetics"] as const,
    rewards: (userId?: string | null) => [...gamification(userId), "rewards"] as const,
    pet: (userId?: string | null) => [...gamification(userId), "pet"] as const,
    mutation: (action: string, userId?: string | null) => [...gamification(userId), "mutation", action] as const,
  },
  videos: {
    all: videos,
    playlists: (courseId: string, userId?: string | null) => [...videos(userId), "playlists", courseId] as const,
    list: (courseId: string, userId?: string | null) => [...videos(userId), "list", courseId] as const,
    mutation: (action: string, courseId?: string, userId?: string | null) => [...videos(userId), "mutation", action, ...(courseId ? [courseId] : [])] as const,
  },
  coding: {
    all: coding,
    submissions: (courseId: string, problemId: string, userId?: string | null) => [...coding(userId), "submissions", courseId, problemId] as const,
    history: (courseId: string, problemId: string, surface: string, userId?: string | null) => [...coding(userId), "history", courseId, problemId, surface] as const,
  },
  live: {
    all: live,
    sessions: (courseId?: string, userId?: string | null) => [...live(userId), "sessions", ...(courseId ? [courseId] : [])] as const,
    mutation: (action: string, userId?: string | null) => [...live(userId), "mutation", action] as const,
  },
  pka: {
    all: pka,
    announcements: (userId?: string | null) => [...pka(userId), "announcements"] as const,
    registrations: (userId?: string | null) => [...pka(userId), "registrations"] as const,
    schedules: (userId?: string | null) => [...pka(userId), "schedules"] as const,
  },
  admin: {
    all: admin,
    opsMetrics: (userId: string) => [...admin(userId), "ops-metrics"] as const,
    zyraOps: (userId: string) => [...admin(userId), "zyra-ops"] as const,
    analytics: (userId: string) => [...admin(userId), "analytics"] as const,
    usage: (userId: string, days: number) => [...admin(userId), "analytics", "usage", { days }] as const,
    keyDiagnostics: (userId: string) => [...admin(userId), "key-diagnostics"] as const,
    productsAll: (userId: string) => [...admin(userId), "products"] as const,
    products: (userId: string, filters: Filters) => [...admin(userId), "products", filters] as const,
    leaderboard: (userId: string, filters: Filters) => [...admin(userId), "leaderboard", filters] as const,
    links: (userId?: string | null) => [...scope(userId), "admin", "links"] as const,
    shortLinks: (userId?: string | null) => [...scope(userId), "admin", "short-links"] as const,
    meetRecords: (userId?: string | null) => [...scope(userId), "admin", "meet", "records"] as const,
    meetUsers: (userId?: string | null) => [...scope(userId), "admin", "meet", "users"] as const,
    generationJobs: (userId?: string | null) => [...scope(userId), "admin", "generation-jobs"] as const,
    mediaAll: (userId?: string | null) => [...scope(userId), "admin", "media"] as const,
    media: (prefix: string, search: string, userId?: string | null) => [...scope(userId), "admin", "media", { prefix, search }] as const,
    storageAll: (userId?: string | null) => [...scope(userId), "admin", "storage"] as const,
    storage: (prefix: string, search: string, userId?: string | null) => [...scope(userId), "admin", "storage", { prefix, search }] as const,
    mutation: (domain: string, action: string, userId?: string | null) => [...scope(userId), "admin", domain, "mutation", action] as const,
  },
};

export function queryAccountId(key: QueryKey): string | undefined {
  return key[0] === root[0] && key[1] === "account" && typeof key[2] === "string" ? key[2] : undefined;
}

export function isSessionScopedKey(key: QueryKey): boolean {
  return key[0] === root[0] && key[1] === "session";
}
