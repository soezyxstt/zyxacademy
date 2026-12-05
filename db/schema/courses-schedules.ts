import { relations, sql } from "drizzle-orm";
import { pgTable, text, bigint, boolean, timestamp, jsonb, check, index, uniqueIndex } from "drizzle-orm/pg-core";
import { account, accountLocalePreferences, emailNotificationPreferences, pengguna, session, user } from "./core-auth";

export const courses = pgTable("courses", {
 id: text("id").primaryKey(),
 title: text("title").notNull(),
 translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title" | "description">>(),
 category: text("category", { enum: [
 "Matematika",
 "Fisika",
 "Astronomi",
 "Kimia",
 "Aktuaria",
 "Mikrobiologi",
 "Biologi",
 "Rekayasa Hayati",
 "Rekayasa Pertanian",
 "Rekayasa Kehutanan",
 "Teknologi Pasca Panen",
 "Sains dan Teknologi Farmasi",
 "Farmasi Klinik dan Komunitas",
 "Teknik Pertambangan",
 "Teknik Perminyakan",
 "Teknik Geofisika",
 "Teknik Metalurgi",
 "Teknik Geologi",
 "Meteorologi",
 "Oseanografi",
 "Teknik Geodesi dan Geomatika",
 "Teknik Kimia",
 "Teknik Fisika",
 "Teknik Industri",
 "Teknik Pangan",
 "Manajemen Rekayasa",
 "Teknik Bioenergi dan Kemurgi",
 "Teknik Industri (Kampus Cirebon)",
 "Teknik Elektro",
 "Teknik Informatika",
 "Teknik Tenaga Listrik",
 "Teknik Telekomunikasi",
 "Sistem dan Teknologi Informasi",
 "Teknik Biomedis",
 "Teknik Mesin",
 "Teknik Dirgantara",
 "Teknik Material",
 "Teknik Sipil",
 "Teknik Lingkungan",
 "Teknik Kelautan",
 "Rekayasa Infrastruktur Lingkungan",
 "Teknik dan Pengelolaan Sumber Daya Air",
 "Arsitektur",
 "Perencanaan Wilayah dan Kota",
 "Perencanaan Wilayah dan Kota (Kampus Cirebon)",
 "Seni Rupa",
 "Kriya (Kampus Cirebon)",
 "Kriya",
 "Desain Interior",
 "Desain Komunikasi Visual",
 "Desain Produk",
 "Manajemen",
 "Kewirausahaan",
 "TPB",
 "Rekayasa Umum",
 "PKA",
 ] }).notNull(),
 description: text("description"),
});

// Enrollments Table
export const enrollments = pgTable(
 "enrollments",
 {
  id: text("id").primaryKey(),
  userId: text("user_id").references(() => user.id).notNull(),
  courseId: text("course_id").references(() => courses.id).notNull(),
  enrolledAt: timestamp("enrolled_at", { withTimezone: true }).defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), // Locks out students once the semester ends
 },
 (table) => [
  index("enrollments_user_course_idx").on(table.userId, table.courseId),
  index("enrollments_course_idx").on(table.courseId),
 ],
);

// Progress (Materials) Table
export const progress = pgTable(
 "progress",
 {
  id: text("id").primaryKey(),
  userId: text("user_id").references(() => user.id),
  materialId: text("material_id"), // Ideally references a materials table
  status: text("status").default("completed"),
  completedAt: timestamp("completed_at", { withTimezone: true }).defaultNow(),
 },
 (table) => [
  index("progress_user_material_idx").on(table.userId, table.materialId),
 ],
);

// Exams (Quizzes and Tryouts) Table
export const exams = pgTable(
  "exams",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id").references(() => courses.id).notNull(),
    title: text("title").notNull(),
    titleEn: text("title_en"),
    type: text("type").$type<"quiz" | "tryout">().notNull(), // Specifies if it is a quiz or tryout
    status: text("status").$type<"draft" | "published" | "ended">().default("draft").notNull(), // Can be draft, published, or ended
    settings: jsonb("settings"), // Stores specific limits like "only three submissions" or "one time only"
    openAt: timestamp("open_at", { withTimezone: true }),
    closeAt: timestamp("close_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [
    index("exams_course_type_status_idx").on(table.courseId, table.type, table.status),
  ],
);

// Questions Table
export const questions = pgTable(
 "questions",
 {
  id: text("id").primaryKey(),
  examId: text("exam_id").references(() => exams.id).notNull(),
  type: text("type").notNull(), // 'short_answer', 'multiple_choice', 'essay'
  content: jsonb("content").notNull(), // Hybrid approach using JSON blob for question data, options, and correct answers
  order: bigint("order", { mode: "number" }).notNull(),
 },
 (table) => [
  index("questions_exam_idx").on(table.examId),
 ],
);

// Submissions Table
export const submissions = pgTable(
	"submissions",
	{
		id: text("id").primaryKey(),
		userId: text("user_id")
			.references(() => user.id)
			.notNull(),
		examId: text("exam_id")
			.references(() => exams.id)
			.notNull(),
		status: text("status")
			.$type<"completed" | "pending_review" | "graded" | "late">()
			.default("completed")
			.notNull(), // Uses "pending_review" for essays
		score: bigint("score", { mode: "number" }), // Stores calculated score
		teacherNotes: text("teacher_notes"), // Allows teacher to manually input feedback/notes
		answersSnapshot: jsonb("answers_snapshot"),
		questionsSnapshot: jsonb("questions_snapshot"),
		submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow(),
		attemptNumber: bigint("attempt_number", { mode: "number" }),
		leaderboardEligible: boolean("leaderboard_eligible").default(true).notNull(),
	},
	(table) => [
		uniqueIndex("idx_submissions_user_exam_attempt").on(
			table.userId,
			table.examId,
			table.attemptNumber,
		),
	],
);

// Groups Table
export const groups = pgTable("groups", {
	id: text("id").primaryKey(),
	name: text("name").notNull(),
	packageType: text("package_type")
		.$type<"reguler_15" | "intensif_30" | "super_intensif_45" | "custom">()
		.default("reguler_15")
		.notNull(),
	packageName: text("package_name").notNull().default("Paket Reguler (15 Sesi)"),
	totalQuotaSessions: bigint("total_quota_sessions", { mode: "number" }).default(15).notNull(),
	usedQuotaSessions: bigint("used_quota_sessions", { mode: "number" }).default(0).notNull(),
	weeklyQuotaSessions: bigint("weekly_quota_sessions", { mode: "number" }).default(2).notNull(),
	academicYear: text("academic_year").default("2026/2027").notNull(),
	semester: text("semester").default("Ganjil").notNull(),
	startDate: timestamp("start_date", { withTimezone: true }),
	endDate: timestamp("end_date", { withTimezone: true }),
	status: text("status")
		.$type<"active" | "completed" | "inactive" | "archived">()
		.default("active")
		.notNull(),
	notes: text("notes"),
	createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	updatedAt: timestamp("updated_at", { withTimezone: true })
		.defaultNow()
		.$onUpdate(() => new Date())
		.notNull(),
});

// Group Courses Table (Courses assigned to a study group)
export const groupCourses = pgTable(
	"group_courses",
	{
		id: text("id").primaryKey(),
		groupId: text("group_id")
			.notNull()
			.references(() => groups.id, { onDelete: "cascade" }),
		courseId: text("course_id")
			.notNull()
			.references(() => courses.id, { onDelete: "cascade" }),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		index("group_courses_group_idx").on(table.groupId),
		index("group_courses_course_idx").on(table.courseId),
	]
);

// Group Members Table (Many-to-Many between User and Groups)
export const groupMembers = pgTable(
	"group_members",
	{
		id: text("id").primaryKey(),
		groupId: text("group_id")
			.notNull()
			.references(() => groups.id, { onDelete: "cascade" }),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		role: text("role").$type<"leader" | "member">().default("member").notNull(),
		joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
	},
	(table) => [
		index("group_members_group_idx").on(table.groupId),
		index("group_members_user_idx").on(table.userId),
	]
);

// Enrollment Tokens Table
export const enrollmentTokens = pgTable(
	"enrollment_tokens",
	{
		id: text("id").primaryKey(),
		token: text("token").notNull().unique(),
		tokenHash: text("token_hash").unique(),
		groupId: text("group_id")
			.notNull()
			.references(() => groups.id, { onDelete: "cascade" }),
		capacity: bigint("capacity", { mode: "number" }).default(1).notNull(), // Capacity from 1 to 5 people
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
	},
	(table) => [
		index("enrollment_tokens_group_idx").on(table.groupId),
	]
);

// Enrollment Token Courses Join Table (Many-to-Many between Token and Courses)
export const enrollmentTokenCourses = pgTable(
	"enrollment_token_courses",
	{
		tokenId: text("token_id")
			.notNull()
			.references(() => enrollmentTokens.id, { onDelete: "cascade" }),
		courseId: text("course_id")
			.notNull()
			.references(() => courses.id, { onDelete: "cascade" }),
	},
	(table) => [
		index("token_courses_token_idx").on(table.tokenId),
		index("token_courses_course_idx").on(table.courseId),
	]
);

// Discount Vouchers Table (Referral codes and discount vouchers for student plans)
export const discountVouchers = pgTable(
	"discount_vouchers",
	{
		id: text("id").primaryKey(),
		code: text("code").notNull().unique(),
		discountPercent: bigint("discount_percent", { mode: "number" }).notNull(),
		maxQuota: bigint("max_quota", { mode: "number" }).default(1).notNull(),
		usedQuota: bigint("used_quota", { mode: "number" }).default(0).notNull(),
		expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
		isActive: boolean("is_active").default(true).notNull(),
		description: text("description"),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.$onUpdate(() => /* @__PURE__ */ new Date())
			.notNull(),
	},
	(table) => [
		index("discount_vouchers_code_idx").on(table.code),
		index("discount_vouchers_is_active_idx").on(table.isActive),
	]
);

// Tutor Courses Table (Which courses a tutor can teach)
export const tutorCourses = pgTable(
 "tutor_courses",
 {
 id: text("id").primaryKey(),
 tutorId: text("tutor_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("tutor_courses_tutor_idx").on(table.tutorId),
 index("tutor_courses_course_idx").on(table.courseId),
 ]
);

// Tutor Slots Table (Dated availability slots listed by tutors)
export const tutorSlots = pgTable(
  "tutor_slots",
  {
    id: text("id").primaryKey(),
    tutorId: text("tutor_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    dayOfWeek: text("day_of_week").notNull(), // 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'
    startTime: text("start_time").notNull(), // '09:00'
    endTime: text("end_time").notNull(), // '10:30'
    mode: text("mode").$type<"online" | "offline">().default("online").notNull(),
    location: text("location"), // Physical room/branch when offline
    // Nullable only for legacy rows. Canonical writes must provide YYYY-MM-DD.
    sessionDate: text("session_date"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("tutor_slots_tutor_idx").on(table.tutorId),
    index("tutor_slots_tutor_date_idx").on(table.tutorId, table.sessionDate),
    uniqueIndex("tutor_slots_exact_unique_idx").on(
      table.tutorId,
      table.sessionDate,
      table.startTime,
      table.endTime,
    ),
  ]
);

// Bookings Table (Appointments chosen by students)
export const bookings = pgTable(
  "bookings",
  {
    id: text("id").primaryKey(),
    slotId: text("slot_id")
      .notNull()
      .references(() => tutorSlots.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    status: text("status")
      .$type<"scheduled" | "completed" | "cancelled" | "rescheduled">()
      .default("scheduled")
      .notNull(),
    sessionDate: text("session_date"), // ISO date e.g. "2026-08-25"
    startTime: text("start_time"), // e.g. "09:00"
    endTime: text("end_time"), // e.g. "10:30"
    mode: text("mode").$type<"online" | "offline">().default("online").notNull(),
    location: text("location"),
    googleMeetUrl: text("google_meet_url"),
    googleMeetSpaceName: text("google_meet_space_name"),
    lastModifiedBy: text("last_modified_by").references(() => user.id, { onDelete: "set null" }),
    lastModifiedAt: timestamp("last_modified_at", { withTimezone: true }).defaultNow().notNull(),
    topic: text("topic"), // Discussion topic entered by students before session
    preSessionNotes: text("pre_session_notes"),
    preSessionAttachments: jsonb("pre_session_attachments").$type<
      Array<{
        id: string;
        name: string;
        url: string;
        size?: number;
        type?: string;
        uploadedBy: string;
        uploadedByName: string;
        uploadedAt: string;
      }>
    >(),
    postSessionNotes: text("post_session_notes"), // Summary/notes written by tutor
    postSessionAttachments: jsonb("post_session_attachments").$type<
      Array<{
        id: string;
        name: string;
        url: string;
        size?: number;
        type?: string;
        uploadedBy: string;
        uploadedByName: string;
        uploadedAt: string;
      }>
    >(),
    postSessionLinkUrl: text("post_session_link_url"),
    postSessionLinkTitle: text("post_session_link_title"),
    postSessionLinkDescription: text("post_session_link_description"),
    postSessionLinkImage: text("post_session_link_image"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedById: text("completed_by_id").references(() => user.id, { onDelete: "set null" }),
    bookedAt: timestamp("booked_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("bookings_occupied_slot_unique_idx")
      .on(table.slotId)
      .where(sql`${table.status} <> 'cancelled'`),
    index("bookings_slot_idx").on(table.slotId),
    index("bookings_student_idx").on(table.studentId),
    index("bookings_group_idx").on(table.groupId),
    index("bookings_status_idx").on(table.status),
    index("bookings_session_date_idx").on(table.sessionDate),
  ]
);

// Normalized resources attached to a booked tutorial session.
export const bookingResources = pgTable(
  "booking_resources",
  {
    id: text("id").primaryKey(),
    bookingId: text("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    phase: text("phase").$type<"pre" | "post">().notNull(),
    kind: text("kind").$type<"link" | "file" | "recording">().notNull(),
    label: text("label").notNull(),
    url: text("url").notNull(),
    fileName: text("file_name"),
    mimeType: text("mime_type"),
    sizeBytes: bigint("size_bytes", { mode: "number" }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdById: text("created_by_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("booking_resources_booking_idx").on(table.bookingId),
    index("booking_resources_booking_phase_idx").on(table.bookingId, table.phase),
    index("booking_resources_creator_idx").on(table.createdById),
    check("booking_resources_phase_check", sql`${table.phase} IN ('pre', 'post')`),
    check("booking_resources_kind_check", sql`${table.kind} IN ('link', 'file', 'recording')`),
    check("booking_resources_size_check", sql`${table.sizeBytes} IS NULL OR ${table.sizeBytes} >= 0`),
  ],
);

// Audit Trail & Activity Log for Group Bookings
export const bookingAuditLogs = pgTable(
  "booking_audit_logs",
  {
    id: text("id").primaryKey(),
    bookingId: text("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    groupId: text("group_id")
      .references(() => groups.id, { onDelete: "cascade" }),
    actorId: text("actor_id")
      .references(() => user.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_booking_audit_booking_id").on(table.bookingId),
    index("idx_booking_audit_group_id").on(table.groupId),
    index("idx_booking_audit_actor_id").on(table.actorId),
  ]
);

// Reschedule & Cancellation Tickets
export const bookingRescheduleTickets = pgTable(
  "booking_reschedule_tickets",
  {
    id: text("id").primaryKey(),
    bookingId: text("booking_id")
      .notNull()
      .references(() => bookings.id, { onDelete: "cascade" }),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    requestedById: text("requested_by_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tutorId: text("tutor_id")
      .references(() => user.id, { onDelete: "set null" }),
    type: text("type").$type<"reschedule" | "cancellation">().default("reschedule").notNull(),
    status: text("status").$type<"pending" | "approved" | "rejected">().default("pending").notNull(),
    reason: text("reason").notNull(),
    proposedSlotId: text("proposed_slot_id")
      .references(() => tutorSlots.id, { onDelete: "set null" }),
    proposedDate: text("proposed_date"),
    decisionNotes: text("decision_notes"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedById: text("decided_by_id")
      .references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_reschedule_booking_id").on(table.bookingId),
    index("idx_reschedule_group_id").on(table.groupId),
    index("idx_reschedule_status").on(table.status),
  ]
);

// Discussion Thread Messages inside Reschedule Tickets
export const bookingTicketMessages = pgTable(
  "booking_ticket_messages",
  {
    id: text("id").primaryKey(),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => bookingRescheduleTickets.id, { onDelete: "cascade" }),
    senderId: text("sender_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    message: text("message").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_ticket_messages_ticket_id").on(table.ticketId),
    index("idx_ticket_messages_sender_id").on(table.senderId),
  ]
);

// Academic Schedules Table (Ujian Resmi ITB, Tryout, Kuis)
export const academicSchedules = pgTable(
  "academic_schedules",
  {
    id: text("id").primaryKey(),
    type: text("type").$type<"official_exam" | "tryout" | "quiz" | "general">().default("official_exam").notNull(),
    title: text("title").notNull(),
    courseId: text("course_id")
      .references(() => courses.id, { onDelete: "set null" }),
    description: text("description"),
    startDate: timestamp("start_date", { withTimezone: true }).notNull(),
    endDate: timestamp("end_date", { withTimezone: true }),
    location: text("location"),
    createdById: text("created_by_id")
      .references(() => user.id, { onDelete: "set null" }),
    status: text("status").$type<"published" | "draft" | "archived">().default("published").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_academic_sched_type").on(table.type),
    index("idx_academic_sched_course_id").on(table.courseId),
    index("idx_academic_sched_start_date").on(table.startDate),
  ]
);

// Relations for user
export const userRelations = relations(user, ({ many, one }) => ({
  sessions: many(session),
  accounts: many(account),
  tutorCourses: many(tutorCourses),
  tutorSlots: many(tutorSlots),
  bookingResources: many(bookingResources),
  enrollments: many(enrollments),
  emailNotificationPreferences: one(emailNotificationPreferences, {
    fields: [user.id],
    references: [emailNotificationPreferences.userId],
  }),
  accountLocalePreference: one(accountLocalePreferences, {
   fields: [user.id],
   references: [accountLocalePreferences.userId],
  }),
  pengguna: one(pengguna, {
    fields: [user.id],
    references: [pengguna.id],
  }),
}));

export const emailNotificationPreferencesRelations = relations(emailNotificationPreferences, ({ one }) => ({
  user: one(user, {
    fields: [emailNotificationPreferences.userId],
    references: [user.id],
  }),
}));

export const accountLocalePreferencesRelations = relations(accountLocalePreferences, ({ one }) => ({
 user: one(user, {
  fields: [accountLocalePreferences.userId],
  references: [user.id],
 }),
}));

// Relations for groups & enrollment tokens
export const groupsRelations = relations(groups, ({ many }) => ({
  members: many(groupMembers),
  courses: many(groupCourses),
  tokens: many(enrollmentTokens),
  bookings: many(bookings),
  rescheduleTickets: many(bookingRescheduleTickets),
  auditLogs: many(bookingAuditLogs),
}));

export const groupCoursesRelations = relations(groupCourses, ({ one }) => ({
  group: one(groups, {
    fields: [groupCourses.groupId],
    references: [groups.id],
  }),
  course: one(courses, {
    fields: [groupCourses.courseId],
    references: [courses.id],
  }),
}));

export const groupMembersRelations = relations(groupMembers, ({ one }) => ({
  group: one(groups, {
    fields: [groupMembers.groupId],
    references: [groups.id],
  }),
  user: one(user, {
    fields: [groupMembers.userId],
    references: [user.id],
  }),
}));

export const enrollmentTokensRelations = relations(enrollmentTokens, ({ one, many }) => ({
  group: one(groups, {
    fields: [enrollmentTokens.groupId],
    references: [groups.id],
  }),
  tokenCourses: many(enrollmentTokenCourses),
}));

export const enrollmentTokenCoursesRelations = relations(enrollmentTokenCourses, ({ one }) => ({
  token: one(enrollmentTokens, {
    fields: [enrollmentTokenCourses.tokenId],
    references: [enrollmentTokens.id],
  }),
  course: one(courses, {
    fields: [enrollmentTokenCourses.courseId],
    references: [courses.id],
  }),
}));

// Relations for enrollments
export const enrollmentsRelations = relations(enrollments, ({ one }) => ({
  user: one(user, {
    fields: [enrollments.userId],
    references: [user.id],
  }),
  course: one(courses, {
    fields: [enrollments.courseId],
    references: [courses.id],
  }),
}));

// Relations for tutorCourses
export const tutorCoursesRelations = relations(tutorCourses, ({ one }) => ({
  tutor: one(user, {
    fields: [tutorCourses.tutorId],
    references: [user.id],
  }),
  course: one(courses, {
    fields: [tutorCourses.courseId],
    references: [courses.id],
  }),
}));

// Relations for tutorSlots
export const tutorSlotsRelations = relations(tutorSlots, ({ one, many }) => ({
  tutor: one(user, {
    fields: [tutorSlots.tutorId],
    references: [user.id],
  }),
  bookings: many(bookings),
  proposedTickets: many(bookingRescheduleTickets),
}));

// Relations for bookings
export const bookingsRelations = relations(bookings, ({ one, many }) => ({
  slot: one(tutorSlots, {
    fields: [bookings.slotId],
    references: [tutorSlots.id],
  }),
  student: one(user, {
    fields: [bookings.studentId],
    references: [user.id],
  }),
  lastModifier: one(user, {
    fields: [bookings.lastModifiedBy],
    references: [user.id],
  }),
  completedBy: one(user, {
    fields: [bookings.completedById],
    references: [user.id],
  }),
  course: one(courses, {
    fields: [bookings.courseId],
    references: [courses.id],
  }),
  group: one(groups, {
    fields: [bookings.groupId],
    references: [groups.id],
  }),
  auditLogs: many(bookingAuditLogs),
  rescheduleTickets: many(bookingRescheduleTickets),
  resources: many(bookingResources),
}));

// Relations for normalized booking resources
export const bookingResourcesRelations = relations(bookingResources, ({ one }) => ({
  booking: one(bookings, {
    fields: [bookingResources.bookingId],
    references: [bookings.id],
  }),
  creator: one(user, {
    fields: [bookingResources.createdById],
    references: [user.id],
  }),
}));

// Relations for bookingAuditLogs
export const bookingAuditLogsRelations = relations(bookingAuditLogs, ({ one }) => ({
  booking: one(bookings, {
    fields: [bookingAuditLogs.bookingId],
    references: [bookings.id],
  }),
  group: one(groups, {
    fields: [bookingAuditLogs.groupId],
    references: [groups.id],
  }),
  actor: one(user, {
    fields: [bookingAuditLogs.actorId],
    references: [user.id],
  }),
}));

// Relations for bookingRescheduleTickets
export const bookingRescheduleTicketsRelations = relations(bookingRescheduleTickets, ({ one, many }) => ({
  booking: one(bookings, {
    fields: [bookingRescheduleTickets.bookingId],
    references: [bookings.id],
  }),
  group: one(groups, {
    fields: [bookingRescheduleTickets.groupId],
    references: [groups.id],
  }),
  requestedBy: one(user, {
    fields: [bookingRescheduleTickets.requestedById],
    references: [user.id],
  }),
  tutor: one(user, {
    fields: [bookingRescheduleTickets.tutorId],
    references: [user.id],
  }),
  proposedSlot: one(tutorSlots, {
    fields: [bookingRescheduleTickets.proposedSlotId],
    references: [tutorSlots.id],
  }),
  decidedBy: one(user, {
    fields: [bookingRescheduleTickets.decidedById],
    references: [user.id],
  }),
  messages: many(bookingTicketMessages),
}));

// Relations for bookingTicketMessages
export const bookingTicketMessagesRelations = relations(bookingTicketMessages, ({ one }) => ({
  ticket: one(bookingRescheduleTickets, {
    fields: [bookingTicketMessages.ticketId],
    references: [bookingRescheduleTickets.id],
  }),
  sender: one(user, {
    fields: [bookingTicketMessages.senderId],
    references: [user.id],
  }),
}));

// Relations for academicSchedules
export const academicSchedulesRelations = relations(academicSchedules, ({ one }) => ({
  course: one(courses, {
    fields: [academicSchedules.courseId],
    references: [courses.id],
  }),
  creator: one(user, {
    fields: [academicSchedules.createdById],
    references: [user.id],
  }),
}));
