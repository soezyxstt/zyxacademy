import type { Locale } from "@/lib/i18n/locale";
import { db } from "@/db";
import { progress, studentMaterialProgress, user } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { getCourse, getCourseChapterOutline, getStudentCourseAccess, normalizeChapterIds } from "@/lib/course-utils";
import { getMaterialArticleSummaries } from "@/app/(student)/courses/[id]/material/canonical-summaries";
import { env } from "@/lib/env";
import { isFeatureFlagActive } from "@/lib/feature-flags";
import { getCourseOverviewData } from "@/lib/learning-analytics";
import { PKA_COURSE_ID } from "@/lib/pka-config";
import { isPkaEnrolled } from "@/lib/pka-enrollment";
import { canAccessCourseContent, hasChapterScopeWithin } from "@/lib/student/course-access";
import { listStudentCourses, listStudentEnrollments, type StudentEnrollmentRecord } from "@/lib/student/course-catalog";
import { loadStudentCourseCatalog } from "@/lib/student/course-catalog-view-data";
import { getDashboardCourseMaterialsBatch } from "@/lib/student/dashboard-materials";
import { loadCourseMaterialData } from "@/lib/student/course-material-list";
import { resolveCanonicalReadingRevision } from "./canonical-reading-revision";
import { resolveChapterReadingAlias } from "@/lib/authoring/chapter-migration-aliases";
import { findCanonicalDetail, findLegacyMaterialDetail } from "@/lib/student/canonical-material-detail";
import { resolveAuthBaseUrl } from "@/lib/auth-site-url";
import { nativeMaterialPdfSource } from "@/lib/student/native-material-pdf-source";
import { resolveDiktatPdfSource } from "@/lib/student/diktat-pdf";
import {
  loadOnboardingData,
  loadPrimaryLearningData,
  loadRecommendedCoursesData,
} from "@/app/(student)/dashboard/dashboard-sections";
import { getWhatsAppAdminChatHref } from "@/lib/whatsapp-admin";
import type { CourseCard, LearningData, LearningQuery, MaterialDetailData, MaterialRow } from "@/packages/native-parity/student/courses/contract";

type NativeLearningResult = LearningData | { status: 403 | 404 };
type Course = NonNullable<Awaited<ReturnType<typeof getCourse>>>;
type Access = NonNullable<Awaited<ReturnType<typeof getStudentCourseAccess>>>;
type DocumentRow = Awaited<ReturnType<typeof loadCourseMaterialData>>["materialsWithLockState"][number];

function projectCourse(course: Pick<Course, "id" | "title" | "category" | "description">, hasFullContentAccess: boolean): CourseCard {
  return {
    id: course.id,
    title: course.title,
    category: course.category,
    description: course.description,
    hasFullContentAccess,
  };
}

function serializePricing(pricing: Access["policy"]["pricing"]): CourseCard["pricing"] {
  const serialize = (date: Date | null) => date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
  return { category: pricing.category, startsAt: serialize(pricing.startsAt), endsAt: serialize(pricing.endsAt) };
}

async function findActiveDashboardCourses(studentId: string, enrollments: StudentEnrollmentRecord[]) {
  const checks = await Promise.all(enrollments.map(async (course) => ({ course, access: await getStudentCourseAccess(studentId, course.id) })));
  return checks.filter(({ access }) => access?.hasFullContentAccess && access.isEnrolled);
}

async function loadDashboard(studentId: string, locale: Locale): Promise<LearningData> {
  const [enrollments, [profile]] = await Promise.all([
    listStudentEnrollments(studentId, undefined, undefined, locale),
    db.select({ name: user.name, faculty: user.faculty, major: user.major, entryYear: user.entryYear })
      .from(user).where(eq(user.id, studentId)).limit(1),
  ]);
  const userSeed = { id: studentId, ...profile };
  const firstName = profile?.name?.trim().split(/\s+/u)[0] ?? "";

  if (enrollments.length === 0) {
    const { catalogCourses, studentTargetCategory } = await loadOnboardingData(userSeed, {
      listStudentCourses: () => listStudentCourses(locale),
      getDashboardCourseMaterialsBatch: (ids, studentId, completed, options) =>
        getDashboardCourseMaterialsBatch(ids, studentId, completed, { ...options, locale }),
    });
    return {
      view: "dashboard",
      firstName,
      enrolled: [],
      continueReading: [],
      recommended: catalogCourses.map((course) => ({ ...projectCourse(course, false), materialsCount: course.materialsCount, quizzesCount: course.quizzesCount, tryoutsCount: course.tryoutsCount })),
      preview: {
        targetCategory: studentTargetCategory,
        courses: catalogCourses.map(course => ({
          id: course.id,
          title: course.title,
          category: course.category,
          pricing: course.pricing ? serializePricing(course.pricing) : undefined,
          freeChapters: course.freeChapters.map(({ id, title, completed }) => ({ id, title, completed })),
          freeMaterialCount: course.freeMaterialCount,
          completedFreeMaterialCount: course.completedFreeMaterialCount,
          freeQuizCount: course.freeQuizCount,
          firstIncompleteMaterialId: course.firstIncompleteMaterialId,
        })),
      },
    };
  }

  // Re-read the same course policies before returning personal learning rows.
  const active = await findActiveDashboardCourses(studentId, enrollments);
  const activeCourses = active.map(({ course }) => course);
  const activeCourseIds = activeCourses.map(({ id }) => id);
  const [primary, { recommendedCourses }] = await Promise.all([
    loadPrimaryLearningData(studentId, activeCourses, {
      getMaterialsProgress: () => db.select().from(progress).where(eq(progress.userId, studentId)),
      getDashboardCourseMaterialsBatch: (courseIds) => getDashboardCourseMaterialsBatch(courseIds, studentId, undefined, { locale }),
      // The next-step cache is owned by the study path route. This view needs
      // reading resume and active course metadata.
      getNextConceptsForCourses: async () => ({}),
    }),
    loadRecommendedCoursesData(userSeed, activeCourseIds, { listStudentCourses: () => listStudentCourses(locale) }),
  ]);
  const allowedByCourse = new Map(active.map(({ course, access }) => [course.id, access] as const));

  return {
    view: "dashboard",
    firstName,
    enrolled: activeCourses.map((course) => ({
      ...projectCourse(course, true),
      materialsCount: primary.materialsByCourseId.get(course.id)?.length ?? 0,
    })),
    completedMaterialsByCourse: Object.fromEntries(activeCourses.map(course => [course.id,
      (primary.materialsByCourseId.get(course.id) ?? []).filter(material => material.completed || primary.completedIds.has(material.id)).length,
    ])),
    recommended: recommendedCourses.map((course) => ({
      ...projectCourse({ ...course, description: "" }, false),
      materialsCount: course.materialsCount,
    })),
    continueReading: primary.inProgressDocuments.flatMap((document) => {
      const access = allowedByCourse.get(document.courseId);
      const chapterIds = normalizeChapterIds(document.chapterIds);
      if (!access || !canAccessCourseContent(access.policy, document.docCategory === "diktat" ? "diktat" : "article", chapterIds)) return [];
      return [{
        courseId: document.courseId,
        courseTitle: document.courseTitle,
        materialId: document.id,
        title: document.title,
        completionPercent: document.completionPercent,
        section: document.lastSectionId,
      }];
    }),
  };
}

function documentChapterIds(row: DocumentRow): string[] {
  const chapterIds = normalizeChapterIds(row.chapterIds);
  return "chapterId" in row && row.chapterId ? [...new Set([...chapterIds, row.chapterId])] : chapterIds;
}

function canOpenDocument(access: Access, row: DocumentRow): boolean {
  const chapterIds = Array.isArray(row.chapterIds) ? [...row.chapterIds] : [];
  if ("chapterId" in row && row.chapterId) chapterIds.push(row.chapterId);
  if (row.kind === "quiz") return row.canOpen;
  if (row.kind === "tryout") return access.hasFullContentAccess;
  if (row.kind === "solution_collection") return canAccessCourseContent(access.policy, "article", chapterIds);
  if (row.kind === "pdf" && row.docCategory !== "diktat" && hasChapterScopeWithin(chapterIds, access.policy.scopedChapterIds)) return true;
  return canAccessCourseContent(access.policy, row.docCategory === "diktat" ? "diktat" : "article", chapterIds);
}

async function hasCompletedMaterial(studentId: string, materialId: string): Promise<boolean> {
  const [[legacy], [current]] = await Promise.all([
    db.select({ id: progress.id }).from(progress)
      .where(and(eq(progress.userId, studentId), eq(progress.materialId, materialId), eq(progress.status, "completed"))).limit(1),
    db.select({ completionPercent: studentMaterialProgress.completionPercent }).from(studentMaterialProgress)
      .where(and(eq(studentMaterialProgress.studentId, studentId), eq(studentMaterialProgress.materialId, materialId))).limit(1),
  ]);
  return Boolean(legacy || (current && current.completionPercent >= 90));
}

function downloadPdfCapability(access: Access, locked: boolean, source: string | null | undefined) {
  return !locked && access.policy.capabilities.canDownloadDiktat && resolveDiktatPdfSource(source)
    ? { canDownloadPdf: true } as const
    : {};
}

async function findLegacyDetail(
  studentId: string,
  materialId: string,
  course: Course,
  access: Access,
  locale: Locale,
): Promise<MaterialDetailData["material"] | null> {
  const id = course.legacyId ?? course.id;
  const reference = await findLegacyMaterialDetail(id, materialId, locale);
  if (!reference) return null;
  const { title, chapterIds } = reference;
  const isManual = reference.source === "manual-pdf";
  const isDiktat = reference.source === "legacy-diktat";
  const isFreePdf = isManual && hasChapterScopeWithin(chapterIds, access.policy.scopedChapterIds);
  const locked = !isFreePdf && !canAccessCourseContent(access.policy, isDiktat ? "diktat" : "article", chapterIds);
  const kind = isDiktat || isManual ? "pdf" : "article";
  const group = isDiktat ? "diktat" : isManual ? "pdf" : "materi";
  const completed = !locked && await hasCompletedMaterial(studentId, materialId);
  const aliases = [course.id, course.legacyId, access.canonicalCourseId].filter((value): value is string => Boolean(value));
  const nativePdf = !locked && reference.source !== "legacy-article" &&
    nativeMaterialPdfSource(reference.fileUrl, aliases, reference.source, new URL(resolveAuthBaseUrl()).origin);
  return { id: materialId, title, kind, group, completed, locked, ...(nativePdf && { nativePdf: true as const }),
    ...(!locked && reference.source === "legacy-article" && { nativeReading: "article" as const }),
    ...(isManual && nativePdf && access.policy.capabilities.canDownloadDiktat && { canDownloadPdf: true as const }),
    ...downloadPdfCapability(access, locked, isDiktat ? reference.fileUrl : undefined) };
}

export async function loadNativeCourseData(studentId: string, query: LearningQuery, locale: Locale = "id"): Promise<NativeLearningResult> {
  if (query.view === "dashboard") return loadDashboard(studentId, locale);
  if (query.view === "dashboard-extras") {
    const { loadNativeDashboardExtras } = await import("./native-dashboard-extras");
    const active = await findActiveDashboardCourses(studentId, await listStudentEnrollments(studentId, undefined, undefined, locale));
    return loadNativeDashboardExtras(studentId, active.map(({ course }) => course));
  }
  if (query.view === "catalog") {
    const { groups, studentTargetCategory } = await loadStudentCourseCatalog(studentId, undefined, locale);
    return {
      view: "catalog",
      targetCategory: studentTargetCategory,
      supportUrl: getWhatsAppAdminChatHref(),
      courses: groups.flatMap((group) => group.courses.map((course) => ({
        ...projectCourse(course, Boolean(course.hasFullContentAccess)),
        category: group.jurusan,
        priority: group.isStudentMajor,
        materialsCount: course.materialsCount,
        quizzesCount: course.quizzesCount,
        tryoutsCount: course.tryoutsCount,
        pricing: course.pricing ? serializePricing(course.pricing) : undefined,
      }))),
    };
  }

  const id = query.courseId;
  const [course, access] = await Promise.all([getCourse(id, locale), getStudentCourseAccess(studentId, id)]);
  if (!course) return { status: 404 };
  if (!access) return { status: 403 };
  if (course.id === PKA_COURSE_ID && !(await isPkaEnrolled(studentId))) return { status: 403 };
  const courseCard = {
    ...projectCourse({ ...course, description: course.description.split(" - ")[0] ?? "" }, access.hasFullContentAccess),
    pricing: serializePricing(access.policy.pricing),
    hasFreeChapter: access.policy.freeChapterIds.length > 0,
  };

  if (query.view === "course") {
    const chapters = await getCourseChapterOutline(id, studentId, locale);
    const overview = access.hasFullContentAccess ? await getCourseOverviewData(studentId, id, chapters) : null;
    return {
      view: "course",
      course: courseCard,
      chapters: chapters.map(({ id, title, orderIndex, materialId, completionPercent, completed }) => ({ id, title, orderIndex, materialId, completionPercent, completed })),
      actions: overview ? (["reading", "quiz", "schedule"] as const).map((key) => ({
        key, title: overview[key].title, meta: overview[key].meta, path: overview[key].href,
      })) : [],
      attention: overview?.attention?.items.map((item) => ({
        kind: item.kind,
        title: item.conceptName ?? item.label,
        path: item.href,
        count: item.count,
        masteryScore: item.masteryScore,
      })),
      liveEnabled: isFeatureFlagActive(env.FEATURE_LIVE),
    };
  }

  if (query.view === "material-detail") {
    const englishPdfCourseIds = locale === "en" && access.policy.capabilities.canDownloadDiktat && access.canonicalCourseId
      ? [access.canonicalCourseId, course.legacyId ?? id] : undefined;
    let canonical = access.canonicalCourseId ? await findCanonicalDetail(access.canonicalCourseId, query.materialId, locale, englishPdfCourseIds) : null;
    if (!canonical) {
      const material = await findLegacyDetail(studentId, query.materialId, course, access, locale);
      if (material) return { view: "material-detail", course: courseCard, material };
      const target = access.canonicalCourseId && (
        await resolveChapterReadingAlias(access.canonicalCourseId, query.materialId,
          ({ kind, chapterId }) => canAccessCourseContent(access.policy, kind, [chapterId]))
        ?? await resolveCanonicalReadingRevision(access.canonicalCourseId, query.materialId,
          (kind, chapterIds) => canAccessCourseContent(access.policy, kind, chapterIds))
      );
      if (target && access.canonicalCourseId) canonical = await findCanonicalDetail(access.canonicalCourseId, target, locale, englishPdfCourseIds);
    }
    if (canonical && "ambiguous" in canonical) return { status: 404 };
    if (canonical) {
      const locked = !canAccessCourseContent(access.policy, canonical.policyKind, canonical.examScope?.chapterIds ?? [canonical.chapterId]);
      const [summaries, legacyCompleted] = locked ? [[], false] as const : await Promise.all([
        canonical.group === "materi" ? getMaterialArticleSummaries(id, studentId, canonical.id, locale) : [],
        hasCompletedMaterial(studentId, canonical.id),
      ]);
      return {
        view: "material-detail",
        course: courseCard,
        material: {
          id: canonical.id,
          title: canonical.title,
          kind: "article",
          group: canonical.group,
          completed: legacyCompleted || Boolean(summaries[0]?.completed),
          locked,
          ...(!locked && { nativeReading: canonical.policyKind }),
          ...downloadPdfCapability(access, locked, canonical.group === "diktat" ? canonical.fileKey : undefined),
          ...(!locked && canonical.group === "diktat" && canonical.englishPdf && { pdfLanguage: "en" as const }),
        },
      };
    }

    return { status: 404 };
  }

  const data = await loadCourseMaterialData({ id, studentId, course, locale });
  return {
    view: "material-list",
    course: courseCard,
    chapters: data.courseChapters.map(({ id, title, orderIndex, canonicalId, legacyChapterId }) => ({
      id,
      title,
      orderIndex,
      aliases: [...new Set([id, canonicalId, legacyChapterId].filter((value): value is string => Boolean(value)))],
    })),
    materials: data.materialsWithLockState.map((row): MaterialRow => {
      const locked = !canOpenDocument(access, row);
      const coverPath = `/api/courses/${encodeURIComponent(id)}/material/${encodeURIComponent(row.id)}/cover.svg`;
      const preview = !locked && "thumbnailUrl" in row && row.thumbnailUrl === coverPath ? "cover" : undefined;
      return { id: row.id, title: row.title, group: row.tabGroup, kind: row.kind, locked, completed: !locked && row.completed,
        chapterIds: documentChapterIds(row), meta: "fileSize" in row ? row.fileSize : undefined, preview };
    }),
  };
}
