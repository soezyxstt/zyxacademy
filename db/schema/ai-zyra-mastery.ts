import { relations, sql } from "drizzle-orm";
import { pgTable, text, bigint, boolean, timestamp, jsonb, doublePrecision, check, index, unique, uniqueIndex, primaryKey } from "drizzle-orm/pg-core";
import { pengguna, session, user } from "./core-auth";
import { courses } from "./courses-schedules";
import { aiQuestionBank, chapters, concepts, ide, knowledgeObjects, quizTemplates, studentQuizAttempts } from "./academic-content";

export const aiUsageEvents = pgTable(
 "ai_usage_events",
 {
 id: text("id").primaryKey(),
 userId: text("user_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 feature: text("feature").notNull(), // 'tutor' | 'flashcards' | 'quiz' | 'diktat'
 model: text("model").notNull(), // e.g. 'gemini-3.1-flash-lite' | 'gemma-4-26b'
 tokens: bigint("tokens", { mode: "number" }).default(0).notNull(),
 inputTokens: bigint("input_tokens", { mode: "number" }).default(0).notNull(),
 outputTokens: bigint("output_tokens", { mode: "number" }).default(0).notNull(),
 requestType: text("request_type").notNull(), // 'explain_concept' | 'analyze_mistake'
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("idx_usage_user_created").on(table.userId, table.createdAt),
 ]
);

export const aiGenerationTraces = pgTable(
  "ai_generation_traces",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => user.id, { onDelete: "cascade" }),
    useCase: text("use_case"),
    stageId: text("stage_id").notNull(),
    promptVersion: text("prompt_version").notNull(),
    policyVersion: text("policy_version").notNull(),
    inputSchemaVersion: text("input_schema_version").notNull(),
    outputSchemaVersion: text("output_schema_version").notNull(),
    validatorVersion: text("validator_version").notNull(),
    sanitizedInputHash: text("sanitized_input_hash").notNull(),
    evidenceHash: text("evidence_hash"),
    model: text("model").notNull(),
    route: text("route"),
    inputTokens: bigint("input_tokens", { mode: "number" }).default(0).notNull(),
    outputTokens: bigint("output_tokens", { mode: "number" }).default(0).notNull(),
    retryCount: bigint("retry_count", { mode: "number" }).default(0).notNull(),
    terminalOutcome: text("terminal_outcome").notNull(),
    violationCodes: text("violation_codes"),
    latencyMs: bigint("latency_ms", { mode: "number" }).default(0).notNull(),
    cacheResult: text("cache_result").default("none").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_traces_user_created").on(table.userId, table.createdAt),
    index("idx_traces_stage_prompt").on(table.stageId, table.promptVersion),
  ]
);

/**
 * Zyra application allowance leases. This is additive and authoritative only
 * while FEATURE_ZYRA_ALLOWANCE_V2 is enabled. Legacy AI usage remains intact.
 */
export const aiAllowanceLeases = pgTable(
  "ai_allowance_leases",
  {
    id: text("id").primaryKey(),
    idempotencyKey: text("idempotency_key").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    peran: text("peran").$type<"admin" | "tutor" | "murid">().notNull(),
    accessTier: text("access_tier").$type<"standard" | "free">().default("standard").notNull(),
    feature: text("feature").notNull(),
    appDay: text("app_day").notNull(),
    units: bigint("units", { mode: "number" }).default(1).notNull(),
    interactionUnits: bigint("interaction_units", { mode: "number" }).default(1).notNull(),
    premium: boolean("premium").default(false).notNull(),
    status: text("status")
      .$type<"reserved" | "dispatched" | "committed" | "refunded">()
      .notNull(),
    controlPlaneLeaseId: text("control_plane_lease_id"),
    model: text("model"),
    requestType: text("request_type").notNull(),
    inputTokens: bigint("input_tokens", { mode: "number" }).default(0).notNull(),
    outputTokens: bigint("output_tokens", { mode: "number" }).default(0).notNull(),
    runId: text("run_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("ai_allowance_leases_idempotency_idx").on(table.idempotencyKey),
    index("ai_allowance_leases_user_day_idx").on(table.userId, table.appDay),
    index("ai_allowance_leases_user_tier_feature_day_idx").on(
      table.userId,
      table.accessTier,
      table.feature,
      table.appDay,
    ),
    index("ai_allowance_leases_user_status_idx").on(table.userId, table.status),
    index("ai_allowance_leases_control_plane_idx").on(table.controlPlaneLeaseId),
    index("ai_allowance_leases_run_idx").on(table.runId),
    check("ai_allowance_leases_units_check", sql`${table.units} >= 0`),
    check("ai_allowance_leases_interaction_units_check", sql`${table.interactionUnits} > 0`),
    check("ai_allowance_leases_access_tier_check", sql`${table.accessTier} IN ('standard', 'free')`),
    check("ai_allowance_leases_status_check", sql`${table.status} IN ('reserved', 'dispatched', 'committed', 'refunded')`),
  ]
);

// ─────────────────────────────────────────────────────────────────────────────
// PUSH NOTIFICATIONS DOMAIN
// ─────────────────────────────────────────────────────────────────────────────

/**
 * user_push_tokens ; Push notification device registrations per user.
 * One user can have multiple tokens (web, Android FCM, iOS APNs, desktop inbox bridge).
 * The `token` column is unique to prevent duplicates across users.
 */
export const userPushTokens = pgTable(
 "user_push_tokens",
 {
 id: text("id").primaryKey(),
 userId: text("user_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 /** Authenticated session owning this registration. Legacy tokens rebind on registration. */
 sessionId: text("session_id").references(() => session.id, { onDelete: "cascade" }),
 /** Raw push registration token (FCM, APNs hex device token, or desktop client ID). */
 token: text("token").notNull().unique(),
 /** Human-readable device label (e.g. userAgent substring or "capacitor-ios"). */
 device: text("device").notNull().default("unknown"),
 /** Client platform that owns this registration. */
 platform: text("platform")
 .$type<"web" | "android" | "ios" | "desktop">()
 .notNull()
 .default("web"),
 /** Server delivery transport for this token. */
 transport: text("transport")
 .$type<"fcm" | "apns" | "webpush" | "desktop">()
 .notNull()
 .default("fcm"),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 index("idx_push_tokens_user").on(table.userId),
 index("idx_push_tokens_user_id").on(table.userId, table.id),
 index("idx_push_tokens_token").on(table.token),
 index("idx_push_tokens_user_transport").on(table.userId, table.transport),
 index("idx_push_tokens_session").on(table.sessionId),
 ]
);

/**
 * notifications ; In-app notification log.
 * Persists every push sent so users can view a notification history.
 */
export const notifications = pgTable(
 "notifications",
 {
 id: text("id").primaryKey(),
 userId: text("user_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 title: text("title").notNull(),
 body: text("body").notNull(),
 /** Notification category for client-side filtering and routing. */
 type: text("type")
 .$type<
 | "quiz_published"
 | "quiz_graded"
 | "flashcard_reminder"
 | "tutor_reminder"
 | "tutor_booking"
 | "tutor_digest"
 | "payment_success"
 | "weekly_progress"
 | "study_reengagement"
 | "admin_broadcast"
 | "admin_alert"
 | "announcement"
 | "discussion"
 >()
 .notNull(),
  /** Whether the user has read/dismissed this notification. */
  read: boolean("read").default(false).notNull(),
  /** Arbitrary JSON payload (e.g. quizId, courseId, bookingId). */
  metadata: jsonb("metadata").$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull(),
  /** FCM delivery stats for the push attempt to this user's devices. */
  attempted: bigint("attempted", { mode: "number" }).default(0).notNull(),
  succeeded: bigint("succeeded", { mode: "number" }).default(0).notNull(),
  failedCount: bigint("failed_count", { mode: "number" }).default(0).notNull(),
  /** When the push attempt happened; null when the user had no registered device. */
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("idx_notifications_user_read").on(table.userId, table.read),
 index("idx_notifications_user_created").on(table.userId, table.createdAt),
 index("idx_notifications_user_type_read_thread").on(table.userId, table.type, table.read, sql`(${table.metadata}->>'threadId')`)
  .where(sql`${table.metadata}->>'threadId' is not null`),
 index("idx_notifications_discussion_pending_push").on(sql`(${table.metadata}->>'eventId')`, table.userId)
  .where(sql`${table.type} = 'discussion' and ${table.metadata}->>'pushState' = 'pending'`),
 ]
);

/** Durable quiet-hour push queue. Inbox rows remain immediately visible. */
export const deferredNotificationPushes = pgTable("deferred_notification_pushes", {
 notificationId: text("notification_id").primaryKey().references(() => notifications.id, { onDelete: "cascade" }),
 userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
 deliverAfter: timestamp("deliver_after", { withTimezone: true }).notNull(),
 claimId: text("claim_id"),
 leaseUntil: timestamp("lease_until", { withTimezone: true }),
}, table => [
 index("deferred_notification_pushes_due_idx").on(table.deliverAfter, table.userId),
 index("deferred_notification_pushes_user_idx").on(table.userId, table.deliverAfter),
]);


// ─── P1A: Mastery Foundation ──────────────────────────────────────────────────

// learning_events ; append-only event log; recompute worker reads this
export const learningEvents = pgTable(
 "learning_events",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 conceptName: text("concept_name"),
 koId: text("ko_id").references(() => knowledgeObjects.id, { onDelete: "set null" }),
 eventType: text("event_type")
 .$type<"quiz_answer" | "flashcard_review" | "material_completed" | "tutor_question">()
 .notNull(),
 correctness: doublePrecision("correctness"),
 weight: doublePrecision("weight").default(1).notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("idx_le_student_course_created").on(table.studentId, table.courseId, table.createdAt),
 index("idx_le_student_concept").on(table.studentId, table.conceptName),
 ]
);

// Zyra personalization stores only bounded presentation evidence. It never
// replaces mastery, grades, attempts, or assessment policy.
export const zyraLearnerProfiles = pgTable(
 "zyra_learner_profiles",
 {
  id: text("id").primaryKey(),
  studentId: text("student_id")
   .notNull()
   .references(() => user.id, { onDelete: "cascade" }),
  courseId: text("course_id")
   .notNull()
   .references(() => courses.id, { onDelete: "cascade" }),
  profileVersion: text("profile_version").notNull().default("zyra-personalization-v1"),
  inferredPace: text("inferred_pace")
   .$type<"unknown" | "slow" | "standard" | "fast">()
   .notNull()
   .default("unknown"),
  inferredRepresentation: text("inferred_representation")
   .$type<"unknown" | "text" | "visual" | "stepwise" | "example" | "mixed">()
   .notNull()
   .default("unknown"),
  supportIntensity: text("support_intensity")
   .$type<"unknown" | "light" | "standard" | "high">()
   .notNull()
   .default("unknown"),
  explanationLength: text("explanation_length")
   .$type<"unknown" | "concise" | "standard" | "detailed">()
   .notNull()
   .default("unknown"),
  checkpointType: text("checkpoint_type")
   .$type<"unknown" | "free_text" | "teach_back" | "choice">()
   .notNull()
   .default("unknown"),
  confidence: doublePrecision("confidence").notNull().default(0),
  evidenceCount: bigint("evidence_count", { mode: "number" }).notNull().default(0),
  reasonCodes: jsonb("reason_codes")
   .$type<string[]>()
   .$defaultFn(() => [])
   .notNull(),
  lastEvidenceAt: timestamp("last_evidence_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  resetAt: timestamp("reset_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => new Date())
   .notNull(),
 },
 (table) => [
  unique("uq_zyra_profile_student_course").on(table.studentId, table.courseId),
  index("idx_zyra_profile_student_course").on(table.studentId, table.courseId),
  index("idx_zyra_profile_expiry").on(table.expiresAt),
 ],
);

export const zyraLearnerPreferences = pgTable(
 "zyra_learner_preferences",
 {
  id: text("id").primaryKey(),
  studentId: text("student_id")
   .notNull()
   .references(() => user.id, { onDelete: "cascade" }),
  courseId: text("course_id")
   .notNull()
   .references(() => courses.id, { onDelete: "cascade" }),
  pace: text("pace")
   .$type<"slow" | "standard" | "fast">(),
  representation: text("representation")
   .$type<"text" | "visual" | "stepwise" | "example" | "mixed">(),
  explanationLength: text("explanation_length")
   .$type<"concise" | "standard" | "detailed">(),
  checkpointType: text("checkpoint_type")
   .$type<"free_text" | "teach_back" | "choice">(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => new Date())
   .notNull(),
 },
 (table) => [
  unique("uq_zyra_preferences_student_course").on(table.studentId, table.courseId),
  index("idx_zyra_preferences_student_course").on(table.studentId, table.courseId),
 ],
);

export const zyraLearningEvents = pgTable(
 "zyra_learning_events",
 {
  id: text("id").primaryKey(),
  studentId: text("student_id")
   .notNull()
   .references(() => user.id, { onDelete: "cascade" }),
  courseId: text("course_id")
   .notNull()
   .references(() => courses.id, { onDelete: "cascade" }),
  ideaId: text("idea_id").references(() => ide.id, { onDelete: "set null" }),
  eventKind: text("event_kind")
   .$type<
    | "tutor_question"
    | "hint_requested"
    | "checkpoint_answered"
    | "teach_back"
    | "flashcard_review"
    | "quiz_answer"
    | "material_completed"
   >()
   .notNull(),
  sourceType: text("source_type")
   .$type<"tutor" | "flashcard" | "quiz" | "material" | "explicit">()
   .notNull(),
  evidenceRef: text("evidence_ref"),
  outcome: text("outcome").$type<"success" | "failure" | "neutral" | "unknown">(),
  correctness: doublePrecision("correctness"),
  responseLatencyBucket: text("response_latency_bucket")
   .$type<"very_fast" | "fast" | "standard" | "slow" | "unknown">()
   .notNull()
   .default("unknown"),
  hintLevel: text("hint_level")
   .$type<"none" | "hint_1" | "hint_2" | "hint_3" | "hint_4" | "unknown">()
   .notNull()
   .default("unknown"),
  representation: text("representation")
   .$type<"text" | "visual" | "stepwise" | "example" | "mixed" | "unknown">()
   .notNull()
   .default("unknown"),
  weight: doublePrecision("weight").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
 },
 (table) => [
  index("idx_zyra_event_student_course_created").on(table.studentId, table.courseId, table.createdAt),
  index("idx_zyra_event_student_course_kind").on(table.studentId, table.courseId, table.eventKind),
  index("idx_zyra_event_idea").on(table.ideaId),
 ],
);

// student_concept_mastery ; one row per (student, course, concept)
export const studentConceptMastery = pgTable(
 "student_concept_mastery",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 conceptName: text("concept_name").notNull(),
 masteryScore: bigint("mastery_score", { mode: "number" }).notNull(),
 confidence: bigint("confidence", { mode: "number" }).notNull(),
 evidenceCount: bigint("evidence_count", { mode: "number" }).notNull(),
 trend: text("trend").$type<"improving" | "stable" | "declining">(),
 lastEvidenceAt: timestamp("last_evidence_at", { withTimezone: true }).notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 unique("uq_scm_student_course_concept").on(table.studentId, table.courseId, table.conceptName),
 index("idx_scm_student_course_score").on(table.studentId, table.courseId, table.masteryScore),
 ]
);

// student_concept_mastery_history ; daily snapshots for trend computation (P1B)
export const studentConceptMasteryHistory = pgTable(
 "student_concept_mastery_history",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 conceptName: text("concept_name").notNull(),
 masteryScore: bigint("mastery_score", { mode: "number" }).notNull(),
 confidence: bigint("confidence", { mode: "number" }).notNull(),
 snapshotDate: text("snapshot_date").notNull(), // yyyy-mm-dd
 },
 (table) => [
 unique("uq_scmh_student_concept_date").on(table.studentId, table.conceptName, table.snapshotDate),
 index("idx_scmh_student_course").on(table.studentId, table.courseId),
 ]
);

// ─── P2: Streak + Daily Recommendations ──────────────────────────────────────

export const studentStreaks = pgTable("student_streaks", {
 studentId: text("student_id")
 .primaryKey()
 .references(() => user.id, { onDelete: "cascade" }),
 currentStreak: bigint("current_streak", { mode: "number" }).default(0).notNull(),
 longestStreak: bigint("longest_streak", { mode: "number" }).default(0).notNull(),
 lastActiveDate: text("last_active_date").notNull(), // yyyy-mm-dd (UTC)
});

export const dailyRecommendations = pgTable(
 "daily_recommendations",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 date: text("date").notNull(), // yyyy-mm-dd (UTC)
 payload: jsonb("payload").notNull(),
 completedItems: jsonb("completed_items")
 .$defaultFn(() => [])
 .notNull(),
 generatedAt: timestamp("generated_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 unique("uq_daily_rec_student_date").on(table.studentId, table.date),
 index("idx_daily_rec_student").on(table.studentId),
 ]
);

// ─── P3: Tutor session memory ────────────────────────────────────────────────

// tutor_session_summaries ; one row per (student, course), deterministic update after each tutor exchange
export const tutorSessionSummaries = pgTable(
  "tutor_session_summaries",
  {
  id: text("id").primaryKey(),
  studentId: text("student_id")
  .notNull()
  .references(() => user.id, { onDelete: "cascade" }),
  courseId: text("course_id")
  .notNull()
  .references(() => courses.id, { onDelete: "cascade" }),
  askedConcepts: jsonb("asked_concepts")
  .$defaultFn(() => [])
  .notNull(),
  questionCount: bigint("question_count", { mode: "number" }).default(0).notNull(),
  lastSessionAt: timestamp("last_session_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
  unique("uq_tss_student_course").on(table.studentId, table.courseId),
  ]
);

// ─── P3A: Chat Sessions & Sources ────────────────────────────────────────────

// chat_sessions ; groups conversations into named sessions per (student, course)
export const chatSessions = pgTable(
  "chat_sessions",
  {
  id: text("id").primaryKey(),
  studentId: text("student_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  courseId: text("course_id")
    .notNull()
    .references(() => courses.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
  },
  (table) => [
    index("idx_chat_sessions_student_course").on(table.studentId, table.courseId),
    index("idx_chat_sessions_last_message").on(table.lastMessageAt),
  ]
);

// tutor_chat_messages ; per-message history, linked to a session
export const tutorChatMessages = pgTable(
  "tutor_chat_messages",
  {
  id: text("id").primaryKey(),
  studentId: text("student_id")
  .notNull()
  .references(() => user.id, { onDelete: "cascade" }),
  courseId: text("course_id")
  .notNull()
  .references(() => courses.id, { onDelete: "cascade" }),
  sessionId: text("session_id")
    .notNull()
    .references(() => chatSessions.id, { onDelete: "cascade" }),
  role: text("role", { enum: ["student", "ai"] }).notNull(),
  content: text("content").notNull(),
  sources: jsonb("sources"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
  index("idx_tcm_student_course").on(table.studentId, table.courseId),
  index("idx_tcm_session").on(table.sessionId),
  index("idx_tcm_created_at").on(table.createdAt),
  ]
);

// chat_message_sources ; tracks which sources were used to generate an AI answer
export const chatMessageSources = pgTable(
  "chat_message_sources",
  {
  id: text("id").primaryKey(),
  messageId: text("message_id")
    .notNull()
    .references(() => tutorChatMessages.id, { onDelete: "cascade" }),
  sourceType: text("source_type").$type<
    "knowledge_object" | "website_material" | "flashcard" | "concept" | "assessment_question"
  >().notNull(),
  sourceId: text("source_id").notNull(),
  relevanceScore: doublePrecision("relevance_score").default(1.0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_cms_message").on(table.messageId),
    index("idx_cms_source").on(table.sourceType, table.sourceId),
  ]
);

// Zyra Plan 010 ; sanitized private learner image attachments. Source bytes are never stored.
export const zyraMessageAttachments = pgTable(
  "zyra_message_attachments",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    messageId: text("message_id")
      .references(() => tutorChatMessages.id, { onDelete: "set null" }),
    objectKey: text("object_key").notNull().unique(),
    mimeType: text("mime_type").notNull(),
    byteSize: bigint("byte_size", { mode: "number" }).notNull(),
    width: bigint("width", { mode: "number" }).notNull(),
    height: bigint("height", { mode: "number" }).notNull(),
    sanitizedSha256: text("sanitized_sha256").notNull(),
    sanitizerVersion: text("sanitizer_version").notNull(),
    status: text("status", {
      enum: ["uploaded", "attached", "dispatched", "deleted", "expired", "failed"],
    }).notNull().default("uploaded"),
    failureCode: text("failure_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    providerDispatchedAt: timestamp("provider_dispatched_at", { withTimezone: true }),
  },
  (table) => [
    index("idx_zyra_attachment_owner_scope").on(table.studentId, table.courseId, table.sessionId),
    index("idx_zyra_attachment_expiry").on(table.expiresAt, table.status),
    index("idx_zyra_attachment_message").on(table.messageId),
  ],
);

// Zyra Plan 012 ; proposal-only copilot records. Operations remain typed data,
// never executable model text. Applying them requires a separate mutation boundary.
export const zyraProposals = pgTable(
  "zyra_proposals",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    role: text("role").$type<"tutor" | "admin">().notNull(),
    proposalType: text("proposal_type").notNull(),
    courseId: text("course_id").references(() => courses.id, { onDelete: "set null" }),
    scope: jsonb("scope").$type<Record<string, unknown>>().notNull(),
    evidenceRefs: jsonb("evidence_refs").$type<string[]>().notNull(),
    preconditionSnapshot: jsonb("precondition_snapshot").$type<Record<string, unknown>>().notNull(),
    operations: jsonb("operations").$type<unknown[]>().notNull(),
    learnerImpact: jsonb("learner_impact").$type<Record<string, unknown>>().notNull(),
    reversibility: jsonb("reversibility").$type<Record<string, unknown>>().notNull(),
    warnings: jsonb("warnings").$type<string[]>().notNull(),
    proposerTrace: jsonb("proposer_trace").$type<Record<string, unknown>>().notNull(),
    validatorResult: jsonb("validator_result").$type<Record<string, unknown>>().notNull(),
    status: text("status").$type<"draft" | "validated" | "reviewed" | "confirmed" | "applied" | "rejected" | "expired" | "failed">().notNull().default("draft"),
    preconditionVersion: bigint("precondition_version", { mode: "number" }).notNull(),
    diffHash: text("diff_hash").notNull(),
    auditId: text("audit_id"),
    failureCode: text("failure_code"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
  },
  (table) => [
    index("idx_zyra_proposal_actor_status").on(table.actorId, table.status, table.createdAt),
    index("idx_zyra_proposal_course_status").on(table.courseId, table.status),
    index("idx_zyra_proposal_expiry").on(table.expiresAt, table.status),
  ],
);

export const zyraProposalEvents = pgTable(
  "zyra_proposal_events",
  {
    id: text("id").primaryKey(),
    proposalId: text("proposal_id").notNull().references(() => zyraProposals.id, { onDelete: "cascade" }),
    actorId: text("actor_id").notNull().references(() => user.id, { onDelete: "cascade" }),
    fromStatus: text("from_status"),
    toStatus: text("to_status").notNull(),
    reasonCode: text("reason_code").notNull(),
    diffHash: text("diff_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_zyra_proposal_event_proposal").on(table.proposalId, table.createdAt),
    index("idx_zyra_proposal_event_actor").on(table.actorId, table.createdAt),
  ],
);

// Zyra Plan 013 ; fixed-column operational telemetry only. No prompts,
// responses, object keys, full hashes, or identity-bearing metadata are stored.
export const zyraOperationalEvents = pgTable(
  "zyra_operational_events",
  {
    id: text("id").primaryKey(),
    eventVersion: text("event_version").notNull(),
    eventType: text("event_type").notNull(),
    actorRole: text("actor_role").$type<"admin" | "tutor" | "murid" | "system" | "unknown">().notNull(),
    routeClass: text("route_class").notNull(),
    modelClass: text("model_class").notNull(),
    projectFingerprint: text("project_fingerprint"),
    courseFingerprint: text("course_fingerprint"),
    resultCode: text("result_code").notNull(),
    latencyBucket: text("latency_bucket").notNull(),
    sizeBucket: text("size_bucket").notNull(),
    cacheResult: text("cache_result").notNull(),
    attachmentCount: bigint("attachment_count", { mode: "number" }).notNull().default(0),
    sanitizerVersion: text("sanitizer_version"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_zyra_ops_event_type_created").on(table.eventType, table.createdAt),
    index("idx_zyra_ops_route_created").on(table.routeClass, table.createdAt),
  ],
);

// ─── P3A: Chat Sessions & Sources Relations ────────────────────────────────────

export const chatSessionsRelations = relations(chatSessions, ({ one, many }) => ({
  student: one(user, {
    fields: [chatSessions.studentId],
    references: [user.id],
  }),
  course: one(courses, {
    fields: [chatSessions.courseId],
    references: [courses.id],
  }),
  messages: many(tutorChatMessages),
}));

export const tutorChatMessagesRelations = relations(tutorChatMessages, ({ one, many }) => ({
  student: one(user, {
    fields: [tutorChatMessages.studentId],
    references: [user.id],
  }),
  course: one(courses, {
    fields: [tutorChatMessages.courseId],
    references: [courses.id],
  }),
  session: one(chatSessions, {
    fields: [tutorChatMessages.sessionId],
    references: [chatSessions.id],
  }),
  sources: many(chatMessageSources),
}));

export const chatMessageSourcesRelations = relations(chatMessageSources, ({ one }) => ({
  message: one(tutorChatMessages, {
    fields: [chatMessageSources.messageId],
    references: [tutorChatMessages.id],
  }),
}));

// ─── Push Notifications Relations ─────────────────────────────────────────────

export const studentStreaksRelations = relations(studentStreaks, ({ one }) => ({
 student: one(user, {
 fields: [studentStreaks.studentId],
 references: [user.id],
 }),
}));

export const dailyRecommendationsRelations = relations(dailyRecommendations, ({ one }) => ({
 student: one(user, {
 fields: [dailyRecommendations.studentId],
 references: [user.id],
 }),
}));

export const userPushTokensRelations = relations(userPushTokens, ({ one }) => ({
 user: one(user, {
 fields: [userPushTokens.userId],
 references: [user.id],
 }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
 user: one(user, {
 fields: [notifications.userId],
 references: [user.id],
 }),
}));

// P4: Quiz Feedback + Adaptive Companion Tables
export const attemptFeedback = pgTable(
 "attempt_feedback",
 {
 id: text("id").primaryKey(),
 attemptId: text("attempt_id")
 .notNull()
 .references(() => studentQuizAttempts.id, { onDelete: "cascade" }),
 questionIndex: bigint("question_index", { mode: "number" }).notNull(),
 payload: jsonb("payload").notNull(),
 },
 (table) => [
 unique("uq_attempt_feedback_question").on(table.attemptId, table.questionIndex),
 ]
);

export const interventions = pgTable(
 "interventions",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 conceptName: text("concept_name").notNull(),
 reason: text("reason").notNull(),
 status: text("status")
 .$type<"active" | "dismissed" | "resolved">()
 .default("active")
 .notNull(),
 payload: jsonb("payload").notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 resolvedAt: timestamp("resolved_at", { withTimezone: true }),
 },
 (table) => [
 uniqueIndex("uq_active_intervention")
 .on(table.studentId, table.conceptName)
 .where(sql`"status" = 'active'`),
 ]
);

export const attemptFeedbackRelations = relations(attemptFeedback, ({ one }) => ({
 attempt: one(studentQuizAttempts, {
 fields: [attemptFeedback.attemptId],
 references: [studentQuizAttempts.id],
 }),
}));

export const interventionsRelations = relations(interventions, ({ one }) => ({
 student: one(user, {
 fields: [interventions.studentId],
 references: [user.id],
 }),
 course: one(courses, {
 fields: [interventions.courseId],
 references: [courses.id],
 }),
}));

// P5: Personalized Study Paths
export const studyPaths = pgTable(
 "study_paths",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 pathJson: jsonb("path_json").notNull(),
 computedAt: timestamp("computed_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 unique("uq_study_paths_student_course").on(table.studentId, table.courseId),
 index("idx_study_paths_student").on(table.studentId),
 ]
);

export const studyPathsRelations = relations(studyPaths, ({ one }) => ({
 student: one(user, {
 fields: [studyPaths.studentId],
 references: [user.id],
 }),
 course: one(courses, {
 fields: [studyPaths.courseId],
 references: [courses.id],
 }),
}));

// P6B: Course analytics snapshots ; daily pre-computed payloads for fast tutor page loads
export const courseAnalyticsSnapshots = pgTable(
 "course_analytics_snapshots",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 date: text("date").notNull(), // yyyy-mm-dd
 payload: jsonb("payload").notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 unique("uq_course_snapshot_date").on(table.courseId, table.date),
 index("idx_course_snapshot_lookup").on(table.courseId, table.date),
 ]
);

export const courseAnalyticsSnapshotsRelations = relations(courseAnalyticsSnapshots, ({ one }) => ({
 course: one(courses, {
 fields: [courseAnalyticsSnapshots.courseId],
 references: [courses.id],
 }),
}));

// ─── P9: Live Quiz ────────────────────────────────────────────────────────────

export const liveQuizSessions = pgTable(
 "live_quiz_sessions",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 tutorId: text("tutor_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 templateId: text("template_id")
 .references(() => quizTemplates.id, { onDelete: "set null" }),
 code: text("code").notNull().unique(),
 state: text("state")
 .$type<"lobby" | "question" | "reveal" | "ended">()
 .default("lobby")
 .notNull(),
 questionsSnapshot: jsonb("questions_snapshot").notNull(),
 participantCount: bigint("participant_count", { mode: "number" }).default(0).notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 endedAt: timestamp("ended_at", { withTimezone: true }),
 deliveryStatus: text("delivery_status")
   .$type<"pending" | "processing" | "delivered" | "failed">()
   .default("pending")
   .notNull(),
 deliveryClaimedAt: timestamp("delivery_claimed_at", { withTimezone: true }),
 deliveryClaimToken: text("delivery_claim_token"),
 deliveredAt: timestamp("delivered_at", { withTimezone: true }),
 },
 (table) => [
 index("idx_live_sessions_code").on(table.code),
 index("idx_live_sessions_course").on(table.courseId),
 ]
);

export const liveQuizResults = pgTable(
 "live_quiz_results",
 {
 id: text("id").primaryKey(),
 sessionId: text("session_id")
 .notNull()
 .references(() => liveQuizSessions.id, { onDelete: "cascade" }),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 score: bigint("score", { mode: "number" }).default(0).notNull(),
 rank: bigint("rank", { mode: "number" }),
 answersSnapshot: jsonb("answers_snapshot").notNull(),
 completedAt: timestamp("completed_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("idx_live_results_session").on(table.sessionId),
 index("idx_live_results_student").on(table.studentId),
 unique("uq_live_result_session_student").on(table.sessionId, table.studentId),
 ]
);

export const liveQuizSessionsRelations = relations(liveQuizSessions, ({ one, many }) => ({
 course: one(courses, {
 fields: [liveQuizSessions.courseId],
 references: [courses.id],
 }),
 tutor: one(user, {
 fields: [liveQuizSessions.tutorId],
 references: [user.id],
 }),
 template: one(quizTemplates, {
 fields: [liveQuizSessions.templateId],
 references: [quizTemplates.id],
 }),
 results: many(liveQuizResults),
}));

export const liveQuizResultsRelations = relations(liveQuizResults, ({ one }) => ({
 session: one(liveQuizSessions, {
 fields: [liveQuizResults.sessionId],
 references: [liveQuizSessions.id],
 }),
 student: one(user, {
 fields: [liveQuizResults.studentId],
 references: [user.id],
 }),
 course: one(courses, {
 fields: [liveQuizResults.courseId],
 references: [courses.id],
 }),
}));

// ─── PWR: Weekly Learning Reflection ──────────────────────────────────────────

export const weeklyReflections = pgTable(
 "weekly_reflections",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 weekStart: text("week_start").notNull(), // yyyy-mm-dd (Monday)
 payload: jsonb("payload").$type<{
 completed: {
 quizzes: number;
 flashcards: number;
 modules: number;
 };
 masteryGrowth: number;
 mostImproved: string | null;
 streak: {
 currentStreak: number;
 longestStreak: number;
 };
 }>().notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 unique("uq_weekly_ref_student_week").on(table.studentId, table.weekStart),
 index("idx_weekly_ref_student").on(table.studentId),
 ]
);

export const weeklyReflectionsRelations = relations(weeklyReflections, ({ one }) => ({
 student: one(user, {
 fields: [weeklyReflections.studentId],
 references: [user.id],
 }),
}));

export const aiExtractionFailures = pgTable(
 "ai_extraction_failures",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .references(() => courses.id, { onDelete: "cascade" }),
 chapterId: text("chapter_id")
 .references(() => chapters.id, { onDelete: "cascade" }),
 step: text("step").$type<"extraction" | "canonicalization" | "validation">().notNull(),
 rawOutput: text("raw_output").notNull(),
 errorMessage: text("error_message").notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("idx_ai_fail_course").on(table.courseId),
 index("idx_ai_fail_chapter").on(table.chapterId),
 ]
);

export const aiExtractionFailuresRelations = relations(aiExtractionFailures, ({ one }) => ({
 course: one(courses, {
 fields: [aiExtractionFailures.courseId],
 references: [courses.id],
 }),
 chapter: one(chapters, {
 fields: [aiExtractionFailures.chapterId],
 references: [chapters.id],
 }),
}));

// ─── EIF E5: concept-level graph rollup (rebuilt on KO publish) ────────────────
export const conceptGraphEdges = pgTable(
 "concept_graph_edges",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 sourceConcept: text("source_concept").notNull(),
 targetConcept: text("target_concept").notNull(),
 type: text("type").$type<"prerequisite" | "related">().notNull(),
 },
 (table) => [
 index("idx_cge_course").on(table.courseId),
 unique("uq_cge_edge").on(table.courseId, table.sourceConcept, table.targetConcept, table.type),
 ]
);

export const conceptGraphEdgesRelations = relations(conceptGraphEdges, ({ one }) => ({
 course: one(courses, {
 fields: [conceptGraphEdges.courseId],
 references: [courses.id],
 }),
}));

// student_chapter_mastery ; storing aggregated chapter-level mastery scores and trends
export const studentChapterMastery = pgTable(
  "student_chapter_mastery",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    chapterId: text("chapter_id")
      .notNull()
      .references(() => chapters.id, { onDelete: "cascade" }),
    masteryScore: bigint("mastery_score", { mode: "number" }).notNull(),
    confidence: doublePrecision("confidence").notNull(),
    evidenceCount: bigint("evidence_count", { mode: "number" }).notNull(),
    trend: text("trend").$type<"improving" | "stable" | "declining">(),
    lastEvidenceAt: timestamp("last_evidence_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    unique("uq_scm_student_chapter").on(table.studentId, table.chapterId),
    index("idx_scm_student_chapter_course").on(table.studentId, table.courseId),
  ]
);

export const studentChapterMasteryRelations = relations(studentChapterMastery, ({ one }) => ({
  student: one(user, {
    fields: [studentChapterMastery.studentId],
    references: [user.id],
  }),
  course: one(courses, {
    fields: [studentChapterMastery.courseId],
    references: [courses.id],
  }),
  chapter: one(chapters, {
    fields: [studentChapterMastery.chapterId],
    references: [chapters.id],
  }),
}));

// mastery_recompute_queue ; tracking pending recomputations to execute asynchronously
export const masteryRecomputeQueue = pgTable(
  "mastery_recompute_queue",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    status: text("status")
      .$type<"pending" | "processing" | "completed" | "failed">()
      .default("pending")
      .notNull(),
    reason: text("reason").notNull(),
    retries: bigint("retries", { mode: "number" }).default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_mrq_status").on(table.status),
    index("idx_mrq_student_course").on(table.studentId, table.courseId),
  ]
);

export const masteryRecomputeQueueRelations = relations(masteryRecomputeQueue, ({ one }) => ({
  student: one(user, {
    fields: [masteryRecomputeQueue.studentId],
    references: [user.id],
  }),
  course: one(courses, {
    fields: [masteryRecomputeQueue.courseId],
    references: [courses.id],
  }),
}));

// ─── Learning Outcomes: CPL -> CPMK -> Sub-CPMK hierarchy ──────────────────
// Closes the audit's deepest structural gap (docs/audit/00-master-summary.md):
// without this, "curriculum coverage" can only ever mean material-to-KO
// coverage, never accreditation-style outcome coverage.
export const learningOutcomes = pgTable(
  "learning_outcomes",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    level: text("level").$type<"cpl" | "cpmk" | "sub_cpmk">().notNull(),
    parentId: text("parent_id").references((): any => learningOutcomes.id, { onDelete: "cascade" }),
    code: text("code").notNull(), // e.g. "CPL-1", "CPMK-1.2", "Sub-CPMK-1.2.1"
    description: text("description").notNull(),
    bloomTarget: text("bloom_target").$type<"remember" | "understand" | "apply" | "analyze" | "evaluate" | "create">(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_learning_outcomes_course").on(table.courseId),
    index("idx_learning_outcomes_parent").on(table.parentId),
    unique("uq_learning_outcomes_course_code").on(table.courseId, table.code),
  ]
);

// Join table: which concepts each outcome (typically a CPMK / Sub-CPMK) is realized by.
// Mirrors the assessmentObjectConcepts pattern so coverage queries can join
// learningOutcomes -> learningOutcomeConcepts -> concepts -> knowledgeObjects/assessmentObjectConcepts
// the same way assessment coverage already works.
export const learningOutcomeConcepts = pgTable(
  "learning_outcome_concepts",
  {
    id: text("id").primaryKey(),
    learningOutcomeId: text("learning_outcome_id")
      .notNull()
      .references(() => learningOutcomes.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("idx_lo_concepts_lo").on(table.learningOutcomeId),
    index("idx_lo_concepts_concept").on(table.conceptId),
    unique("uq_lo_concepts").on(table.learningOutcomeId, table.conceptId),
  ]
);

export const learningOutcomesRelations = relations(learningOutcomes, ({ one, many }) => ({
  course: one(courses, {
    fields: [learningOutcomes.courseId],
    references: [courses.id],
  }),
  parent: one(learningOutcomes, {
    fields: [learningOutcomes.parentId],
    references: [learningOutcomes.id],
    relationName: "learningOutcomeParent",
  }),
  children: many(learningOutcomes, { relationName: "learningOutcomeParent" }),
  concepts: many(learningOutcomeConcepts),
}));

export const learningOutcomeConceptsRelations = relations(learningOutcomeConcepts, ({ one }) => ({
  learningOutcome: one(learningOutcomes, {
    fields: [learningOutcomeConcepts.learningOutcomeId],
    references: [learningOutcomes.id],
  }),
  concept: one(concepts, {
    fields: [learningOutcomeConcepts.conceptId],
    references: [concepts.id],
  }),
}));

// ─── Continuous Improvement: deterministic content-quality flags ──────────
// Closes docs/audit/admin-knowledge-infrastructure-audit.md item 7: the data
// needed already existed (questionOptionStats, aiQuestionBank.qualityScore),
// nothing computed into it. Pure SQL aggregation, no AI (AGENT_CONTEXT.md
// zero-AI-for-analytics rule) ; mirrors the aiExtractionFailures observability
// table pattern.
export const contentQualityFlags = pgTable(
  "content_quality_flags",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    questionId: text("question_id")
      .notNull()
      .references(() => aiQuestionBank.id, { onDelete: "cascade" }),
    flagType: text("flag_type")
      .$type<"too_easy" | "too_hard" | "dead_distractor">()
      .notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull(),
    sampleSize: bigint("sample_size", { mode: "number" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_cqf_course").on(table.courseId),
    index("idx_cqf_question").on(table.questionId),
    unique("uq_cqf_question_type").on(table.questionId, table.flagType),
  ]
);

export const contentQualityFlagsRelations = relations(contentQualityFlags, ({ one }) => ({
  course: one(courses, {
    fields: [contentQualityFlags.courseId],
    references: [courses.id],
  }),
  question: one(aiQuestionBank, {
    fields: [contentQualityFlags.questionId],
    references: [aiQuestionBank.id],
  }),
}));

// ─── Career-Oriented Learning ───────────────────────────────────────────────
// Closes docs/audit/active-recall-and-exploration-audit.md item 4: net-new
// feature, no existing foundation beyond the prerequisite graph itself.
// Career -> target concept set is admin-curated (not AI-inferred), consistent
// with AGENT_CONTEXT.md's AI-quota philosophy. Ordering reuses the
// prerequisite-graph + topological-sort approach already proven in
// lib/study-path-service.ts, scoped to this target set instead of one course.
export const careerPathTemplates = pgTable(
  "career_path_templates",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [unique("uq_career_path_templates_title").on(table.title)]
);

export const careerPathConcepts = pgTable(
  "career_path_concepts",
  {
    id: text("id").primaryKey(),
    careerPathTemplateId: text("career_path_template_id")
      .notNull()
      .references(() => careerPathTemplates.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("idx_career_path_concepts_template").on(table.careerPathTemplateId),
    index("idx_career_path_concepts_concept").on(table.conceptId),
    unique("uq_career_path_concepts").on(table.careerPathTemplateId, table.conceptId),
  ]
);

export const careerPathTemplatesRelations = relations(careerPathTemplates, ({ many }) => ({
  concepts: many(careerPathConcepts),
}));

export const careerPathConceptsRelations = relations(careerPathConcepts, ({ one }) => ({
  template: one(careerPathTemplates, {
    fields: [careerPathConcepts.careerPathTemplateId],
    references: [careerPathTemplates.id],
  }),
  concept: one(concepts, {
    fields: [careerPathConcepts.conceptId],
    references: [concepts.id],
  }),
}));

// ─── Tutorial PKA Campaign ──────────────────────────────────────────────────
// Free promotional "Tutorial PKA" course for incoming ITB freshmen, simulating
// the multi-stage Pemetaan Kesiapan Akademik test (Stage 1 -> 2 -> 3 per
// subject; passing an earlier stage skips the rest). Routed off a hardcoded
// course id (see lib/pka-config.ts), not a courses.type discriminator, since
// this is a single seasonal campaign, not a general course category.

// Static subject/stage -> quiz template mapping, admin/seed-authored.
export const pkaSimulationStages = pgTable(
  "pka_simulation_stages",
  {
    id: text("id").primaryKey(),
    subject: text("subject").$type<"matematika" | "fisika" | "kimia">().notNull(),
    stage: bigint("stage", { mode: "number" }).notNull(), // 1, 2, or 3
    quizTemplateId: text("quiz_template_id")
      .notNull()
      .references(() => quizTemplates.id, { onDelete: "cascade" }),
    passScoreThreshold: bigint("pass_score_threshold", { mode: "number" }).notNull(), // 0-100
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("uq_pka_stages_subject_stage").on(table.subject, table.stage),
  ]
);

// Per-student gating state machine for the simulation.
export const pkaStageProgress = pgTable(
  "pka_stage_progress",
  {
    id: text("id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    subject: text("subject").$type<"matematika" | "fisika" | "kimia">().notNull(),
    stage: bigint("stage", { mode: "number" }).notNull(),
    status: text("status").$type<"locked" | "unlocked" | "completed" | "skipped">().default("locked").notNull(),
    bestScore: bigint("best_score", { mode: "number" }),
    passed: boolean("passed"),
    attemptId: text("attempt_id").references(() => studentQuizAttempts.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("uq_pka_progress_student_subject_stage").on(table.studentId, table.subject, table.stage),
  ]
);

// Admin-authored Google Meet review session broadcasts.
export const pkaAnnouncements = pgTable("pka_announcements", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  translations: jsonb("translations").$type<import("@/packages/academic/pka-announcement-edit").PkaAnnouncementTranslations>(),
  createdBy: text("created_by")
    .notNull()
    .references(() => user.id),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  recipientCount: bigint("recipient_count", { mode: "number" }),
  isArchived: boolean("is_archived").default(false).notNull(),
  isPinned: boolean("is_pinned").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const pkaAnnouncementReads = pgTable(
  "pka_announcement_reads",
  {
    announcementId: text("announcement_id")
      .notNull()
      .references(() => pkaAnnouncements.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.announcementId, table.userId] }),
  ]
);

export const pkaSchedules = pgTable("pka_schedules", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  sessionAt: timestamp("session_at", { withTimezone: true }).notNull(),
  meetLink: text("meet_link"), // Optional link
  createdBy: text("created_by")
    .notNull()
    .references(() => user.id),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  recipientCount: bigint("recipient_count", { mode: "number" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// Gated enrollment intake: incoming students fill this form (name, faculty,
// account email, Instagram follow proof) before an enrollment row is created.
// receiveAnnouncements remains a legacy fallback for existing rows and still
// controls push delivery. Central preferences govern optional email delivery.
// One row per user (uniqueIndex on user_id).
export const pkaRegistrations = pgTable(
  "pka_registrations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    fullName: text("full_name").notNull(),
    faculty: text("faculty").notNull(),
    email: text("email").notNull(),
    instagramUsername: text("instagram_username").notNull(),
    proofKey: text("proof_key").notNull(), // R2 storage key for the follow screenshot
    receiveAnnouncements: boolean("receive_announcements")
      .default(true)
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("uq_pka_registrations_user").on(table.userId)]
);

export const pkaSimulationStagesRelations = relations(pkaSimulationStages, ({ one }) => ({
  quizTemplate: one(quizTemplates, {
    fields: [pkaSimulationStages.quizTemplateId],
    references: [quizTemplates.id],
  }),
}));

export const pkaStageProgressRelations = relations(pkaStageProgress, ({ one }) => ({
  student: one(user, {
    fields: [pkaStageProgress.studentId],
    references: [user.id],
  }),
  attempt: one(studentQuizAttempts, {
    fields: [pkaStageProgress.attemptId],
    references: [studentQuizAttempts.id],
  }),
}));

export const pkaAnnouncementsRelations = relations(pkaAnnouncements, ({ one, many }) => ({
  createdByUser: one(user, {
    fields: [pkaAnnouncements.createdBy],
    references: [user.id],
  }),
  reads: many(pkaAnnouncementReads),
}));

export const pkaAnnouncementReadsRelations = relations(pkaAnnouncementReads, ({ one }) => ({
  announcement: one(pkaAnnouncements, {
    fields: [pkaAnnouncementReads.announcementId],
    references: [pkaAnnouncements.id],
  }),
  user: one(user, {
    fields: [pkaAnnouncementReads.userId],
    references: [user.id],
  }),
}));

export const pkaSchedulesRelations = relations(pkaSchedules, ({ one }) => ({
  createdByUser: one(user, {
    fields: [pkaSchedules.createdBy],
    references: [user.id],
  }),
}));

export const pkaRegistrationsRelations = relations(pkaRegistrations, ({ one }) => ({
  student: one(user, {
    fields: [pkaRegistrations.userId],
    references: [user.id],
  }),
}));
