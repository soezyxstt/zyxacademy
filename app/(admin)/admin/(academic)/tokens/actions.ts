"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { relational } from "@/db/relational";
import { enrollmentTokens, enrollmentTokenCourses, groupMembers, courses, user } from "@/db/schema";
import { assertAdmin } from "@/lib/auth/admin-guards";
import { normalizeEnrollmentTokensQuery, type AdminEnrollmentTokensQuery } from "@/lib/admin/enrollment-token-list";
import { and, asc, desc, gt, ilike, inArray, or, sql } from "drizzle-orm";
import type { PackageType } from "@/lib/group-constants";
import { deleteEnrollmentTokenGroup } from "@/lib/groups/enrollment-token-lifecycle";
import { GroupQuotaError, resolveGroupQuota, resolveLegacyTokenQuota } from "@/lib/groups/quota-policy";

/**
 * Get a page of enrollment tokens for the admin panel, newest first.
 * Expired tokens are excluded unless includeExpired is true. The tokens
 * dashboard and the native tokens list pass includeExpired because they
 * display expired state instead of hiding those rows.
 */
export async function getEnrollmentTokens(input: AdminEnrollmentTokensQuery = {}) {
  await assertAdmin();

  const { page, pageSize, search, pattern, includeExpired, offset } =
    normalizeEnrollmentTokensQuery(input);
  const condition = and(
    search
      ? or(
          ilike(enrollmentTokens.token, pattern),
          sql`exists (select 1 from ${enrollmentTokenCourses} token_course inner join ${courses} matched_course on token_course.course_id = matched_course.id where token_course.token_id = ${enrollmentTokens.id} and (matched_course.title ilike ${pattern} or matched_course.id ilike ${pattern}))`,
          sql`exists (select 1 from ${groupMembers} member inner join ${user} member_user on member.user_id = member_user.id where member.group_id = ${enrollmentTokens.groupId} and (member_user.name ilike ${pattern} or member_user.email ilike ${pattern}))`,
        )
      : undefined,
    includeExpired ? undefined : gt(enrollmentTokens.expiresAt, new Date()),
  );

  const [tokens, [countRow]] = await Promise.all([
    relational(db).query.enrollmentTokens.findMany({
      columns: { id: true, token: true, capacity: true, createdAt: true, expiresAt: true },
      where: condition,
      with: {
        tokenCourses: {
          columns: { courseId: true },
          with: {
            course: { columns: { id: true, title: true } },
          },
        },
        group: {
          columns: {
            id: true,
            name: true,
            packageType: true,
            packageName: true,
            endDate: true,
            totalQuotaSessions: true,
            weeklyQuotaSessions: true,
          },
          with: {
            members: {
              columns: { userId: true, joinedAt: true },
              with: {
                user: { columns: { id: true, name: true, email: true } },
              },
            },
          },
        },
      },
      orderBy: [desc(enrollmentTokens.createdAt), asc(enrollmentTokens.id)],
      limit: pageSize,
      offset,
    }),
    db.select({ count: sql<number>`count(*)` }).from(enrollmentTokens).where(condition),
  ]);

  return {
    tokens: tokens.map((t) => ({
      id: t.id,
      token: t.token,
      capacity: t.capacity,
      createdAt: t.createdAt,
      expiresAt: t.expiresAt,
      courses: t.tokenCourses.map((tc) => ({
        id: tc.course.id,
        title: tc.course.title,
      })),
      group: t.group
        ? {
            id: t.group.id,
            name: t.group.name,
            packageType: t.group.packageType,
            packageName: t.group.packageName,
            endDate: t.group.endDate,
            totalQuotaSessions: t.group.totalQuotaSessions,
            weeklyQuotaSessions: t.group.weeklyQuotaSessions,
            members: t.group.members.map((m) => ({
              userId: m.userId,
              joinedAt: m.joinedAt,
              user: {
                id: m.user.id,
                name: m.user.name,
                email: m.user.email,
              },
            })),
          }
        : null,
    })),
    total: Number(countRow.count),
    page,
    pageSize,
  };
}

/**
 * Configuration options for token meeting quota and group tier.
 */
export type TokenQuotaOptions = {
  totalQuotaSessions?: number;
  weeklyQuotaSessions?: number;
  packageType?: PackageType;
};

/**
 * Generate a new enrollment token for multiple courses, group capacity, and meeting quota.
 * Validates that capacity is an integer between 1 and 1000 and quotas are non-negative integers.
 *
 * @param courseIds - List of course IDs to associate with the token and group.
 * @param capacity - Maximum number of students that can redeem this token (1 to 1000).
 * @param quotaConfig - Preset name, numeric total quota, or structured quota options.
 * @param weeklyQuotaArg - Optional weekly sessions limit when quotaConfig is a number.
 * @returns Result object containing the generated token and group ID, or an error message.
 */
export async function generateEnrollmentToken(
  courseIds: string[],
  capacity: number,
  quotaConfig: PackageType | number | TokenQuotaOptions = "reguler_15",
  weeklyQuotaArg?: number
) {
  await assertAdmin();

  if (!courseIds || courseIds.length === 0) {
    return { success: false, error: "Silakan pilih setidaknya satu course" };
  }

  if (typeof capacity !== "number" || !Number.isInteger(capacity) || capacity < 1 || capacity > 1000) {
    return { success: false, error: "Kapasitas kelompok harus bilangan bulat antara 1 dan 1000 orang" };
  }

  let quota: ReturnType<typeof resolveGroupQuota>;
  try {
    if (typeof quotaConfig === "number") {
      quota = resolveLegacyTokenQuota({ totalQuotaSessions: quotaConfig, weeklyQuotaSessions: weeklyQuotaArg });
    } else if (typeof quotaConfig === "string") {
      quota = resolveGroupQuota({ packageType: quotaConfig });
    } else if (quotaConfig && typeof quotaConfig === "object" && !Array.isArray(quotaConfig)) {
      quota = quotaConfig.packageType === undefined ? resolveLegacyTokenQuota(quotaConfig) : resolveGroupQuota(quotaConfig);
    } else {
      throw new GroupQuotaError("INVALID_QUOTA");
    }
  } catch (error) {
    const message = error instanceof GroupQuotaError && error.code === "CUSTOM_QUOTA_REQUIRED"
      ? "Isi total kuota untuk paket kustom, termasuk 0 jika tanpa pertemuan"
      : error instanceof GroupQuotaError && error.code === "INVALID_WEEKLY_QUOTA"
        ? "Batas sesi per minggu tidak boleh melebihi total kuota"
        : "Paket dan kuota tidak valid. Kuota harus bilangan bulat 0 sampai 100.000";
    return { success: false, error: message };
  }

  // Verify all courses exist
  const courseRecords = await relational(db).query.courses.findMany({
    where: inArray(courses.id, courseIds),
  });

  if (courseRecords.length !== courseIds.length) {
    return { success: false, error: "Satu atau lebih course tidak ditemukan" };
  }

  try {
    const { issueEnrollmentTokenWithGroup } = await import("@/lib/groups/enrollment-token-lifecycle");
    const { token, groupId } = await db.transaction((tx) => issueEnrollmentTokenWithGroup(tx, {
      courseIds,
      capacity,
      totalQuotaSessions: quota.totalQuotaSessions,
      weeklyQuotaSessions: quota.weeklyQuotaSessions,
      packageType: quota.packageType,
    }));

    revalidatePath("/admin/tokens");
    revalidatePath("/admin/groups");
    revalidatePath("/dashboard/groups");
    return { success: true, token, groupId };
  } catch (err: any) {
    console.error("Failed to generate enrollment token:", err instanceof Error ? err.name : "UnknownError");
    return { success: false, error: "Gagal membuat token" };
  }
}

/**
 * Delete / revoke a token and its group
 */
export async function deleteEnrollmentToken(tokenId: string) {
  await assertAdmin();

  try {
    await db.transaction(tx => deleteEnrollmentTokenGroup(tx, tokenId));

    revalidatePath("/admin/tokens");
    revalidatePath("/admin/groups");
    revalidatePath("/dashboard/groups");
    return { success: true };
  } catch (err: any) {
    console.error("Failed to delete token:", err);
    return { success: false, error: "Gagal menghapus token" };
  }
}
