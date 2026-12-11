import { canonicalDiktatDisplayTitle } from "@/lib/student/diktat-display-title";
import { courseDiktatPdfPath } from "@/lib/student/diktat-pdf";
import { getAppLocale } from "@/lib/i18n/server";
import type { Locale } from "@/lib/i18n/locale";
import { studyText } from "@/lib/study/presentation";
import { currentCanonicalChapterEdition } from "@/lib/student/current-canonical-chapter-edition";
import { cache } from "react";
import { db } from "@/db";
import {
  aiMaterialInstances,
  websiteMaterials,
  diktats,
  progress as progressTable,
  quizTemplates,
  exams,
  studentQuizAttempts,
  submissions,
  user,
  chapters as chaptersTable,
  studentMaterialProgress,
  bab,
  diktatMateri,
  artikel,
  courseMaterials,
  cakupanAsesmen,
  soal,
} from "@/db/schema";
import { eq, and, desc, asc, notLike, inArray, ne, or } from "drizzle-orm";
import { filterLeaderboardEligibleAttempts } from "@/lib/student/course-leaderboard";
// Fixture imports removed
import {
  getCanonicalPublishedArticlesForCourse as getCanonicalPublishedArticlesForCourseRaw,
  getCanonicalPublishedArticle as getCanonicalPublishedArticleRaw,
  getCanonicalPublishedTextProduct as getCanonicalPublishedTextProductRaw,
  fetchSharedCanonicalArticle,
  fetchSharedCourseArticlesData,
  findCanonicalMataKuliah as findCanonicalMataKuliahRaw,
} from "@/lib/articles/structured-repository";
import {
  isStudentEnrolled,
  resolveStudentCourse as resolveStudentCourseRaw,
  listStudentCourses,
  type StudentCourseRecord,
} from "@/lib/student/course-catalog";
import {
  hasChapterScopeWithin,
  resolveCourseAccess,
  type CourseAccessResult,
  type ResolveCourseAccessInput,
  type CourseAccessDbExecutor,
} from "@/lib/student/course-access";
import { buildCourseTermIndex, type TermIndexEntry } from "@/lib/term-index";

/**
 * True when the user holds an active enrollment for the course. Access control
 * source of truth for course-scoped features (e.g. the Zyra tutor). Validates
 * that the enrollment is active and not expired via `isStudentEnrolled`.
 */
export async function isEnrolled(userId: string, courseId: string): Promise<boolean> {
  return isStudentEnrolled(userId, courseId);
}

export type StudentCourseAccessTier = "free" | "standard";

export type StudentCourseAccess = {
  courseId: string;
  canonicalCourseId: string | null;
  legacyCourseId: string | null;
  tier: StudentCourseAccessTier;
  isEnrolled: boolean;
  hasFullContentAccess: boolean;
  /** IDs of the first published chapter, including canonical and legacy aliases. */
  freeChapterIds: string[];
  /** Full server-resolved policy, retained for callers that need capabilities. */
  policy: CourseAccessResult;
};

/**
 * Resolves the student content lane and the immutable Free chapter scope.
 *
 * This is intentionally server-side and delegates course identity, enrollment,
 * demo selection, and chapter scope to the central resolver. The compatibility
 * shape is kept for existing student read models while the migration settles.
 */

// React memoization belongs in web consumers, outside the Deno dependency graph.

/**
 * Request-scoped deduplicated course access resolver for Next.js / RSC consumers.
 * Caches by primitive keys (courseId, userId, roleHint, nowMs) to deduplicate calls
 * with separate object literal inputs, preserving user isolation and custom executors.
 */
const cachedResolveCourseAccessPrimitive = cache(
  async (
    courseId: string,
    userId: string,
    roleHint: string,
    nowMs: number | undefined,
  ): Promise<CourseAccessResult> => {
    return resolveCourseAccess({
      courseId,
      userId: userId || undefined,
      roleHint: roleHint || undefined,
      now: typeof nowMs === "number" ? new Date(nowMs) : undefined,
    });
  },
);

export async function getCachedCourseAccess(
  input: ResolveCourseAccessInput,
  executor?: CourseAccessDbExecutor,
): Promise<CourseAccessResult> {
  if (executor) {
    return resolveCourseAccess(input, executor);
  }
  const courseId = typeof input.courseId === "string" ? input.courseId.trim() : "";
  const userId = typeof input.userId === "string" ? input.userId.trim() : "";
  const roleHint = typeof input.roleHint === "string" ? input.roleHint.trim() : "";
  const nowMs = input.now instanceof Date ? input.now.getTime() : undefined;
  return cachedResolveCourseAccessPrimitive(courseId, userId, roleHint, nowMs);
}

/**
 * Request-scoped deduplicated course term index builder for RSC reader surfaces.
 */
const getCourseTermIndexCached = cache(async (cleanCourseId: string): Promise<TermIndexEntry[]> => {
  return buildCourseTermIndex(cleanCourseId);
});

export async function getCourseTermIndex(courseId: string): Promise<TermIndexEntry[]> {
  if (!courseId || typeof courseId !== "string" || !courseId.trim()) return [];
  return getCourseTermIndexCached(courseId.trim());
}

/**
 * Request-scoped deduplicated student course resolver and catalog list for RSC consumers.
 */
const resolveStudentCourseCached = cache(
  async (cleanCourseId: string, locale: Locale): Promise<StudentCourseRecord | null> => {
    return resolveStudentCourseRaw(cleanCourseId, locale);
  },
);

export async function resolveStudentCourse(
  courseId: string,
  locale: Locale = "id",
): Promise<StudentCourseRecord | null> {
  const clean = typeof courseId === "string" ? courseId.trim() : "";
  if (!clean) return null;
  return resolveStudentCourseCached(clean, locale);
}

const getStudentCoursesCached = cache(async (locale: Locale): Promise<StudentCourseRecord[]> => {
  return listStudentCourses(locale);
});

export async function getStudentCourses(): Promise<StudentCourseRecord[]> {
  return getStudentCoursesCached(await getAppLocale());
}

/**
 * Request-scoped deduplicated canonical article fetchers for Next.js RSC reader & metadata.
 */
const cachedFetchSharedCanonicalArticle = cache(fetchSharedCanonicalArticle);
const cachedFetchSharedCourseArticlesData = cache(fetchSharedCourseArticlesData);
const cachedGetCanonicalPublishedTextProduct = cache(getCanonicalPublishedTextProductRaw);
const cachedFindCanonicalMataKuliah = cache(findCanonicalMataKuliahRaw);

export async function getCachedCanonicalPublishedArticle(
  courseId: string,
  articleIdOrSlug: string,
  userId?: string,
) {
  return getCanonicalPublishedArticleRaw(courseId, articleIdOrSlug, userId, cachedFetchSharedCanonicalArticle, { locale: await getAppLocale() });
}

export async function getCachedCanonicalPublishedArticlesForCourse(
  courseId: string,
  userId?: string,
) {
  return getCanonicalPublishedArticlesForCourseRaw(courseId, userId, cachedFetchSharedCourseArticlesData, await getAppLocale());
}

export async function getCachedCanonicalPublishedTextProduct(
  courseId: string,
  productId: string,
  locale?: Locale,
) {
  return cachedGetCanonicalPublishedTextProduct(courseId, productId, locale ?? await getAppLocale());
}

export async function getCachedCanonicalMataKuliah(courseId: string) {
  return cachedFindCanonicalMataKuliah(courseId);
}

export const getCanonicalPublishedArticle = getCachedCanonicalPublishedArticle;
export const getCanonicalPublishedArticlesForCourse = getCachedCanonicalPublishedArticlesForCourse;
export const getCanonicalPublishedTextProduct = getCachedCanonicalPublishedTextProduct;
export const findCanonicalMataKuliah = getCachedCanonicalMataKuliah;

const getStudentCourseAccessCached = cache(
  async (
    userId: string,
    courseId: string,
  ): Promise<StudentCourseAccess | null> => {
    const policy = await getCachedCourseAccess({ courseId, userId, roleHint: "murid" });
    if (!policy.isAuthenticated || !policy.hasCourseAccess || policy.tier === "anonymous") return null;

    return {
      courseId: policy.courseId ?? courseId,
      canonicalCourseId: policy.canonicalCourseId,
      legacyCourseId: policy.legacyCourseId,
      tier: policy.tier === "free" ? "free" : "standard",
      isEnrolled: policy.isEnrolled,
      hasFullContentAccess: policy.hasFullContentAccess,
      freeChapterIds: policy.freeChapterIds,
      policy,
    };
  },
);

export async function getStudentCourseAccess(
  userId: string,
  courseId: string,
): Promise<StudentCourseAccess | null> {
  return getStudentCourseAccessCached(userId, courseId);
}

export function isFreeChapterScoped(
  chapterIds: readonly (string | null | undefined)[] | null | undefined,
  freeChapterIds: ReadonlySet<string> | readonly string[],
): boolean {
  return hasChapterScopeWithin(chapterIds, freeChapterIds instanceof Set ? [...freeChapterIds] : freeChapterIds);
}

export const FREE_QUIZ_CATEGORIES: ReadonlySet<string> = new Set([
  "daily",
  "weekly",
  "chapter",
]);

export function parseQuizSelectionRules(raw: unknown): Record<string, unknown> {
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? parsed as Record<string, unknown>
        : {};
    } catch {
      return {};
    }
  }
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
}

/** Reads the one explicit chapter-scope shape accepted by Free quizzes. */
export function extractFreeQuizChapterScope(raw: unknown): string[] | null {
  const rules = parseQuizSelectionRules(raw);
  const keys = ["chapterId", "chapterIds", "chapters", "chapter_ids"];
  const values = keys
    .filter((key) => Object.prototype.hasOwnProperty.call(rules, key))
    .map((key) => rules[key]);
  if (values.length !== 1) return null;

  const value = values[0];
  const refs = typeof value === "string" ? [value] : Array.isArray(value) ? value : [];
  if (refs.length < 1 || refs.length > 2 || refs.some((ref) => typeof ref !== "string")) return null;

  const chapterIds = refs.map((ref) => ref.trim());
  if (chapterIds.some((chapterId) => !chapterId)) return null;
  return [...new Set(chapterIds)];
}

type FreeQuizTemplate = Pick<
  typeof quizTemplates.$inferSelect,
  "category" | "visibility" | "status" | "selectionRules"
>;

export function normalizeChapterIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((chapterId): chapterId is string => typeof chapterId === "string")
    .map((chapterId) => chapterId.trim())
    .filter(Boolean);
}

/**
 * The shared Free quiz predicate used by course catalog, detail, and attempt
 * boundaries. It is deliberately fail-closed for malformed or broad rules.
 */
export function isFreeQuizTemplate(
  template: FreeQuizTemplate,
  freeChapterIds: ReadonlySet<string> | readonly string[],
): boolean {
  if (template.status !== "published") return false;
  if (template.visibility !== "free") return false;
  if (!FREE_QUIZ_CATEGORIES.has(template.category)) return false;

  const rules = parseQuizSelectionRules(template.selectionRules);
  const assessmentTypes = [rules.assessmentType, rules.assessment_type]
    .filter((value) => value !== undefined);
  if (assessmentTypes.some((value) => value !== "quiz")) return false;

  const chapterIds = extractFreeQuizChapterScope(rules);
  return chapterIds !== null && hasChapterScopeWithin(chapterIds, freeChapterIds);
}

export type StudentMaterialAccess = {
  access: StudentCourseAccess;
  chapterIds: string[];
  /** Free may read only Article and Diktat products, never generic PDFs. */
  contentKind: "article" | "diktat" | "other";
};

/** Resolves a published material to its course and chapter scope for writes. */
export async function getStudentMaterialAccess(
  userId: string,
  materialId: string,
): Promise<StudentMaterialAccess | null> {
  const [
    [canonicalArticle],
    [canonicalDiktat],
    [webMaterial],
    [legacyDiktat],
    [legacyMaterial],
    [aiMaterial],
  ] = await Promise.all([
    db
      .select({ courseId: artikel.mataKuliahId, chapterId: artikel.babId })
      .from(artikel)
      .where(and(eq(artikel.id, materialId), eq(artikel.status, "published")))
      .limit(1),
    db
      .select({ courseId: diktatMateri.mataKuliahId, chapterId: diktatMateri.babId, legacyChapterId: bab.legacyChapterId })
      .from(diktatMateri)
      .leftJoin(bab, eq(diktatMateri.babId, bab.id))
      .where(and(eq(diktatMateri.id, materialId), eq(diktatMateri.status, "published")))
      .limit(1),
    db
      .select({ courseId: websiteMaterials.courseId, chapterId: websiteMaterials.chapterId })
      .from(websiteMaterials)
      .where(and(eq(websiteMaterials.id, materialId), eq(websiteMaterials.status, "published")))
      .limit(1),
    db
      .select({ courseId: diktats.courseId, chapterIds: diktats.chapterIds })
      .from(diktats)
      .where(and(eq(diktats.id, materialId), eq(diktats.status, "ready")))
      .limit(1),
    db
      .select({ courseId: courseMaterials.courseId, chapterIds: courseMaterials.chapterIds })
      .from(courseMaterials)
      .where(eq(courseMaterials.id, materialId))
      .limit(1),
    db
      .select({ courseId: aiMaterialInstances.courseId, chapterIds: aiMaterialInstances.chapterIds })
      .from(aiMaterialInstances)
      .where(and(eq(aiMaterialInstances.id, materialId), notLike(aiMaterialInstances.title, "[DRAF]%")))
      .limit(1),
  ]);

  if (canonicalArticle) {
    const access = await getStudentCourseAccess(userId, canonicalArticle.courseId);
    return access
      ? { access, chapterIds: canonicalArticle.chapterId ? [canonicalArticle.chapterId] : [], contentKind: "article" }
      : null;
  }

  if (canonicalDiktat) {
    const access = await getStudentCourseAccess(userId, canonicalDiktat.courseId);
    return access
      ? {
          access,
          chapterIds: [canonicalDiktat.chapterId, canonicalDiktat.legacyChapterId].filter((id): id is string => Boolean(id)),
          contentKind: "diktat",
        }
      : null;
  }

  if (webMaterial) {
    const access = await getStudentCourseAccess(userId, webMaterial.courseId);
    return access ? { access, chapterIds: [webMaterial.chapterId], contentKind: "article" } : null;
  }

  if (legacyDiktat) {
    const access = await getStudentCourseAccess(userId, legacyDiktat.courseId);
    return access
      ? {
          access,
          chapterIds: Array.isArray(legacyDiktat.chapterIds) ? legacyDiktat.chapterIds : [],
          contentKind: "diktat",
        }
      : null;
  }

  if (legacyMaterial) {
    const access = await getStudentCourseAccess(userId, legacyMaterial.courseId);
    return access
      ? {
          access,
          chapterIds: Array.isArray(legacyMaterial.chapterIds) ? legacyMaterial.chapterIds : [],
          contentKind: "other",
        }
      : null;
  }

  if (aiMaterial) {
    const access = await getStudentCourseAccess(userId, aiMaterial.courseId);
    return access
      ? {
          access,
          chapterIds: Array.isArray(aiMaterial.chapterIds) ? aiMaterial.chapterIds : [],
          contentKind: "article",
        }
      : null;
  }

  return null;
}

const getCourseCached = cache(async (id: string, locale: Locale) => {
  const course = await resolveStudentCourse(id, locale);
  return course
    ? {
        id: course.id,
        canonicalId: course.canonicalId,
        legacyId: course.legacyId,
        title: course.title,
        category: course.category,
        description: course.description,
      }
    : undefined;
});

export async function getCourse(id: string, locale?: Locale) {
  return getCourseCached(id, locale ?? await getAppLocale());
}

export type AssembleCourseMaterialsInput = {
  locale?: Locale;
  courseId: string;
  canonicalArticles: ReadonlyArray<{
    id: string;
    title: string;
    babId: string | null;
    chapterId: string | null;
    legacyChapterId: string | null;
    totalEstimatedReadingMinutes: number;
    completed: boolean;
    completionPercent: number;
  }>;
  canonicalDiktats: ReadonlyArray<{
    id: string;
    title: string;
    translations?: typeof diktatMateri.$inferSelect["translations"];
    mataKuliahId?: string;
    chapterTitle?: string | null;
    chapterOrder?: number | null;
    examScope?: object | null;
    fileKey: string | null;
    englishPdf?: boolean;
    babId: string | null;
    legacyChapterId: string | null;
    updatedAt?: Date | null;
  }>;
  courseDiktats: ReadonlyArray<{
    id: string;
    title: string;
    fileUrl: string | null;
    updatedAt?: Date | null;
    chapterIds: unknown;
  }>;
  dbMaterials: ReadonlyArray<{
    id: string;
    title: string;
    chapterIds: unknown;
  }>;
  webMaterials: ReadonlyArray<{
    id: string;
    title: string;
    chapterId: string;
  }>;
  completedSet: ReadonlySet<string>;
  studentAccess: StudentCourseAccess | null;
};

export function assembleCourseMaterialRows({
  courseId,
  locale = "id",
  canonicalArticles,
  canonicalDiktats,
  courseDiktats,
  dbMaterials,
  webMaterials,
  completedSet,
  studentAccess,
}: AssembleCourseMaterialsInput) {
  const canDownloadDiktat = Boolean(studentAccess?.policy.capabilities.canDownloadDiktat);

  const canonicalChapterIds = new Set(
    canonicalArticles.flatMap((article) => [article.babId, article.chapterId, article.legacyChapterId].filter((id): id is string => Boolean(id))),
  );
  const canonicalDiktatChapterIds = new Set(
    canonicalDiktats.flatMap((diktat) => [diktat.babId, diktat.legacyChapterId].filter((id): id is string => Boolean(id))),
  );

  const mappedCanonicalArticles = canonicalArticles.map((article) => ({
    id: article.id,
    courseId,
    chapterId: article.chapterId,
    title: article.title,
    kind: "article" as const,
    docCategory: "materi" as const,
    fileSize: `${article.totalEstimatedReadingMinutes} menit baca`,
    completed: article.completed || completedSet.has(article.id),
    completionPercent: completedSet.has(article.id) ? 100 : article.completionPercent,
    isPastYear: false,
    isPreview: false,
    chapterIds: [article.chapterId, article.babId, article.legacyChapterId].filter((id): id is string => Boolean(id)),
  }));

  const mappedCanonicalDiktats = canonicalDiktats.map((diktat) => ({
    id: diktat.id,
    courseId,
    chapterId: diktat.legacyChapterId ?? diktat.babId,
    title: studyText(locale, canonicalDiktatDisplayTitle(diktat.title, { ...diktat, courseId: diktat.mataKuliahId }), diktat.translations, "title"),
    kind: "article" as const,
    docCategory: "diktat" as const,
    completed: completedSet.has(diktat.id),
    completionPercent: completedSet.has(diktat.id) ? 100 : 0,
    isPastYear: false,
    isPreview: false,
    url: diktat.fileKey
      ? courseDiktatPdfPath(courseId, diktat.id, canDownloadDiktat, diktat.englishPdf ? "en" : "id")
      : undefined,
    chapterIds: [diktat.babId, diktat.legacyChapterId].filter((id): id is string => Boolean(id)),
  }));

  const mappedDiktats = courseDiktats.filter((diktat) => {
    const chapterIds = normalizeChapterIds(diktat.chapterIds);
    return !chapterIds.some((chapterId) => canonicalDiktatChapterIds.has(chapterId));
  }).map((d) => ({
    id: d.id,
    courseId,
    title: d.title,
    kind: "pdf" as const,
    docCategory: "diktat" as const,
    fileSize: "PDF File",
    completed: completedSet.has(d.id),
    isPastYear: false,
    isPreview: true,
    url: d.fileUrl
      ? `/api/courses/${encodeURIComponent(courseId)}/diktats/${encodeURIComponent(d.id)}/pdf${canDownloadDiktat ? "?download=1" : ""}`
      : undefined,
    chapterIds: normalizeChapterIds(d.chapterIds),
  }));

  const mappedDb = dbMaterials.filter((material) => {
    const chapterIds = normalizeChapterIds(material.chapterIds);
    return !chapterIds.some((chapterId) => canonicalChapterIds.has(chapterId));
  }).map((m) => ({
    id: m.id,
    courseId,
    title: m.title.replace(/^\[DRAF\]\s*/, ""),
    kind: "article" as const,
    docCategory: "materi" as const,
    fileSize: "Disusun otomatis",
    completed: completedSet.has(m.id),
    isPastYear: false,
    isPreview: true,
    chapterIds: normalizeChapterIds(m.chapterIds),
  }));

  const mappedWeb = webMaterials.filter((material) => !canonicalChapterIds.has(material.chapterId)).map((m) => ({
    id: m.id,
    courseId,
    chapterId: m.chapterId,
    title: m.title,
    kind: "article" as const,
    docCategory: "materi" as const,
    fileSize: "Disusun otomatis",
    completed: completedSet.has(m.id),
    isPastYear: false,
    isPreview: true,
    chapterIds: m.chapterId ? [m.chapterId] : [],
  }));

  const allMaterials = [...mappedCanonicalArticles, ...mappedCanonicalDiktats, ...mappedDiktats, ...mappedDb, ...mappedWeb];
  if (studentAccess?.tier === "free" && !studentAccess.hasFullContentAccess) {
    return allMaterials.filter((material) => {
      const isFreeProduct = material.kind === "article" || material.docCategory === "diktat";
      return isFreeProduct && isFreeChapterScoped(material.chapterIds, studentAccess.freeChapterIds);
    });
  }
  return allMaterials;
}

export async function getCourseMaterials(courseId: string, studentId?: string, preloadedCompletedSet?: Set<string>) {
  const [course, studentAccess] = await Promise.all([
    resolveStudentCourse(courseId),
    studentId ? getStudentCourseAccess(studentId, courseId) : Promise.resolve(null),
  ]);
  if (studentId && !studentAccess) return [];

  const legacyCourseId = course?.legacyId ?? courseId;
  const canonicalCourseId = course?.canonicalId;

  const [canonicalArticles, dbMaterials, webMaterials, courseDiktats, canonicalDiktats] = await Promise.all([
    getCachedCanonicalPublishedArticlesForCourse(courseId, studentId),
    // AI material instances (active only ; drafts and archived stay hidden)
    db
      .select({
        id: aiMaterialInstances.id,
        title: aiMaterialInstances.title,
        chapterIds: aiMaterialInstances.chapterIds,
      })
      .from(aiMaterialInstances)
      .where(and(eq(aiMaterialInstances.courseId, legacyCourseId), notLike(aiMaterialInstances.title, "[DRAF]%"))),
    // Website materials (published AST articles, linked 1:1 with chapters)
    db
      .select({
        id: websiteMaterials.id,
        title: websiteMaterials.title,
        chapterId: websiteMaterials.chapterId,
      })
      .from(websiteMaterials)
      .where(and(eq(websiteMaterials.courseId, legacyCourseId), eq(websiteMaterials.status, "published"))),
    // Diktats
    db
      .select({
        id: diktats.id,
        title: diktats.title,
        fileUrl: diktats.fileUrl,
        updatedAt: diktats.updatedAt,
        chapterIds: diktats.chapterIds,
      })
      .from(diktats)
      .where(and(eq(diktats.courseId, legacyCourseId), eq(diktats.status, "ready"))),
    canonicalCourseId
      ? db
          .select({
            id: diktatMateri.id,
            title: diktatMateri.title,
            mataKuliahId: diktatMateri.mataKuliahId,
            chapterTitle: bab.title,
            chapterOrder: bab.orderIndex,
            examScope: diktatMateri.examScope,
            fileKey: diktatMateri.fileKey,
            babId: diktatMateri.babId,
            legacyChapterId: bab.legacyChapterId,
            updatedAt: diktatMateri.updatedAt,
          })
          .from(diktatMateri)
          .innerJoin(bab, eq(diktatMateri.babId, bab.id))
          .where(and(eq(diktatMateri.mataKuliahId, canonicalCourseId), eq(diktatMateri.status, "published"), currentCanonicalChapterEdition("diktat")))
      : Promise.resolve([]),
  ]);

  // User progress - bounded to course material IDs or preloaded set to eliminate full table scans (P1-10)
  let completedSet = new Set<string>();
  if (preloadedCompletedSet) {
    completedSet = preloadedCompletedSet;
  } else if (studentId) {
    const courseMaterialIds = [
      ...dbMaterials.map((m) => m.id),
      ...webMaterials.map((m) => m.id),
      ...courseDiktats.map((d) => d.id),
      ...canonicalDiktats.map((d) => d.id),
      ...canonicalArticles.map((a) => a.id),
    ];
    if (courseMaterialIds.length > 0) {
      const progressRecords = await db
        .select({ materialId: progressTable.materialId })
        .from(progressTable)
        .where(
          and(
            eq(progressTable.userId, studentId),
            eq(progressTable.status, "completed"),
            inArray(progressTable.materialId, courseMaterialIds)
          )
        );
      completedSet = new Set(
        progressRecords
          .map((p) => p.materialId)
          .filter((id): id is string => id !== null)
      );
    }
  }

  return assembleCourseMaterialRows({
    courseId,
    canonicalArticles,
    canonicalDiktats,
    courseDiktats,
    dbMaterials,
    webMaterials,
    completedSet,
    studentAccess,
  });
}

export type ChapterOutlineItem = {
  id: string;
  title: string;
  orderIndex: number;
  canonicalId?: string | null;
  legacyChapterId?: string | null;
  materialId: string | null;
  hasMaterial: boolean;
  completed: boolean;
  completionPercent: number;
};

/**
 * Published chapters for a course, each linked to its published website
 * material (if any) and the student's completion state. Powers the course
 * overview syllabus outline. Returns [] when the course has no published
 * chapters yet.
 */
const getCourseChapterOutlineCached = cache(
  async (
    courseId: string,
    studentId: string | undefined,
    locale: Locale,
  ): Promise<ChapterOutlineItem[]> => {
  const [course, studentAccess] = await Promise.all([
    resolveStudentCourse(courseId),
    studentId ? getStudentCourseAccess(studentId, courseId) : Promise.resolve(null),
  ]);
  if (studentId && !studentAccess) return [];

  const legacyCourseId = course?.legacyId ?? courseId;
  const [canonicalRows, initialLegacyRows, canonicalArticles, webRows] = await Promise.all([
    course?.canonicalId
      ? db
          .select({
            id: bab.id,
            legacyChapterId: bab.legacyChapterId,
            title: bab.title,
            translations: bab.translations,
            orderIndex: bab.orderIndex,
          })
          .from(bab)
          .where(and(eq(bab.mataKuliahId, course.canonicalId), eq(bab.status, "active")))
          .orderBy(bab.orderIndex)
      : Promise.resolve([]),
    !course?.canonicalId
      ? db
          .select({ id: chaptersTable.id, title: chaptersTable.title, translations: chaptersTable.translations, orderIndex: chaptersTable.orderIndex })
          .from(chaptersTable)
          .where(and(eq(chaptersTable.courseId, legacyCourseId), eq(chaptersTable.status, "published")))
          .orderBy(chaptersTable.orderIndex)
      : Promise.resolve([]),
    getCachedCanonicalPublishedArticlesForCourse(courseId, studentId),
    db
      .select({ id: websiteMaterials.id, chapterId: websiteMaterials.chapterId })
      .from(websiteMaterials)
      .where(and(eq(websiteMaterials.courseId, legacyCourseId), eq(websiteMaterials.status, "published"))),
  ]);
  const legacyRows = course?.canonicalId && canonicalRows.length === 0
    ? await db
        .select({ id: chaptersTable.id, title: chaptersTable.title, translations: chaptersTable.translations, orderIndex: chaptersTable.orderIndex })
        .from(chaptersTable)
        .where(and(eq(chaptersTable.courseId, legacyCourseId), eq(chaptersTable.status, "published")))
        .orderBy(chaptersTable.orderIndex)
    : initialLegacyRows;
  const chapterRows = canonicalRows.length > 0
    ? canonicalRows.map((chapter) => ({
        id: chapter.legacyChapterId ?? chapter.id,
        canonicalId: chapter.id,
        title: studyText(locale, chapter.title, chapter.translations, "title"),
        orderIndex: chapter.orderIndex,
      }))
    : legacyRows.map(({ translations, ...chapter }) => ({ ...chapter, title: studyText(locale, chapter.title, translations, "title"), canonicalId: null }));

  if (chapterRows.length === 0) return [];

  const visibleChapterRows = studentAccess?.tier === "free" && !studentAccess.hasFullContentAccess
    ? chapterRows.filter((chapter) => isFreeChapterScoped(
        [chapter.id, "canonicalId" in chapter ? chapter.canonicalId : null],
        studentAccess.freeChapterIds,
      ))
    : chapterRows;

  const canonicalByChapter = new Map<string, (typeof canonicalArticles)[number]>();
  for (const article of canonicalArticles) {
    for (const chapterId of [article.babId, article.chapterId, article.legacyChapterId]) {
      if (chapterId && !canonicalByChapter.has(chapterId)) canonicalByChapter.set(chapterId, article);
    }
  }

  const materialByChapter = new Map(webRows.map((w) => [w.chapterId, w.id]));

  const completedSet = new Set<string>();
  const percentByMaterial = new Map<string, number>();

  if (studentId) {
    const matIds = webRows.map((w) => w.id);
    const outlineMaterialIds = [...new Set([...matIds, ...canonicalArticles.map((a) => a.id)])];
    const [progRows, legacyProgressRows] = await Promise.all([
      matIds.length > 0
        ? db
            .select({
              materialId: studentMaterialProgress.materialId,
              completionPercent: studentMaterialProgress.completionPercent,
            })
            .from(studentMaterialProgress)
            .where(
              and(
                eq(studentMaterialProgress.studentId, studentId),
                inArray(studentMaterialProgress.materialId, matIds)
              )
            )
        : Promise.resolve([]),
      outlineMaterialIds.length > 0
        ? db
            .select({ materialId: progressTable.materialId })
            .from(progressTable)
            .where(
              and(
                eq(progressTable.userId, studentId),
                eq(progressTable.status, "completed"),
                inArray(progressTable.materialId, outlineMaterialIds),
              )
            )
        : Promise.resolve([]),
    ]);
    for (const p of progRows) {
      percentByMaterial.set(p.materialId, p.completionPercent);
      if (p.completionPercent >= 90) completedSet.add(p.materialId);
    }
    for (const l of legacyProgressRows) {
      if (l.materialId) completedSet.add(l.materialId);
    }
  }

  return visibleChapterRows.map((c) => {
    const legacyChapterId = c.canonicalId ? canonicalRows.find((chapter) => chapter.id === c.canonicalId)?.legacyChapterId : c.id;
    const canonicalArticle = canonicalByChapter.get(c.canonicalId ?? c.id) ?? (legacyChapterId ? canonicalByChapter.get(legacyChapterId) : undefined);
    const materialId = canonicalArticle?.id ?? materialByChapter.get(c.id) ?? null;
    if (canonicalArticle) {
      const completed = canonicalArticle.completed || completedSet.has(canonicalArticle.id);
      return {
        id: c.id,
        title: c.title,
        orderIndex: c.orderIndex,
        canonicalId: c.canonicalId,
        legacyChapterId: legacyChapterId ?? null,
        materialId,
        hasMaterial: true,
        completed,
        completionPercent: completed ? 100 : canonicalArticle.completionPercent,
      };
    }
    const completed = materialId ? completedSet.has(materialId) : false;
    const completionPercent = materialId
      ? percentByMaterial.get(materialId) ?? (completed ? 100 : 0)
      : 0;
    return {
      id: c.id,
      title: c.title,
      orderIndex: c.orderIndex,
      canonicalId: c.canonicalId,
      legacyChapterId: legacyChapterId ?? null,
      materialId,
      hasMaterial: Boolean(materialId),
      completed,
      completionPercent,
    };
  });
});

export async function getCourseChapterOutline(
  courseId: string,
  studentId?: string,
  locale?: Locale,
): Promise<ChapterOutlineItem[]> {
  return getCourseChapterOutlineCached(courseId, studentId, locale ?? await getAppLocale());
}

export type SortableQuizTemplate = {
  id: string;
  title: string;
  selectionRules?: unknown;
  createdAt?: Date | string | number | null;
};

/**
 * Normalizes text for case, punctuation, and whitespace insensitive quiz comparison.
 */
function normalizeForQuizSorting(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Extracts the 1-based quiz sequence number from titles like "Kuis 1" or "Quiz 2".
 */
function extractQuizNumber(title: string): number {
  const match = title.match(/\b(?:kuis|quiz)\s*(\d+)\b/i);
  return match ? parseInt(match[1], 10) : 9999;
}

/**
 * Extracts the 1-based chapter number from titles like "Bab 1" or "Chapter 2".
 */
function extractChapterNumberFromTitle(title: string): number | null {
  const match = title.match(/\b(?:bab|chapter)\s*(\d+)\b/i);
  return match ? parseInt(match[1], 10) : null;
}

/**
 * Sorts quiz templates deterministically according to the course chapter outline:
 * 1. Chapter order index ascending (Bab 1 before Bab 2, etc.)
 * 2. Intra-chapter quiz number ascending (Kuis 1 before Kuis 2)
 * 3. Title alphabetical comparison
 * 4. Created date ascending
 */
export type QuizChapterSortData = {
  canonicalBabs: ReadonlyArray<{
    id: string;
    legacyChapterId: string | null;
    title: string;
    orderIndex: number;
  }>;
  legacyChapters: ReadonlyArray<{
    id: string;
    title: string;
    orderIndex: number;
  }>;
  cakupanMap: ReadonlyMap<string, string>;
  soalBabMap: ReadonlyMap<string, string>;
};

export async function sortQuizTemplatesByChapter<T extends SortableQuizTemplate>(
  templates: T[],
  courseId: string,
  preloadedData?: QuizChapterSortData,
): Promise<T[]> {
  if (templates.length <= 1) return templates;

  let canonicalBabs: QuizChapterSortData["canonicalBabs"];
  let legacyChapters: QuizChapterSortData["legacyChapters"];
  let cakupanMap: ReadonlyMap<string, string>;
  let soalBabMap: ReadonlyMap<string, string>;

  if (preloadedData) {
    canonicalBabs = preloadedData.canonicalBabs;
    legacyChapters = preloadedData.legacyChapters;
    cakupanMap = preloadedData.cakupanMap;
    soalBabMap = preloadedData.soalBabMap;
  } else {
    const course = await resolveStudentCourse(courseId);
    const canonicalCourseId = course?.canonicalId;
    const legacyCourseId = course?.legacyId ?? courseId;
    const templateIds = templates.map((t) => t.id);

    const allFixedQuestionIds = new Set<string>();
    for (const t of templates) {
      const rules = parseQuizSelectionRules(t.selectionRules);
      const fixedIds = (rules.fixedQuestionIds ?? rules.fixed_question_ids) as unknown;
      if (Array.isArray(fixedIds)) {
        for (const id of fixedIds) {
          if (typeof id === "string" && id.trim()) {
            allFixedQuestionIds.add(id.trim());
          }
        }
      }
    }

    const [fetchedBabs, fetchedLegacyChapters, cakupanRows, soalRows] = await Promise.all([
      canonicalCourseId
        ? db
            .select({
              id: bab.id,
              legacyChapterId: bab.legacyChapterId,
              title: bab.title,
              orderIndex: bab.orderIndex,
            })
            .from(bab)
            .where(and(eq(bab.mataKuliahId, canonicalCourseId), eq(bab.status, "active")))
            .orderBy(asc(bab.orderIndex))
        : Promise.resolve([]),
      db
        .select({
          id: chaptersTable.id,
          title: chaptersTable.title,
          orderIndex: chaptersTable.orderIndex,
        })
        .from(chaptersTable)
        .where(
          or(
            eq(chaptersTable.courseId, legacyCourseId),
            canonicalCourseId ? eq(chaptersTable.courseId, canonicalCourseId) : undefined,
          ),
        )
        .orderBy(asc(chaptersTable.orderIndex)),
      templateIds.length > 0
        ? db
            .select({
              asesmenId: cakupanAsesmen.asesmenId,
              babId: cakupanAsesmen.babId,
            })
            .from(cakupanAsesmen)
            .where(inArray(cakupanAsesmen.asesmenId, templateIds))
        : Promise.resolve([]),
      allFixedQuestionIds.size > 0
        ? db
            .select({ id: soal.id, babId: soal.babId })
            .from(soal)
            .where(inArray(soal.id, Array.from(allFixedQuestionIds)))
        : Promise.resolve([]),
    ]);

    canonicalBabs = fetchedBabs;
    legacyChapters = fetchedLegacyChapters;

    const fetchedCakupanMap = new Map<string, string>();
    for (const row of cakupanRows) {
      if (!fetchedCakupanMap.has(row.asesmenId)) {
        fetchedCakupanMap.set(row.asesmenId, row.babId);
      }
    }
    cakupanMap = fetchedCakupanMap;

    const fetchedSoalBabMap = new Map<string, string>();
    for (const s of soalRows) {
      if (s.babId) fetchedSoalBabMap.set(s.id, s.babId);
    }
    soalBabMap = fetchedSoalBabMap;
  }

  type ChapterLookup = {
    orderIndex: number;
    title: string;
    normalizedTitle: string;
  };

  const chapterById = new Map<string, ChapterLookup>();
  const chapterList: ChapterLookup[] = [];

  for (const b of canonicalBabs) {
    const norm = normalizeForQuizSorting(b.title);
    const item: ChapterLookup = {
      orderIndex: b.orderIndex,
      title: b.title,
      normalizedTitle: norm,
    };
    chapterById.set(b.id, item);
    if (b.legacyChapterId) {
      chapterById.set(b.legacyChapterId, item);
    }
    chapterList.push(item);
  }

  const hasCanonicalOutline = canonicalBabs.length > 0;
  for (const ch of legacyChapters) {
    if (!chapterById.has(ch.id)) {
      const norm = normalizeForQuizSorting(ch.title);
      const item: ChapterLookup = {
        orderIndex: ch.orderIndex,
        title: ch.title,
        normalizedTitle: norm,
      };
      chapterById.set(ch.id, item);
      // Mirror getCourseChapterOutline: the canonical outline wins when present.
      if (!hasCanonicalOutline) chapterList.push(item);
    }
  }

  // Sort chapter list by longest normalized title first for greedy title matching
  const sortedChaptersForMatching = [...chapterList].sort(
    (a, b) => b.normalizedTitle.length - a.normalizedTitle.length,
  );

  // Chapters sorted by orderIndex for 1-based "Bab X" positional resolution
  const chapterListByOrder = [...chapterList].sort((a, b) => a.orderIndex - b.orderIndex);

  function resolveQuizChapterOrder(template: T): number {
    // A. Direct canonical coverage
    const cakupanBabId = cakupanMap.get(template.id);
    if (cakupanBabId && chapterById.has(cakupanBabId)) {
      return chapterById.get(cakupanBabId)!.orderIndex;
    }

    // B. Explicit selection rules (chapterId, chapterIds, chapters, chapter_ids)
    const rules = parseQuizSelectionRules(template.selectionRules);
    const ruleRefs = [
      rules.chapterId,
      rules.chapter_id,
      rules.chapterIds,
      rules.chapter_ids,
      rules.chapters,
    ];
    for (const ref of ruleRefs) {
      if (typeof ref === "string" && chapterById.has(ref.trim())) {
        return chapterById.get(ref.trim())!.orderIndex;
      }
      if (Array.isArray(ref)) {
        for (const item of ref) {
          if (typeof item === "string" && chapterById.has(item.trim())) {
            return chapterById.get(item.trim())!.orderIndex;
          }
        }
      }
    }

    // C. Check fixed question associations in `soal` table
    const fixedIds = (rules.fixedQuestionIds ?? rules.fixed_question_ids) as unknown;
    if (Array.isArray(fixedIds)) {
      for (const qid of fixedIds) {
        if (typeof qid === "string") {
          const bId = soalBabMap.get(qid.trim());
          if (bId && chapterById.has(bId)) {
            return chapterById.get(bId)!.orderIndex;
          }
        }
      }
    }

    // D. Title matching against course chapters (greedy longest match)
    const normTitle = normalizeForQuizSorting(template.title);
    for (const ch of sortedChaptersForMatching) {
      if (ch.normalizedTitle.length >= 3) {
        if (normTitle.includes(ch.normalizedTitle)) {
          return ch.orderIndex;
        }
        // Substring / word overlap for compound titles (e.g. "Unsur Senyawa dan Tabel Periodik")
        const chWords = ch.normalizedTitle.split(" ").filter((w) => w.length > 3);
        if (chWords.length >= 2) {
          const matchedWords = chWords.filter((w) => normTitle.includes(w));
          if (matchedWords.length >= Math.ceil(chWords.length * 0.75)) {
            return ch.orderIndex;
          }
        }
      }
    }

    // E. Title regex matching for "Bab X" / "Chapter X"
    const parsedChapterNumber = extractChapterNumberFromTitle(template.title);
    if (parsedChapterNumber !== null && parsedChapterNumber >= 1) {
      const chapter = chapterListByOrder[parsedChapterNumber - 1];
      return chapter ? chapter.orderIndex : 9999;
    }

    // F. Fallback for unscoped / general quizzes (placed at the end)
    return 9999;
  }

  return [...templates].sort((a, b) => {
    const chA = resolveQuizChapterOrder(a);
    const chB = resolveQuizChapterOrder(b);
    if (chA !== chB) {
      return chA - chB;
    }

    // Within same chapter: sort by quiz number ("Kuis 1" before "Kuis 2")
    const qNumA = extractQuizNumber(a.title);
    const qNumB = extractQuizNumber(b.title);
    if (qNumA !== qNumB) {
      return qNumA - qNumB;
    }

    // Secondary: natural alphabetical sort on title
    const titleComp = a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" });
    if (titleComp !== 0) {
      return titleComp;
    }

    // Tertiary: creation date ascending (earlier created first)
    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return timeA - timeB;
  });
}

const getStudentVisibleCourseQuizzesCached = cache(async (courseId: string) => {
  const course = await resolveStudentCourse(courseId);
  const compatibilityCourseId = course?.legacyId ?? courseId;
  const templates = await db
    .select()
    .from(quizTemplates)
    .where(
      and(
        eq(quizTemplates.courseId, compatibilityCourseId),
        eq(quizTemplates.status, "published"),
        ne(quizTemplates.category, "simulation")
      )
    )
    .orderBy(desc(quizTemplates.createdAt));
  return sortQuizTemplatesByChapter(templates, courseId);
});

export async function getStudentVisibleCourseQuizzes(courseId: string, _studentId?: string) {
  return getStudentVisibleCourseQuizzesCached(courseId);
}

export async function getCourseQuizzes(courseId: string, studentId?: string) {
  const [course, access] = await Promise.all([
    resolveStudentCourse(courseId),
    studentId ? getStudentCourseAccess(studentId, courseId) : Promise.resolve(null),
  ]);
  if (studentId && !access) return [];

  const compatibilityCourseId = course?.legacyId ?? courseId;
  let templates = await db
    .select()
    .from(quizTemplates)
    .where(eq(quizTemplates.courseId, compatibilityCourseId))
    .orderBy(desc(quizTemplates.createdAt));

  templates = await sortQuizTemplatesByChapter(templates, courseId);

  if (studentId && access && access.tier === "free" && !access.hasFullContentAccess) {
    templates = templates.filter((template) => isFreeQuizTemplate(template, access.freeChapterIds));
  }

  const mappedQuizzes = templates.map((t) => ({
    id: t.id,
    courseId,
    title: t.title,
    type: "quiz" as const,
    status: "published" as const,
    settings: {
      timeLimitMinutes: t.timeLimitSeconds ? Math.floor(t.timeLimitSeconds / 60) : 15,
      maxAttempts: t.maxAttempts || 3
    },
    questions: [],
  }));

  return mappedQuizzes;
}

export async function getCourseTryouts(courseId: string, _studentId?: string) {
  const course = await resolveStudentCourse(courseId);
  const compatibilityCourseId = course?.legacyId ?? courseId;
  const dbTryouts = await db
    .select()
    .from(exams)
    .where(and(eq(exams.courseId, compatibilityCourseId), eq(exams.type, "tryout"), eq(exams.status, "published")));

  const mappedTryouts = dbTryouts.map((t) => {
    const settings = typeof t.settings === "string" ? JSON.parse(t.settings) : t.settings;
    return {
      id: t.id,
      courseId,
      title: t.title,
      type: "tryout" as const,
      status: t.status,
      settings: settings || { timeLimitMinutes: 90, maxAttempts: 2 },
      questions: [],
    };
  });

  return mappedTryouts;
}

export async function getCourseSubmissions(courseId: string, studentId?: string) {
  if (!studentId) {
    return [];
  }
  const course = await resolveStudentCourse(courseId);
  const compatibilityCourseId = course?.legacyId ?? courseId;

  const [dbAttempts, dbTryouts] = await Promise.all([
    db
      .select({
        id: studentQuizAttempts.id,
        title: quizTemplates.title,
        status: studentQuizAttempts.status,
        score: studentQuizAttempts.score,
        submittedAt: studentQuizAttempts.submittedAt,
      })
      .from(studentQuizAttempts)
      .innerJoin(quizTemplates, eq(studentQuizAttempts.templateId, quizTemplates.id))
      .where(
        and(
          eq(studentQuizAttempts.studentId, studentId),
          eq(quizTemplates.courseId, compatibilityCourseId),
          eq(studentQuizAttempts.status, "completed")
        )
      ),
    db
      .select({
        id: submissions.id,
        title: exams.title,
        status: submissions.status,
        score: submissions.score,
        submittedAt: submissions.submittedAt,
      })
      .from(submissions)
      .innerJoin(exams, eq(submissions.examId, exams.id))
      .where(
        and(
          eq(submissions.userId, studentId),
          eq(exams.courseId, compatibilityCourseId)
        )
      ),
  ]);

  const mappedSubmissions = [
    ...dbAttempts.map(a => ({
      id: a.id,
      courseId,
      examId: a.id,
      examTitle: a.title,
      examType: "quiz" as const,
      status: a.status === "completed" ? ("graded" as const) : ("pending_review" as const),
      score: a.score,
      submittedAt: a.submittedAt ? a.submittedAt.toISOString() : new Date().toISOString(),
    })),
    ...dbTryouts.map(t => ({
      id: t.id,
      courseId,
      examId: t.id,
      examTitle: t.title,
      examType: "tryout" as const,
      status: t.status as any,
      score: t.score,
      submittedAt: t.submittedAt ? t.submittedAt.toISOString() : new Date().toISOString(),
    }))
  ];

  return mappedSubmissions;
}

export async function getCourseLeaderboard(
  courseId: string,
  filterType: "quiz" | "simulation" | "all" = "quiz"
) {
  const course = await resolveStudentCourse(courseId);
  const compatibilityCourseId = course?.legacyId ?? courseId;
  const categoryCondition =
    filterType === "simulation"
      ? eq(quizTemplates.category, "simulation")
      : filterType === "quiz"
      ? ne(quizTemplates.category, "simulation")
      : undefined;

  // Fetch total published quizzes and all completed attempts concurrently
  const [courseQuizzes, attempts] = await Promise.all([
    db
      .select({ id: quizTemplates.id })
      .from(quizTemplates)
      .where(
        and(
          eq(quizTemplates.courseId, compatibilityCourseId),
          eq(quizTemplates.status, "published"),
          categoryCondition
        )
      ),
    db
      .select({
        studentId: studentQuizAttempts.studentId,
        studentName: user.name,
        score: studentQuizAttempts.score,
        durationSeconds: studentQuizAttempts.durationSeconds,
        questionsSnapshot: studentQuizAttempts.questionsSnapshot,
        answersSnapshot: studentQuizAttempts.answersSnapshot,
        leaderboardEligible: studentQuizAttempts.leaderboardEligible,
      })
      .from(studentQuizAttempts)
      .innerJoin(quizTemplates, eq(studentQuizAttempts.templateId, quizTemplates.id))
      .innerJoin(user, eq(studentQuizAttempts.studentId, user.id))
      .where(
        and(
          eq(quizTemplates.courseId, compatibilityCourseId),
          eq(studentQuizAttempts.status, "completed"),
          eq(studentQuizAttempts.leaderboardEligible, true),
          categoryCondition
        ),
      ),
  ]);
  const totalQuizzes = Math.max(1, courseQuizzes.length);

  const studentData: Record<string, {
    studentId: string;
    studentName: string;
    attemptsCount: number;
    totalScore: number;
    totalDuration: number;
    correctHardCount: number;
    attemptedMediumCount: number;
  }> = {};

  for (const attempt of filterLeaderboardEligibleAttempts(attempts)) {
    const studentId = attempt.studentId;
    if (!studentData[studentId]) {
      studentData[studentId] = {
        studentId,
        studentName: attempt.studentName || "Siswa",
        attemptsCount: 0,
        totalScore: 0,
        totalDuration: 0,
        correctHardCount: 0,
        attemptedMediumCount: 0,
      };
    }

    const data = studentData[studentId];
    data.attemptsCount++;
    data.totalScore += attempt.score ?? 0;
    data.totalDuration += attempt.durationSeconds ?? 0;

    let questions: any[] = [];
    try {
      questions = typeof attempt.questionsSnapshot === "string"
        ? JSON.parse(attempt.questionsSnapshot)
        : (attempt.questionsSnapshot as any) || [];
      if (!Array.isArray(questions)) questions = [];
    } catch {
      questions = [];
    }

    let answers: Record<string, any> = {};
    try {
      answers = typeof attempt.answersSnapshot === "string"
        ? JSON.parse(attempt.answersSnapshot)
        : (attempt.answersSnapshot as any) || {};
      if (typeof answers !== "object") answers = {};
    } catch {
      answers = {};
    }

    for (const q of questions) {
      const difficulty = q.difficulty || "medium";
      if (difficulty === "hard") {
        const correctIndices = q.correct_indices || q.correctIndices || [];
        const submitted = answers[q.id] ?? [];
        const isCorrect =
          Array.isArray(submitted) &&
          Array.isArray(correctIndices) &&
          submitted.length === correctIndices.length &&
          submitted.every((i) => correctIndices.includes(i));
        if (isCorrect) {
          data.correctHardCount++;
        }
      } else if (difficulty === "medium") {
        data.attemptedMediumCount++;
      }
    }
  }

  const leaderboardList = Object.values(studentData).map((data) => {
    const avgScore = Number((data.totalScore / totalQuizzes).toFixed(1));
    const avgDuration = Number((data.totalDuration / data.attemptsCount).toFixed(1));
    return {
      studentId: data.studentId,
      userId: data.studentId, // legacy/compatibility
      displayName: data.studentName, // legacy/compatibility
      studentName: data.studentName,
      attemptCount: data.attemptsCount,
      attempts: data.attemptsCount, // legacy/compatibility
      avgScore,
      score: avgScore, // legacy/compatibility
      avgDuration,
      correctHardCount: data.correctHardCount,
      attemptedMediumCount: data.attemptedMediumCount,
    };
  });

  // Sort based on:
  // 1. avgScore (descending)
  // 2. avgDuration (ascending)
  // 3. correctHardCount (descending)
  // 4. attemptedMediumCount (descending)
  leaderboardList.sort((a, b) => {
    if (b.avgScore !== a.avgScore) {
      return b.avgScore - a.avgScore;
    }
    if (a.avgDuration !== b.avgDuration) {
      return a.avgDuration - b.avgDuration;
    }
    if (b.correctHardCount !== a.correctHardCount) {
      return b.correctHardCount - a.correctHardCount;
    }
    return b.attemptedMediumCount - a.attemptedMediumCount;
  });

  return leaderboardList.map((item, i) => ({
    ...item,
    rank: i + 1,
  }));
}
