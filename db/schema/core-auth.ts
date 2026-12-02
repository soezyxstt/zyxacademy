import { relations, sql } from "drizzle-orm";
import { pgTable, text, bigint, integer, boolean, timestamp, jsonb, check, index, uniqueIndex, primaryKey } from "drizzle-orm/pg-core";
import { nameSearchBigrams } from "../search-expressions";
import type { PricingDiscounts } from "@/lib/pricing-discounts";
import type { OfflinePolicySettings } from "@/lib/offline/policy-types";

/** Row-locked counter: event order follows transaction commit order, not sequence allocation. */
export const offlineSyncState = pgTable("offline_sync_state", {
 id: text("id").primaryKey(),
 cursor: bigint("cursor", { mode: "bigint" }).notNull().default(sql`0`),
 updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [check("offline_sync_state_singleton", sql`${table.id} = 'default'`)]);

/** Durable client invalidations. Kept independently of best-effort live delivery. */
export const offlineContentChanges = pgTable("offline_content_changes", {
 cursor: bigint("cursor", { mode: "bigint" }).primaryKey(),
 courseId: text("course_id"),
 userId: text("user_id"),
 kind: text("kind").$type<"article" | "diktat" | "course_outline" | "video_catalog" | "achievement_catalog" | "enrollments" | "course" | "policy" | "access">().notNull(),
 resourceId: text("resource_id"),
 action: text("action").$type<"upsert" | "delete" | "invalidate">().notNull(),
 revision: text("revision"),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
 index("offline_content_changes_course_cursor_idx").on(table.courseId, table.cursor),
 index("offline_content_changes_user_cursor_idx").on(table.userId, table.cursor),
 index("offline_content_changes_created_idx").on(table.createdAt),
 check("offline_content_changes_action_check", sql`${table.action} in ('upsert', 'delete', 'invalidate')`),
]);

export const offlineCachePolicy = pgTable("offline_cache_policy", {
 id: text("id").primaryKey(),
 revision: integer("revision").notNull().default(1),
 settings: jsonb("settings").$type<OfflinePolicySettings>().notNull(),
 updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
 updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [check("offline_cache_policy_singleton", sql`${table.id} = 'default'`)]);

export const pricingSettings = pgTable("pricing_settings", {
 id: text("id").primaryKey(),
 discounts: jsonb("discounts").$type<PricingDiscounts>().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [check("pricing_settings_singleton", sql`${table.id} = 'default'`)]);

// Enums
/** Admin drive ; folder tree + file pointers to UploadThing. */

/** Better Auth core model ; export name must be `user` for the Drizzle adapter. */
export const user = pgTable("user", {
 id: text("id").primaryKey(),
 name: text("name").notNull(),
 email: text("email").notNull().unique(),
 username: text("username").unique(),
 displayUsername: text("display_username"),
 emailVerified: boolean("email_verified").default(false).notNull(),
 image: text("image"),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => /* @__PURE__ */ new Date())
 .notNull(),
 role: text("role").$type<"admin" | "teacher" | "student">().default("student"),
 lastActivityAt: timestamp("last_activity_at", { withTimezone: true }),
 faculty: text("faculty"),
 major: text("major"),
 entryYear: bigint("entry_year", { mode: "number" }),
}, table => [index("user_name_bigrams_idx").using("gin", nameSearchBigrams(table.name))]);

/** User-controlled optional email categories. Essential transactional email bypasses this table. */
export const emailNotificationPreferences = pgTable("email_notification_preferences", {
 userId: text("user_id")
  .primaryKey()
  .references(() => user.id, { onDelete: "cascade" }),
 emailEnabled: boolean("email_enabled").default(true).notNull(),
 courseUpdates: boolean("course_updates").default(true).notNull(),
 eventsAndSchedules: boolean("events_and_schedules").default(true).notNull(),
 learningReminders: boolean("learning_reminders").default(true).notNull(),
 newsAndOffers: boolean("news_and_offers").default(false).notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
  .defaultNow()
  .$onUpdate(() => /* @__PURE__ */ new Date())
  .notNull(),
});

/** Account-wide optional activity notifications, independent of email and device permissions. */
export const activityNotificationPreferences = pgTable("activity_notification_preferences", {
 userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
 discussionsEnabled: boolean("discussions_enabled").notNull().default(true),
 flashcardsEnabled: boolean("flashcards_enabled").notNull().default(true),
 tutorAvailabilityEnabled: boolean("tutor_availability_enabled").notNull().default(true),
 tutorialSessionEmailEnabled: boolean("tutorial_session_email_enabled").notNull().default(true),
 tutorialEmailMode: text("tutorial_email_mode").$type<"once" | "repeat">().notNull().default("once"),
 tutorialEmailLeadMinutes: integer("tutorial_email_lead_minutes").notNull().default(60),
 tutorialEmailIntervalMinutes: integer("tutorial_email_interval_minutes").notNull().default(30),
 updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
 check("tutorial_email_schedule_check", sql`${table.tutorialEmailMode} in ('once','repeat') and ${table.tutorialEmailLeadMinutes} between 1 and 1440 and ${table.tutorialEmailIntervalMinutes} between 5 and 1440 and (${table.tutorialEmailMode} = 'once' or (${table.tutorialEmailIntervalMinutes} < ${table.tutorialEmailLeadMinutes} and ${table.tutorialEmailLeadMinutes} <= 12 * ${table.tutorialEmailIntervalMinutes}))`),
]);

/** Account-wide quiet hours with an explicit time zone. */
export const notificationQuietPreferences = pgTable("notification_quiet_preferences", {
 userId: text("user_id").primaryKey().references(() => user.id, { onDelete: "cascade" }),
 enabled: boolean("enabled").notNull().default(false),
 startMinute: integer("start_minute").notNull().default(1320),
 endMinute: integer("end_minute").notNull().default(420),
 timeZone: text("time_zone").notNull().default("Asia/Jakarta"),
 updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
 check("notification_quiet_minutes_check", sql`${table.startMinute} between 0 and 1439 and ${table.endMinute} between 0 and 1439 and ${table.startMinute} <> ${table.endMinute}`),
]);

/** Account presentation preference, kept separate from authorization and learning settings. */
export const accountLocalePreferences = pgTable(
 "account_locale_preferences",
 {
  userId: text("user_id")
   .primaryKey()
   .references(() => user.id, { onDelete: "cascade" }),
  locale: text("locale").$type<"id" | "en">().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => new Date())
   .notNull(),
 },
 (table) => [
  check("account_locale_preferences_locale_check", sql`${table.locale} in ('id', 'en')`),
 ],
);

/** Account-bound first-use tours, separate from learning progress and browser preferences. */
export const onboardingTours = pgTable("onboarding_tours", {
 userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
 role: text("role").$type<"student" | "tutor">().notNull(),
 version: integer("version").notNull().default(1),
 generation: integer("generation").notNull().default(1),
 status: text("status").$type<"in_progress" | "completed" | "skipped">().notNull(),
 stepIndex: integer("step_index").notNull().default(0),
 courseId: text("course_id"),
 updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
 primaryKey({ columns: [table.userId, table.role] }),
 check("onboarding_tours_role_check", sql`${table.role} in ('student', 'tutor')`),
 check("onboarding_tours_version_check", sql`${table.version} = 1`),
 check("onboarding_tours_generation_check", sql`${table.generation} >= 1`),
 check("onboarding_tours_status_check", sql`${table.status} in ('in_progress', 'completed', 'skipped')`),
 check("onboarding_tours_step_check", sql`${table.stepIndex} between 0 and 9 and (${table.status} <> 'completed' or ${table.stepIndex} = 9)`),
 check("onboarding_tours_course_check", sql`${table.courseId} is null or char_length(${table.courseId}) between 1 and 128`),
]);

/** Canonical domain identity for a Better Auth user. */
export const pengguna = pgTable(
 "pengguna",
 {
  id: text("id")
   .primaryKey()
   .references(() => user.id, { onDelete: "restrict" }),
  status: text("status").$type<"active" | "suspended">().default("active").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [index("pengguna_status_idx").on(table.status)],
);

/** Stable access-role catalog. IDs are seeded by lib/auth/peran.ts and never regenerated. */
export const peran = pgTable("peran", {
 id: text("id").primaryKey(),
 code: text("code").$type<"admin" | "tutor" | "murid">().notNull().unique(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

/** Independent many-to-many access-role memberships for domain identities. */
export const penggunaPeran = pgTable(
 "pengguna_peran",
 {
  id: text("id").primaryKey(),
  penggunaId: text("pengguna_id")
   .notNull()
   .references(() => pengguna.id, { onDelete: "cascade" }),
  peranId: text("peran_id")
   .notNull()
   .references(() => peran.id, { onDelete: "restrict" }),
  source: text("source").notNull(),
  auditActorPenggunaId: text("audit_actor_pengguna_id").references(() => pengguna.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("pengguna_peran_unique_idx").on(table.penggunaId, table.peranId),
  index("pengguna_peran_pengguna_idx").on(table.penggunaId),
  index("pengguna_peran_peran_idx").on(table.peranId),
 ],
);

export const session = pgTable(
 "session",
 {
 id: text("id").primaryKey(),
 expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
 token: text("token").notNull().unique(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => /* @__PURE__ */ new Date())
 .notNull(),
 ipAddress: text("ip_address"),
 userAgent: text("user_agent"),
 userId: text("user_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 },
 (table) => [index("session_userId_idx").on(table.userId)],
);

export const account = pgTable(
 "account",
 {
 id: text("id").primaryKey(),
 accountId: text("account_id").notNull(),
 providerId: text("provider_id").notNull(),
 userId: text("user_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 accessToken: text("access_token"),
 refreshToken: text("refresh_token"),
 idToken: text("id_token"),
 accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
 refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
 scope: text("scope"),
 password: text("password"),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => /* @__PURE__ */ new Date())
 .notNull(),
 },
 (table) => [index("account_userId_idx").on(table.userId)],
);

export const verification = pgTable(
 "verification",
 {
 id: text("id").primaryKey(),
 identifier: text("identifier").notNull(),
 value: text("value").notNull(),
 expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => /* @__PURE__ */ new Date())
 .notNull(),
 },
 (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const penggunaRelations = relations(pengguna, ({ one, many }) => ({
 user: one(user, {
  fields: [pengguna.id],
  references: [user.id],
 }),
 memberships: many(penggunaPeran),
}));

export const peranRelations = relations(peran, ({ many }) => ({
 memberships: many(penggunaPeran),
}));

export const penggunaPeranRelations = relations(penggunaPeran, ({ one }) => ({
 pengguna: one(pengguna, {
  fields: [penggunaPeran.penggunaId],
  references: [pengguna.id],
 }),
 peran: one(peran, {
  fields: [penggunaPeran.peranId],
  references: [peran.id],
 }),
}));

/** Append-only ledger for guarded staging migrations and reconciliation runs. */
export const migrationRuns = pgTable(
 "migration_runs",
 {
  id: text("id").primaryKey(),
  planNumber: text("plan_number").notNull(),
  sourceCommit: text("source_commit").notNull(),
  schemaVersion: text("schema_version").notNull(),
  databaseFingerprint: text("database_fingerprint").notNull(),
  phase: text("phase").notNull(),
  status: text("status").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  rowCountManifestHash: text("row_count_manifest_hash"),
  errorCode: text("error_code"),
 },
 (table) => [
  index("migration_runs_plan_idx").on(table.planNumber),
  index("migration_runs_status_idx").on(table.status),
 ],
);

/** Append-only checkpoints emitted by guarded staging commands. */
export const migrationCheckpoints = pgTable(
 "migration_checkpoints",
 {
  id: text("id").primaryKey(),
  runId: text("run_id")
   .notNull()
   .references(() => migrationRuns.id, { onDelete: "cascade" }),
  phase: text("phase").notNull(),
  checkpoint: text("checkpoint").notNull(),
  status: text("status").notNull(),
  manifestHash: text("manifest_hash"),
  rowCount: bigint("row_count", { mode: "number" }),
  details: jsonb("details").$type<Record<string, unknown> | null>(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  index("migration_checkpoints_run_idx").on(table.runId, table.createdAt),
 ],
);

export const migrationRunsRelations = relations(migrationRuns, ({ many }) => ({
 checkpoints: many(migrationCheckpoints),
}));

export const migrationCheckpointsRelations = relations(migrationCheckpoints, ({ one }) => ({
  run: one(migrationRuns, {
    fields: [migrationCheckpoints.runId],
    references: [migrationRuns.id],
  }),
}));

/**
 * Zero-loss ledger for legacy rows that cannot be represented by the additive
 * domain without inventing data. The source row remains authoritative and the
 * preservation path keeps the compatibility read explicit.
 */
export const legacyBackfillExceptions = pgTable(
 "legacy_backfill_exceptions",
 {
  id: text("id").primaryKey(),
  runId: text("run_id")
   .notNull()
   .references(() => migrationRuns.id, { onDelete: "restrict" }),
  legacyTable: text("legacy_table").notNull(),
  legacyId: text("legacy_id").notNull(),
  reasonCode: text("reason_code").notNull(),
  preservationPath: text("preservation_path").notNull(),
  details: jsonb("details").$type<Record<string, unknown>>().notNull(),
  blocksCutover: boolean("blocks_cutover").default(false).notNull(),
  sourceChecksum: text("source_checksum").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [
  uniqueIndex("legacy_backfill_exception_source_idx").on(table.runId, table.legacyTable, table.legacyId, table.reasonCode),
  index("legacy_backfill_exception_run_idx").on(table.runId),
  index("legacy_backfill_exception_blocking_idx").on(table.blocksCutover),
 ],
);

export const legacyBackfillExceptionsRelations = relations(legacyBackfillExceptions, ({ one }) => ({
  run: one(migrationRuns, {
    fields: [legacyBackfillExceptions.runId],
    references: [migrationRuns.id],
  }),
}));

export const sessionRelations = relations(session, ({ one }) => ({
 user: one(user, {
 fields: [session.userId],
 references: [user.id],
 }),
}));

export const accountRelations = relations(account, ({ one }) => ({
 user: one(user, {
 fields: [account.userId],
 references: [user.id],
 }),
}));

export const driveItem = pgTable(
 "drive_item",
 {
 id: text("id").primaryKey(),
 /** `null` = My Drive root. FK ke `drive_item.id` ada di migration SQL (referensi Drizzle menghindari inference sirkuler). */
 parentId: text("parent_id"),
 kind: text("kind").$type<"folder" | "file">().notNull(),
 name: text("name").notNull(),
 /** UploadThing `key` ; set only when `kind === "file"`. */
 uploadthingKey: text("uploadthing_key"),
 ufsUrl: text("ufs_url"),
 mimeType: text("mime_type"),
 sizeBytes: bigint("size_bytes", { mode: "number" }),
 createdByUserId: text("created_by_user_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => /* @__PURE__ */ new Date())
 .notNull(),
 },
 (table) => [
 index("drive_item_parent_idx").on(table.parentId),
 index("drive_item_created_by_idx").on(table.createdByUserId),
 ],
);

export const driveItemRelations = relations(driveItem, ({ one, many }) => ({
 creator: one(user, {
 fields: [driveItem.createdByUserId],
 references: [user.id],
 }),
 parent: one(driveItem, {
 fields: [driveItem.parentId],
 references: [driveItem.id],
 relationName: "drive_item_tree",
 }),
 children: many(driveItem, { relationName: "drive_item_tree" }),
}));

// Courses Table
