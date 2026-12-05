import { db } from "@/db";
import { relational } from "@/db/relational";
import {
  groups,
  groupCourses,
  groupMembers,
  enrollmentTokens,
  enrollmentTokenCourses,
  user,
  studentQuizAttempts,
} from "@/db/schema";
import { eq, desc, ilike, or } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { getSemesterEndDate } from "@/lib/utils";
import { generateEnrollmentTokenCode } from "@/lib/groups/enrollment-token-lifecycle";
import { resolveGroupQuota, type GroupQuotaInput } from "@/lib/groups/quota-policy";
import { opsTokenCapacity } from "./token-input";

// Local copy of the plan 004 SHA-256 helper, identical algorithm: this base
// has no token_hash column export yet. Replace with the lifecycle import
// when plan 004 merges; do not diverge the algorithm.
export function hashEnrollmentTokenCode(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export interface ListStudyGroupsInput {
  courseId?: string;
  search?: string;
  hasTutor?: boolean;
}

export async function executeListStudyGroups(input: ListStudyGroupsInput) {
  const groupRows = await relational(db).query.groups.findMany({
    with: {
      courses: {
        with: {
          course: true,
        },
      },
      members: {
        with: {
          user: true,
        },
      },
      bookings: {
        with: {
          slot: {
            with: {
              tutor: true,
            },
          },
        },
      },
    },
    orderBy: [desc(groups.createdAt)],
    limit: 50,
  });

  let formatted = groupRows.map((g) => {
    const directCourses = g.courses.map((gc) => ({
      id: gc.course.id,
      title: gc.course.title,
    }));

    const memberList = g.members.map((m) => ({
      id: m.userId,
      name: m.user.name,
      email: m.user.email,
    }));

    const assignedTutors = Array.from(
      new Set(g.bookings.map((b) => b.slot?.tutor?.name).filter(Boolean))
    );

    return {
      id: g.id,
      name: g.name,
      packageName: g.packageName,
      memberCount: memberList.length,
      members: memberList,
      courses: directCourses,
      assignedTutors,
      status: g.status,
      createdAt: g.createdAt,
    };
  });

  if (input.courseId) {
    const cId = input.courseId.trim().toLowerCase();
    formatted = formatted.filter((g) => g.courses.some((c) => c.id.toLowerCase() === cId));
  }
  if (input.search) {
    const q = input.search.toLowerCase();
    formatted = formatted.filter((g) => g.name.toLowerCase().includes(q));
  }
  if (input.hasTutor !== undefined) {
    formatted = formatted.filter((g) => input.hasTutor ? g.assignedTutors.length > 0 : g.assignedTutors.length === 0);
  }

  return {
    summary: `Ditemukan ${formatted.length} kelompok belajar.`,
    data: formatted,
  };
}

export interface CreateStudyGroupInput extends GroupQuotaInput {
  name: string;
  courseIds: string[];
  capacity?: number;
}

export async function executeCreateStudyGroup(input: CreateStudyGroupInput, actorId?: string) {
  const name = input.name.trim();
  if (!name) throw new Error("Nama kelompok belajar wajib diisi.");
  if (!input.courseIds || input.courseIds.length === 0) {
    throw new Error("Pilih setidaknya satu mata kuliah untuk kelompok belajar.");
  }

  const quota = resolveGroupQuota(input);
  const groupId = `grp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date();
  const endDate = getSemesterEndDate(now);

  await db.transaction(async (tx) => {
    await tx.insert(groups).values({
      id: groupId,
      name,
      ...quota,
      usedQuotaSessions: 0,
      academicYear: "2026/2027",
      semester: "Ganjil",
      startDate: now,
      endDate,
      status: "active",
      notes: `Dibuat via Zyx Ops AI oleh ${actorId ?? "admin"}`,
    });

    for (const cId of input.courseIds) {
      await tx.insert(groupCourses).values({
        id: randomUUID(),
        groupId,
        courseId: cId.trim().toLowerCase(),
      });
    }
  });

  return {
    summary: `Kelompok belajar '${name}' (ID: ${groupId}) berhasil dibuat dengan paket '${quota.packageName}' untuk ${input.courseIds.length} mata kuliah.`,
    data: { id: groupId, name, ...quota, courses: input.courseIds },
  };
}

export interface AssignTutorToGroupInput {
  groupId: string;
  tutorId: string;
}

export async function executeAssignTutorToGroup(input: AssignTutorToGroupInput, _actorId?: string) {
  const groupId = input.groupId.trim();
  const tutorId = input.tutorId.trim();
  if (!groupId) throw new Error("ID Kelompok wajib diisi.");
  if (!tutorId) throw new Error("ID Tutor wajib diisi.");

  const targetGroup = await relational(db).query.groups.findFirst({ where: eq(groups.id, groupId) });
  if (!targetGroup) throw new Error(`Kelompok belajar '${groupId}' tidak ditemukan.`);

  const tutor = await relational(db).query.user.findFirst({ where: eq(user.id, tutorId) });
  if (!tutor) throw new Error(`Tutor dengan ID '${tutorId}' tidak ditemukan.`);

  // Update group notes or assign via audit
  await db
    .update(groups)
    .set({
      notes: `${targetGroup.notes ? `${targetGroup.notes}; ` : ""}Tutor pendamping: ${tutor.name} (${tutor.id})`,
      updatedAt: new Date(),
    })
    .where(eq(groups.id, groupId));

  return {
    summary: `Tutor '${tutor.name}' berhasil ditugaskan ke kelompok belajar '${targetGroup.name}'.`,
    data: { groupId, groupName: targetGroup.name, tutorId, tutorName: tutor.name },
  };
}

export interface CreateEnrollmentTokenInput extends GroupQuotaInput {
  courseIds: string[];
  capacity: number;
}

export async function executeCreateEnrollmentToken(input: CreateEnrollmentTokenInput, _actorId?: string) {
  const rawCourses = input.courseIds.map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (rawCourses.length === 0) throw new Error("Pilih setidaknya satu mata kuliah.");

  const capacity = opsTokenCapacity.parse(input.capacity);
  const quota = resolveGroupQuota(input);

  const now = new Date();
  const expiresAt = getSemesterEndDate(now);
  const tokenId = randomUUID();
  const groupId = randomUUID();
  const tokenString = generateEnrollmentTokenCode(capacity, rawCourses.length);

  await db.transaction(async (tx) => {
    await tx.insert(groups).values({
      id: groupId,
      name: `Kelompok Token ${tokenId.slice(0, 6)}`,
      ...quota,
      usedQuotaSessions: 0,
      startDate: now,
      endDate: expiresAt,
      status: "active",
      notes: "Dibuat via Zyx Ops AI",
    });

    for (const cId of rawCourses) {
      await tx.insert(groupCourses).values({
        id: randomUUID(),
        groupId,
        courseId: cId,
      });
    }

    await tx.insert(enrollmentTokens).values({
      id: tokenId,
      token: tokenString,
      tokenHash: hashEnrollmentTokenCode(tokenString),
      capacity,
      groupId,
      createdAt: now,
      expiresAt,
    });

    for (const cId of rawCourses) {
      await tx.insert(enrollmentTokenCourses).values({
        tokenId,
        courseId: cId,
      });
    }
  });

  return {
    summary: `Token aktivasi '${tokenString}' berhasil dibuat untuk ${rawCourses.length} mata kuliah dengan kuota ${capacity} orang.`,
    data: {
      tokenId,
      token: tokenString,
      capacity,
      courses: rawCourses,
      expiresAt: expiresAt.toISOString(),
      ...quota,
    },
  };
}

export interface ListEnrollmentTokensInput {
  courseId?: string;
  status?: "active" | "exhausted" | "expired";
}

export async function executeListEnrollmentTokens(input: ListEnrollmentTokensInput) {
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
    limit: 50,
  });

  const now = new Date();
  let list = tokens.map((t) => {
    const memberCount = t.group?.members?.length ?? 0;
    const isExpired = t.expiresAt ? new Date(t.expiresAt) < now : false;
    const isExhausted = memberCount >= t.capacity;
    const tokenStatus = isExpired ? "expired" : isExhausted ? "exhausted" : "active";

    return {
      id: t.id,
      token: t.token,
      capacity: t.capacity,
      usedCount: memberCount,
      remainingCount: Math.max(0, t.capacity - memberCount),
      status: tokenStatus,
      courses: t.tokenCourses.map((tc) => tc.course?.title || tc.courseId),
      expiresAt: t.expiresAt,
      createdAt: t.createdAt,
    };
  });

  if (input.status) {
    list = list.filter((t) => t.status === input.status);
  }

  return {
    summary: `Ditemukan ${list.length} token aktivasi.`,
    data: list,
  };
}

export interface DiagnoseStudentAccessInput {
  userIdentifier: string;
  courseId?: string;
}

export async function executeDiagnoseStudentAccess(input: DiagnoseStudentAccessInput) {
  const query = input.userIdentifier.trim().toLowerCase();
  if (!query) throw new Error("Identitas pengguna (nama, email, atau ID) wajib diisi.");

  const matchedUsers = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      lastActivityAt: user.lastActivityAt,
    })
    .from(user)
    .where(
      or(
        eq(user.id, query),
        ilike(user.email, `%${query}%`),
        ilike(user.name, `%${query}%`)
      )
    )
    .limit(5);

  if (matchedUsers.length === 0) {
    return {
      summary: `Pengguna '${input.userIdentifier}' tidak ditemukan dalam sistem.`,
      data: { found: false, userIdentifier: input.userIdentifier },
    };
  }

  const targetUser = matchedUsers[0];

  const memberships = await relational(db).query.groupMembers.findMany({
    where: eq(groupMembers.userId, targetUser.id),
    with: {
      group: {
        with: {
          courses: {
            with: {
              course: true,
            },
          },
        },
      },
    },
  });

  const now = new Date();
  const groupsList = memberships.map((m) => {
    const grp = m.group;
    const isExpired = grp.endDate ? new Date(grp.endDate) < now : false;
    return {
      groupId: grp.id,
      groupName: grp.name,
      status: isExpired ? "expired" : grp.status,
      packageName: grp.packageName,
      endDate: grp.endDate,
      courses: grp.courses.map((c) => ({
        id: c.course.id,
        title: c.course.title,
      })),
    };
  });

  const recentAttempts = await db
    .select({
      id: studentQuizAttempts.id,
      templateId: studentQuizAttempts.templateId,
      score: studentQuizAttempts.score,
      status: studentQuizAttempts.status,
      submittedAt: studentQuizAttempts.submittedAt,
    })
    .from(studentQuizAttempts)
    .where(eq(studentQuizAttempts.studentId, targetUser.id))
    .orderBy(desc(studentQuizAttempts.startedAt))
    .limit(3);

  let courseAccessEvaluation = null;
  if (input.courseId) {
    const cId = input.courseId.trim().toLowerCase();
    const activeGroupWithCourse = groupsList.find(
      (g) => g.status === "active" && g.courses.some((c) => c.id.toLowerCase() === cId || c.title.toLowerCase().includes(cId))
    );
    const expiredGroupWithCourse = groupsList.find(
      (g) => g.status === "expired" && g.courses.some((c) => c.id.toLowerCase() === cId || c.title.toLowerCase().includes(cId))
    );

    if (activeGroupWithCourse) {
      courseAccessEvaluation = {
        hasAccess: true,
        reason: `Memiliki akses aktif melalui kelompok '${activeGroupWithCourse.groupName}' (paket ${activeGroupWithCourse.packageName}) hingga ${activeGroupWithCourse.endDate ? new Date(activeGroupWithCourse.endDate).toLocaleDateString("id-ID") : "akhir semester"}.`,
      };
    } else if (expiredGroupWithCourse) {
      courseAccessEvaluation = {
        hasAccess: false,
        reason: `Akses telah kedaluwarsa sejak ${expiredGroupWithCourse.endDate ? new Date(expiredGroupWithCourse.endDate).toLocaleDateString("id-ID") : "periode sebelumnya"} (kelompok '${expiredGroupWithCourse.groupName}').`,
      };
    } else {
      courseAccessEvaluation = {
        hasAccess: false,
        reason: `Murid belum terdaftar pada kelompok belajar yang mencakup mata kuliah '${input.courseId}'.`,
      };
    }
  }

  const isInterruptedQuiz = recentAttempts.some((a) => a.status === "in_progress" || (!a.submittedAt && a.status !== "completed"));

  return {
    summary: `Hasil Diagnosa Akun Murid '${targetUser.name}' (${targetUser.email}): ${
      groupsList.length > 0 ? `terdaftar di ${groupsList.length} kelompok` : "belum terdaftar di kelompok manapun"
    }.${courseAccessEvaluation ? ` Evaluasi Akses: ${courseAccessEvaluation.reason}` : ""}${
      isInterruptedQuiz ? " Ditemukan sesi kuis yang belum selesai/terputus." : ""
    }`,
    data: {
      user: targetUser,
      groups: groupsList,
      recentAttempts,
      courseAccessEvaluation,
      hasInterruptedAttempt: isInterruptedQuiz,
    },
  };
}
