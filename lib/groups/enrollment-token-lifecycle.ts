import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import type { db } from "@/db";
import { enrollmentTokenCourses, enrollmentTokens, groupCourses, groups } from "@/db/schema";
import { minutesAgo } from "@/lib/date-utils";
import type { PackageType } from "@/lib/group-constants";
import { getSemesterEndDate } from "@/lib/utils";
import { hashEnrollmentTokenCode, lockStudyGroupMembership } from "./study-group-members";
import { deleteStudyGroupRecord } from "./study-group-records";
import { resolveEnrollmentTokenQuota } from "./quota-policy";

export { hashEnrollmentTokenCode };

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function generateEnrollmentTokenCode(capacity: number, courseCount: number) {
  return `Zyx-${randomBytes(16).toString("hex").toUpperCase()}-${capacity}-${courseCount}`;
}

export async function issueEnrollmentTokenWithGroup(tx: Transaction, input: {
  courseIds: readonly string[]; capacity: number; totalQuotaSessions: number; weeklyQuotaSessions: number; packageType: PackageType;
}, now = new Date()) {
  const id = randomUUID();
  const groupId = randomUUID();
  const token = generateEnrollmentTokenCode(input.capacity, input.courseIds.length);
  const expiresAt = getSemesterEndDate(now);
  const quota = resolveEnrollmentTokenQuota(input);
  await tx.insert(groups).values({
    id: groupId,
    name: `Kelompok Token ${id.slice(0, 6)}`,
    ...quota,
    usedQuotaSessions: 0,
    academicYear: "2026/2027",
    semester: "Ganjil",
    startDate: now,
    endDate: expiresAt,
    status: "active",
    createdAt: now,
  });
  // Plaintext token is retained while admin and MCP reveal readers depend on
  // it; redemption resolves by tokenHash first and falls back to plaintext.
  await tx.insert(enrollmentTokens).values({ id, token, tokenHash: hashEnrollmentTokenCode(token), groupId, capacity: input.capacity, expiresAt, createdAt: now });
  await tx.insert(enrollmentTokenCourses).values(input.courseIds.map((courseId) => ({ tokenId: id, courseId })));
  await tx.insert(groupCourses).values(input.courseIds.map((courseId) => ({ id: randomUUID(), groupId, courseId, createdAt: now })));
  return { id, groupId, token };
}

export async function expireEnrollmentToken(tx: Transaction, id: string, now = new Date()) {
  const [row] = await tx.update(enrollmentTokens).set({ expiresAt: minutesAgo(1, now) }).where(eq(enrollmentTokens.id, id)).returning();
  return row;
}

export async function deleteEnrollmentTokenGroup(tx: Transaction, id: string) {
  const [binding] = await tx.select({ groupId: enrollmentTokens.groupId }).from(enrollmentTokens)
    .where(eq(enrollmentTokens.id, id)).limit(1);
  if (!binding || !await lockStudyGroupMembership(tx, binding.groupId)) return null;
  const [token] = await tx.select({ id: enrollmentTokens.id }).from(enrollmentTokens)
    .where(and(eq(enrollmentTokens.id, id), eq(enrollmentTokens.groupId, binding.groupId))).limit(1).for("update");
  return token ? deleteStudyGroupRecord(tx, binding.groupId) : null;
}
