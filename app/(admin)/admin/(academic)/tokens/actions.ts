"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { relational } from "@/db/relational";
import { enrollmentTokens, courses } from "@/db/schema";
import { assertAdmin } from "@/lib/auth/admin-guards";
import { desc, inArray } from "drizzle-orm";
import type { PackageType } from "@/lib/group-constants";
import { deleteEnrollmentTokenGroup } from "@/lib/groups/enrollment-token-lifecycle";
import { GroupQuotaError, resolveGroupQuota, resolveLegacyTokenQuota } from "@/lib/groups/quota-policy";

/**
 * Get all enrollment tokens for the admin panel
 */
export async function getEnrollmentTokens() {
  await assertAdmin();

  const tokens = await relational(db).query.enrollmentTokens.findMany({
    with: {
      tokenCourses: {
        with: {
          course: true,
        },
      },
      group: {
        with: {
          members: {
            with: {
              user: true,
            },
          },
        },
      },
    },
    orderBy: [desc(enrollmentTokens.createdAt)],
  });

  return tokens.map((t) => ({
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
              name: m.user.name,
              email: m.user.email,
            },
          })),
        }
      : null,
  }));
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
