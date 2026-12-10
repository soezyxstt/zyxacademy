import { and, asc, desc, eq, exists, gte, inArray, isNull, lte, ne, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { bookingRescheduleTickets, bookings, courses, groupCourses, groups, mataKuliah, pengguna, penugasanTutor, tutorCourses, tutorSlots, user } from "@/db/schema";
import { listTutorAccessibleCourses, type DbExecutor } from "@/lib/auth/tutor-access";
import type { AssignedActiveCourseItem } from "./tutor-read-model";

export async function getTutorDashboardReadModel(
  tutorId: string,
  today: string,
  week: { startIso: string; endIso: string },
  executor?: DbExecutor,
  readAccessibleCourses: typeof listTutorAccessibleCourses = listTutorAccessibleCourses,
) {
  const client = (executor ?? db) as typeof db;
  tutorId = tutorId.trim();
  if (!tutorId) throw new Error("TUTOR_ID_REQUIRED");
  const allowAdmin = false;
  const ownsBooking = exists(client.select({ one: sql`1` }).from(bookings)
    .innerJoin(tutorSlots, eq(bookings.slotId, tutorSlots.id))
    .where(and(eq(bookings.id, bookingRescheduleTickets.bookingId), eq(tutorSlots.tutorId, tutorId))));
  const ticketFilter = and(eq(bookingRescheduleTickets.status, "pending"), or(
    eq(bookingRescheduleTickets.tutorId, tutorId),
    and(isNull(bookingRescheduleTickets.tutorId), ownsBooking),
  ));

  // Wave 1: parallelize all tutor-scoped read queries that depend only on tutorId/today/week.
  const [
    userWithPenggunaRows,
    accessibleCoursesList,
    allCanonicalRows,
    legacyTutorCourses,
    weekRows,
    upcomingSessions,
    ticketCountRows,
    pendingTickets,
  ] = await Promise.all([
    client
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        penggunaId: pengguna.id,
        penggunaStatus: pengguna.status,
      })
      .from(user)
      .leftJoin(pengguna, eq(pengguna.id, user.id))
      .where(eq(user.id, tutorId))
      .limit(1),
    (executor ? listTutorAccessibleCourses : readAccessibleCourses)(
      tutorId,
      { allowAdmin },
      executor,
    ),
    client
      .select({
        mataKuliahId: penugasanTutor.mataKuliahId,
        code: mataKuliah.code,
        title: mataKuliah.title,
        status: mataKuliah.status,
        legacyCourseId: mataKuliah.legacyCourseId,
      })
      .from(penugasanTutor)
      .leftJoin(mataKuliah, eq(penugasanTutor.mataKuliahId, mataKuliah.id))
      .where(eq(penugasanTutor.penggunaId, tutorId)),
    client
      .select({
        courseId: tutorCourses.courseId,
        courseRecordId: courses.id,
        title: courses.title,
      })
      .from(tutorCourses)
      .leftJoin(courses, eq(tutorCourses.courseId, courses.id))
      .where(eq(tutorCourses.tutorId, tutorId)),
    client.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(bookings)
      .innerJoin(tutorSlots, eq(bookings.slotId, tutorSlots.id))
      .where(and(eq(tutorSlots.tutorId, tutorId), gte(bookings.sessionDate, week.startIso), lte(bookings.sessionDate, week.endIso), ne(bookings.status, "cancelled"))),
    client.select({ id: bookings.id, sessionDate: bookings.sessionDate, startTime: bookings.startTime,
      endTime: bookings.endTime, mode: bookings.mode, topic: bookings.topic,
      courseTitle: courses.title, groupName: groups.name })
      .from(bookings).innerJoin(tutorSlots, eq(bookings.slotId, tutorSlots.id))
      .leftJoin(courses, eq(bookings.courseId, courses.id)).leftJoin(groups, eq(bookings.groupId, groups.id))
      .where(and(eq(tutorSlots.tutorId, tutorId), gte(bookings.sessionDate, today), notInArray(bookings.status, ["cancelled", "completed"])))
      .orderBy(asc(bookings.sessionDate), sql`coalesce(nullif(${bookings.startTime}, ''), '00:00')`, desc(bookings.bookedAt)).limit(5),
    client.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(bookingRescheduleTickets).where(ticketFilter),
    client.select({ id: bookingRescheduleTickets.id, type: bookingRescheduleTickets.type, reason: bookingRescheduleTickets.reason })
      .from(bookingRescheduleTickets).where(ticketFilter).orderBy(desc(bookingRescheduleTickets.createdAt)).limit(5),
  ]);

  if (userWithPenggunaRows.length === 0) {
    throw new Error("USER_NOT_FOUND");
  }

  const tutorRow = userWithPenggunaRows[0];
  const tutorStatus = tutorRow.penggunaStatus ?? "active";
  if (tutorRow.penggunaId && tutorStatus !== "active") {
    throw new Error("TUTOR_INACTIVE");
  }

  const assignedActiveCourses: AssignedActiveCourseItem[] = [];
  const assignedCourseIdentifiers = new Set<string>();

  // Wave 2: reuse course metadata already fetched in Wave 1; only query DB for any missing IDs.
  if (accessibleCoursesList.length > 0) {
    const mkMap = new Map<string, { id: string; code: string; title: string; status: string; legacyCourseId: string | null }>();
    for (const row of allCanonicalRows) {
      if (row.mataKuliahId && row.title !== null && row.code !== null && row.status !== null) {
        mkMap.set(row.mataKuliahId, {
          id: row.mataKuliahId,
          code: row.code,
          title: row.title,
          status: row.status,
          legacyCourseId: row.legacyCourseId ?? null,
        });
      }
    }

    const legacyMap = new Map<string, { id: string; title: string }>();
    for (const row of legacyTutorCourses) {
      if (row.courseRecordId && row.title !== null) {
        legacyMap.set(row.courseRecordId, { id: row.courseRecordId, title: row.title });
      }
    }

    const missingCourseIds = accessibleCoursesList
      .map((c) => c.courseId)
      .filter((id) => !mkMap.has(id) && !legacyMap.has(id));

    if (missingCourseIds.length > 0) {
      const [mkRows, legacyRows] = await Promise.all([
        client
          .select({
            id: mataKuliah.id,
            code: mataKuliah.code,
            title: mataKuliah.title,
            status: mataKuliah.status,
            legacyCourseId: mataKuliah.legacyCourseId,
          })
          .from(mataKuliah)
          .where(inArray(mataKuliah.id, missingCourseIds)),
        client
          .select({
            id: courses.id,
            title: courses.title,
          })
          .from(courses)
          .where(inArray(courses.id, missingCourseIds)),
      ]);

      for (const mk of mkRows) {
        mkMap.set(mk.id, mk);
      }
      for (const leg of legacyRows) {
        legacyMap.set(leg.id, leg);
      }
    }

    for (const item of accessibleCoursesList) {
      const mk = mkMap.get(item.courseId);
      if (mk) {
        if (mk.status === "active") {
          assignedActiveCourses.push({
            courseId: mk.id,
            code: mk.code,
            title: mk.title,
            legacyCourseId: mk.legacyCourseId ?? null,
            source: item.source,
            isCompatibilityFallback: item.isCompatibilityFallback,
          });
          assignedCourseIdentifiers.add(mk.id);
          if (mk.legacyCourseId) {
            assignedCourseIdentifiers.add(mk.legacyCourseId);
          }
        }
      } else {
        const leg = legacyMap.get(item.courseId);
        if (leg) {
          assignedActiveCourses.push({
            courseId: leg.id,
            code: leg.id,
            title: leg.title,
            legacyCourseId: leg.id,
            source: item.source,
            isCompatibilityFallback: true,
          });
          assignedCourseIdentifiers.add(leg.id);
        }
      }
    }
  }

  // Handle pure legacy tutor_courses when not already present and not blocked by any canonical row
  const blockedCourseIds = new Set<string>();
  for (const r of allCanonicalRows) {
    if (r.mataKuliahId) blockedCourseIds.add(r.mataKuliahId);
    if (r.legacyCourseId) blockedCourseIds.add(r.legacyCourseId);
  }

  for (const leg of legacyTutorCourses) {
    const cId = leg.courseId;
    if (
      !assignedCourseIdentifiers.has(cId) &&
      !blockedCourseIds.has(cId)
    ) {
      assignedActiveCourses.push({
        courseId: cId,
        code: cId,
        title: leg.title || cId,
        legacyCourseId: cId,
        source: "compatibility_fallback",
        isCompatibilityFallback: true,
      });
      assignedCourseIdentifiers.add(cId);
    }
  }

  // Wave 3: eligible active groups matching assigned course identifiers.
  const assignedIds = Array.from(assignedCourseIdentifiers);
  const groupMatches = assignedIds.length ? await client
    .select({ groupId: groups.id, courseId: groupCourses.courseId })
    .from(groupCourses)
    .innerJoin(groups, eq(groups.id, groupCourses.groupId))
    .where(and(eq(groups.status, "active"), inArray(groupCourses.courseId, assignedIds))) : [];
  const groupCoursesById = new Map<string, Set<string>>();
  for (const row of groupMatches) {
    const matched = groupCoursesById.get(row.groupId) ?? new Set<string>();
    matched.add(row.courseId);
    groupCoursesById.set(row.groupId, matched);
  }
  const eligibleGroups = Array.from(groupCoursesById, ([id, matched]) => ({ id, matchedCourseIds: Array.from(matched) }));

  return { assignedActiveCourses, eligibleGroups, sessionsThisWeek: weekRows[0]?.count ?? 0,
    pendingTicketCount: ticketCountRows[0]?.count ?? 0, pendingTickets, upcomingSessions };
}
