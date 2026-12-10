import "server-only";
import { cache } from "react";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { mataKuliah, pengguna, penugasanTutor, tutorCourses } from "@/db/schema";
import {
  getPeranCodes as readPeranCodes,
  hasAnyPeranFromCodes,
  hasPeranFromCodes,
  type AuthorizationOptions,
} from "@/lib/auth/authorization";
import {
  listTutorAccessibleCourses as readTutorAccessibleCourses,
  resolveTutorCourseAccess as readTutorCourseAccess,
  type DbExecutor,
  type TutorAccessSource,
  type TutorCourseAccessInput,
  type TutorCourseAccessOptions,
} from "@/lib/auth/tutor-access";
import type { PeranCode } from "@/lib/auth/peran";

// React scopes these caches to a render. Primitive keys share work between
// independently constructed inputs without sharing it across requests.
export const getPeranCodes = cache(readPeranCodes);

export async function hasPeran(
  penggunaId: string,
  required: PeranCode,
  options: AuthorizationOptions = {},
): Promise<boolean> {
  return hasPeranFromCodes(await getPeranCodes(penggunaId), required, options);
}

export async function hasAnyPeran(
  penggunaId: string,
  required: readonly PeranCode[],
  options: AuthorizationOptions = {},
): Promise<boolean> {
  return hasAnyPeranFromCodes(await getPeranCodes(penggunaId), required, options);
}

const cachedTutorCourseAccess = cache((penggunaId: string, courseId: string, allowAdmin: boolean) =>
  readTutorCourseAccess({ penggunaId, courseId, allowAdmin }, undefined, getPeranCodes),
);

export function resolveTutorCourseAccess(input: TutorCourseAccessInput, executor?: DbExecutor) {
  if (executor) return readTutorCourseAccess(input, executor);
  return cachedTutorCourseAccess(input.penggunaId, input.courseId, input.allowAdmin === true);
}

export function checkTutorCourseAccess(
  penggunaId: string,
  courseId: string,
  options?: TutorCourseAccessOptions,
  executor?: DbExecutor,
) {
  return resolveTutorCourseAccess({ penggunaId, courseId, allowAdmin: options?.allowAdmin }, executor);
}

export async function requireTutorCourseAccess(
  penggunaId: string,
  courseId: string,
  options?: TutorCourseAccessOptions,
  executor?: DbExecutor,
) {
  const result = await checkTutorCourseAccess(penggunaId, courseId, options, executor);
  if (!result.hasAccess) {
    throw new Error(`TUTOR_ACCESS_DENIED: ${result.reason ?? "FORBIDDEN"}`);
  }
  return result;
}

const cachedTutorAccessibleCourses = cache(async (
  penggunaId: string,
  allowAdmin: boolean,
): Promise<
  Array<{
    courseId: string;
    legacyCourseId: string | null;
    source: TutorAccessSource;
    isCompatibilityFallback: boolean;
  }>
> => {
  const rawPenggunaId = typeof penggunaId === "string" ? penggunaId.trim() : "";
  if (!rawPenggunaId) return [];

  const userRows = await db
    .select({ id: pengguna.id, status: pengguna.status })
    .from(pengguna)
    .where(eq(pengguna.id, rawPenggunaId))
    .limit(1);

  if (userRows.length === 0 || userRows[0].status !== "active") return [];

  const roleCodes = await getPeranCodes(rawPenggunaId);
  const isTutor = roleCodes.includes("tutor");
  const isAdmin = roleCodes.includes("admin");

  if (allowAdmin && isAdmin) {
    const allCourses = await db
      .select({ id: mataKuliah.id, legacyCourseId: mataKuliah.legacyCourseId })
      .from(mataKuliah)
      .where(eq(mataKuliah.status, "active"));

    return allCourses.map((c) => ({
      courseId: c.id,
      legacyCourseId: c.legacyCourseId ?? null,
      source: "admin_override" as const,
      isCompatibilityFallback: false,
    }));
  }

  if (!isTutor) return [];

  // Fetch canonical assignments and active legacy-mapped courses in one parallel wave.
  const [canonicalAssignments, legacyMappedAssignments] = await Promise.all([
    db
      .select({
        mataKuliahId: penugasanTutor.mataKuliahId,
        legacyCourseId: mataKuliah.legacyCourseId,
        status: penugasanTutor.status,
        assignmentScope: penugasanTutor.assignmentScope,
      })
      .from(penugasanTutor)
      .innerJoin(mataKuliah, eq(penugasanTutor.mataKuliahId, mataKuliah.id))
      .where(
        and(
          eq(penugasanTutor.penggunaId, rawPenggunaId),
          eq(mataKuliah.status, "active"),
        ),
      ),
    db
      .select({
        rawLegacyCourseId: tutorCourses.courseId,
        canonicalId: mataKuliah.id,
        legacyCourseId: mataKuliah.legacyCourseId,
      })
      .from(tutorCourses)
      .innerJoin(
        mataKuliah,
        and(
          eq(mataKuliah.legacyCourseId, tutorCourses.courseId),
          eq(mataKuliah.status, "active"),
        ),
      )
      .where(eq(tutorCourses.tutorId, rawPenggunaId)),
  ]);

  const results = new Map<
    string,
    {
      courseId: string;
      legacyCourseId: string | null;
      source: TutorAccessSource;
      isCompatibilityFallback: boolean;
    }
  >();

  const canonicalAssignedCourseIds = new Set<string>();
  for (const row of canonicalAssignments) {
    canonicalAssignedCourseIds.add(row.mataKuliahId);
    if (row.status === "active" && row.assignmentScope === "course") {
      results.set(row.mataKuliahId, {
        courseId: row.mataKuliahId,
        legacyCourseId: row.legacyCourseId ?? null,
        source: "canonical_assignment",
        isCompatibilityFallback: false,
      });
    }
  }

  const mkByLegacyId = new Map<string, Map<string, { id: string; legacyCourseId: string | null }>>();
  for (const row of legacyMappedAssignments) {
    const legKey = typeof row.rawLegacyCourseId === "string" ? row.rawLegacyCourseId.trim() : "";
    if (!legKey || !row.canonicalId) continue;
    let matches = mkByLegacyId.get(legKey);
    if (!matches) {
      matches = new Map();
      mkByLegacyId.set(legKey, matches);
    }
    matches.set(row.canonicalId, { id: row.canonicalId, legacyCourseId: row.legacyCourseId ?? null });
  }

  for (const matches of mkByLegacyId.values()) {
    // Duplicate active mappings fail closed; do not silently overwrite.
    if (matches.size !== 1) continue;
    const match = matches.values().next().value;
    if (!match) continue;
    if (canonicalAssignedCourseIds.has(match.id)) continue;
    if (!results.has(match.id)) {
      results.set(match.id, {
        courseId: match.id,
        legacyCourseId: match.legacyCourseId,
        source: "compatibility_fallback",
        isCompatibilityFallback: true,
      });
    }
  }

  return Array.from(results.values());
});

export function listTutorAccessibleCourses(
  penggunaId: string,
  options?: TutorCourseAccessOptions,
  executor?: DbExecutor,
) {
  if (executor) return readTutorAccessibleCourses(penggunaId, options, executor);
  return cachedTutorAccessibleCourses(penggunaId, options?.allowAdmin === true);
}
