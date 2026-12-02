import { relations, sql } from "drizzle-orm";
import { pgTable, text, bigint, boolean, timestamp, jsonb, check, index, uniqueIndex, primaryKey } from "drizzle-orm/pg-core";
import { pengguna, user } from "./core-auth";
import { mataKuliah } from "./academic-content";

// ─── Short Links ────────────────────────────────────────────────────────────
// Custom URL shortener (zyxacademy.com/s/[slug])

export const shortLink = pgTable("short_link", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  url: text("url").notNull(),
  title: text("title"),
  userId: text("user_id").references(() => user.id, { onDelete: "set null" }), // Creator
  clicks: bigint("clicks", { mode: "number" }).default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const shortLinkRelations = relations(shortLink, ({ one }) => ({
  creator: one(user, {
    fields: [shortLink.userId],
    references: [user.id],
  }),
}));

/** Master Google Meet session persistence table for titles & space metadata. */
export const googleMeetSessions = pgTable(
  "google_meet_sessions",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    spaceName: text("space_name").notNull().unique(),
    meetingUri: text("meeting_uri").notNull(),
    meetingCode: text("meeting_code").notNull(),
    accessType: text("access_type").$type<"OPEN" | "TRUSTED" | "RESTRICTED">().default("OPEN").notNull(),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    slug: text("slug").unique(),
    hostEmail: text("host_email"),
    coHostEmails: jsonb("co_host_emails").$type<string[]>(),
    invitedEmails: jsonb("invited_emails").$type<string[]>(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_meet_space_name").on(table.spaceName),
    index("idx_meet_code").on(table.meetingCode),
    index("idx_meet_slug").on(table.slug),
  ]
);

export const googleMeetSessionsRelations = relations(googleMeetSessions, ({ one }) => ({
  creator: one(user, {
    fields: [googleMeetSessions.createdById],
    references: [user.id],
  }),
}));

// ─── Analytics ────────────────────────────────────────────────────────────
// Synchronization of GA4 popular pages cache

/** Master Google Forms table for custom form builder & response analytics. */
export const googleForms = pgTable(
  "google_forms",
  {
    id: text("id").primaryKey(),
    formId: text("form_id").notNull().unique(),
    title: text("title").notNull(),
    description: text("description"),
    responderUri: text("responder_uri").notNull(),
    editUri: text("edit_uri"),
    category: text("category").$type<"survey" | "quiz" | "feedback" | "registration">().default("survey").notNull(),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_forms_form_id").on(table.formId),
    index("idx_forms_category").on(table.category),
  ]
);

export const googleFormsRelations = relations(googleForms, ({ one }) => ({
  creator: one(user, {
    fields: [googleForms.createdById],
    references: [user.id],
  }),
}));

/** Native Zyx Custom Forms table supporting 12 question types, short links, and native uploads. */
export const customForms = pgTable(
  "custom_forms",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    description: text("description"),
    category: text("category").$type<"survey" | "quiz" | "feedback" | "registration">().default("survey").notNull(),
    questions: jsonb("questions").$type<any[]>().notNull(),
    translations: jsonb("translations").$type<import("@/lib/forms/translations").FormTranslations>(),
    settings: jsonb("settings").$type<{
      acceptingResponses?: boolean;
      closedMessage?: string;
      openAt?: string;
      closeAt?: string;
      collectEmail?: "none" | "input" | "verified";
      limitToOneResponse?: boolean;
      requireLogin?: boolean;
      allowResponseEditing?: boolean;
      sendResponseCopy?: "off" | "requested" | "always";
      maxFileSizeLimit?: "1GB" | "10GB" | "100GB";
      shuffleQuestions?: boolean;
      customSuccessMessage?: string;
    }>(),
    googleFormId: text("google_form_id"),
    googleResponderUri: text("google_responder_uri"),
    spreadsheetId: text("spreadsheet_id"),
    spreadsheetUrl: text("spreadsheet_url"),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_custom_forms_slug").on(table.slug),
    index("idx_custom_forms_category").on(table.category),
  ]
);

export const customFormsRelations = relations(customForms, ({ one, many }) => ({
  creator: one(user, {
    fields: [customForms.createdById],
    references: [user.id],
  }),
  responses: many(customFormResponses),
}));

/** Native Zyx Custom Form Responses table storing submissions & file attachments. */
export const customFormResponses = pgTable(
  "custom_form_responses",
  {
    id: text("id").primaryKey(),
    formId: text("form_id")
      .notNull()
      .references(() => customForms.id, { onDelete: "cascade" }),
    responderUserId: text("responder_user_id").references(() => user.id, { onDelete: "set null" }),
    responderEmail: text("responder_email"),
    answers: jsonb("answers").$type<Record<string, any>>().notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_custom_form_responses_form_id").on(table.formId),
    index("idx_custom_form_responses_user_id").on(table.responderUserId),
  ]
);

export const customFormResponsesRelations = relations(customFormResponses, ({ one }) => ({
  form: one(customForms, {
    fields: [customFormResponses.formId],
    references: [customForms.id],
  }),
  responderUser: one(user, {
    fields: [customFormResponses.responderUserId],
    references: [user.id],
  }),
}));

/** Reusable Form Studio presets (question blueprints + settings) that admins can save and re-apply. */
export const customFormPresets = pgTable(
  "custom_form_presets",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    category: text("category").$type<"survey" | "quiz" | "feedback" | "registration">().default("survey").notNull(),
    questions: jsonb("questions").$type<any[]>().notNull(),
    settings: jsonb("settings").$type<Record<string, any>>(),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_custom_form_presets_category").on(table.category),
  ]
);

export const customFormPresetsRelations = relations(customFormPresets, ({ one }) => ({
  creator: one(user, {
    fields: [customFormPresets.createdById],
    references: [user.id],
  }),
}));

/** Curated important links library (Tautan) managed by admins for quick access. */
export const importantLinks = pgTable(
  "important_links",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    url: text("url").notNull(),
    description: text("description"),
    translations: jsonb("translations").$type<import("@/lib/link-translations").LinkTranslations>(),
    icon: text("icon"),
    category: text("category"),
    color: text("color"),
    sortOrder: bigint("sort_order", { mode: "number" }).default(0).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdById: text("created_by_id").references(() => user.id, { onDelete: "set null" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_important_links_category").on(table.category),
    index("idx_important_links_active").on(table.isActive),
  ]
);

export const importantLinksRelations = relations(importantLinks, ({ one }) => ({
  creator: one(user, {
    fields: [importantLinks.createdById],
    references: [user.id],
  }),
}));

export const pageAnalytics = pgTable("page_analytics", {
  id: text("id").primaryKey(), // The path of the page, e.g., "/courses"
  title: text("title").notNull(),
  views: bigint("views", { mode: "number" }).default(0).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// ─── Blog ───────────────────────────────────────────────────────────────────

export const blogArticles = pgTable(
  "blog_articles",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    content: text("content").notNull(),
    translations: jsonb("translations").$type<import("@/lib/blog/translations").BlogTranslations>(),
    thumbnailUrl: text("thumbnail_url"),
    category: text("category")
      .$type<"tips_kuliah" | "pojok_kampus" | "fakta_seru" | "kegiatan_zyx">()
      .notNull(),
    readMinutes: bigint("read_minutes", { mode: "number" }).default(5).notNull(),
    tags: jsonb("tags").$type<string[]>().$defaultFn(() => []),
    status: text("status").$type<"draft" | "published" | "scheduled">().default("draft").notNull(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdById: text("created_by_id")
      .references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_blog_slug").on(table.slug),
    index("idx_blog_status").on(table.status),
    index("idx_blog_category").on(table.category),
  ]
);

export const blogArticlesRelations = relations(blogArticles, ({ one }) => ({
  author: one(user, {
    fields: [blogArticles.createdById],
    references: [user.id],
  }),
}));

export const exportSpreadsheets = pgTable(
  "export_spreadsheets",
  {
    id: text("id").primaryKey(),
    entityType: text("entity_type").$type<"form" | "quiz" | "pka" | "system">().notNull(),
    entityId: text("entity_id").notNull(),
    spreadsheetId: text("spreadsheet_id").notNull(),
    spreadsheetUrl: text("spreadsheet_url").notNull(),
    driveFolderId: text("drive_folder_id").notNull(),
    folderPath: text("folder_path").notNull(),
    lastHeaderCount: bigint("last_header_count", { mode: "number" }).notNull().default(0),
    lastRowCount: bigint("last_row_count", { mode: "number" }).notNull().default(0),
    lastWrittenFingerprint: text("last_written_fingerprint"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("export_spreadsheets_entity_idx").on(table.entityType, table.entityId),
  ]
);

export const searchDocuments = pgTable(
  "search_documents",
  {
    id: text("id").primaryKey(),
    entityType: text("entity_type")
      .$type<"course" | "chapter" | "material" | "quiz" | "exam" | "blog" | "nav" | "form" | "group" | "meet" | "user" | "token" | "schedule">()
      .notNull(),
    entityId: text("entity_id"),
    courseId: text("course_id"),
    title: text("title").notNull(),
    searchableText: text("searchable_text").notNull(),
    path: text("path").notNull(),
    minRole: bigint("min_role", { mode: "number" }).default(0).notNull(),
    isSynced: boolean("is_synced").default(false).notNull(),
    syncStatus: text("sync_status").$type<"pending" | "processing" | "completed" | "failed">().default("pending").notNull(),
    leaseId: text("lease_id"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_search_documents_entity").on(table.entityType, table.entityId),
    index("idx_search_documents_synced").on(table.isSynced),
    index("idx_search_documents_sync_status").on(table.syncStatus),
    index("idx_search_documents_min_role").on(table.minRole),
    index("idx_search_documents_course").on(table.courseId),
  ]
);

// ─── Admin Ops Knowledge ───────────────────────────────────────────────────

export const adminOpsKnowledgeSources = pgTable(
  "admin_ops_knowledge_sources",
  {
    id: text("id").primaryKey(),
    sourcePath: text("source_path").notNull(),
    sourceType: text("source_type")
      .$type<"doc" | "schema_projection" | "catalog" | "bundle_contract" | "runbook">()
      .notNull(),
    title: text("title").notNull(),
    version: bigint("version", { mode: "number" }).default(1).notNull(),
    contentHash: text("content_hash").notNull(),
    manifestHash: text("manifest_hash").notNull(),
    chunkCount: bigint("chunk_count", { mode: "number" }).default(0).notNull(),
    status: text("status").$type<"active" | "stale" | "archived">().default("active").notNull(),
    metadata: jsonb("metadata"),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("idx_admin_ops_sources_path").on(table.sourcePath),
    index("idx_admin_ops_sources_status").on(table.status),
    index("idx_admin_ops_sources_hash").on(table.contentHash),
  ]
);

export const adminOpsKnowledgeChunks = pgTable(
  "admin_ops_knowledge_chunks",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id")
      .notNull()
      .references(() => adminOpsKnowledgeSources.id, { onDelete: "cascade" }),
    chunkIndex: bigint("chunk_index", { mode: "number" }).notNull(),
    locator: text("locator").notNull(),
    headingHierarchy: jsonb("heading_hierarchy")
      .$type<string[]>()
      .default([])
      .notNull(),
    startOffset: bigint("start_offset", { mode: "number" }).notNull(),
    endOffset: bigint("end_offset", { mode: "number" }).notNull(),
    content: text("content").notNull(),
    contentHash: text("content_hash").notNull(),
    version: bigint("version", { mode: "number" }).default(1).notNull(),
    status: text("status").$type<"active" | "stale">().default("active").notNull(),
    vectorId: text("vector_id").notNull(),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_admin_ops_chunks_source").on(table.sourceId),
    index("idx_admin_ops_chunks_status").on(table.status),
    index("idx_admin_ops_chunks_vector_id").on(table.vectorId),
    index("idx_admin_ops_chunks_content_hash").on(table.contentHash),
    uniqueIndex("idx_admin_ops_chunks_source_index_ver").on(
      table.sourceId,
      table.chunkIndex,
      table.version
    ),
  ]
);

export const adminOpsKnowledgeSyncQueue = pgTable(
  "admin_ops_knowledge_sync_queue",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id").references(() => adminOpsKnowledgeSources.id, {
      onDelete: "set null",
    }),
    action: text("action")
      .$type<"sync_source" | "sync_all" | "delete_source">()
      .notNull(),
    status: text("status")
      .$type<"pending" | "processing" | "completed" | "failed">()
      .default("pending")
      .notNull(),
    payload: jsonb("payload").notNull(),
    attempts: bigint("attempts", { mode: "number" }).default(0).notNull(),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_admin_ops_sync_queue_status").on(table.status),
  ]
);

export const adminOpsKnowledgeSourcesRelations = relations(
  adminOpsKnowledgeSources,
  ({ many }) => ({
    chunks: many(adminOpsKnowledgeChunks),
    syncActions: many(adminOpsKnowledgeSyncQueue),
  })
);

export const adminOpsKnowledgeChunksRelations = relations(
  adminOpsKnowledgeChunks,
  ({ one }) => ({
    source: one(adminOpsKnowledgeSources, {
      fields: [adminOpsKnowledgeChunks.sourceId],
      references: [adminOpsKnowledgeSources.id],
    }),
  })
);

export const adminOpsKnowledgeSyncQueueRelations = relations(
  adminOpsKnowledgeSyncQueue,
  ({ one }) => ({
    source: one(adminOpsKnowledgeSources, {
      fields: [adminOpsKnowledgeSyncQueue.sourceId],
      references: [adminOpsKnowledgeSources.id],
    }),
  })
);

/** Versioned private coding problems. Only the explicit public projection reaches students. */
export const codingProblems = pgTable("coding_problems", {
 id: text("id").notNull(),
 version: bigint("version", { mode: "number" }).notNull(),
 courseId: text("course_id").notNull().references(() => mataKuliah.id, { onDelete: "restrict" }),
 status: text("status").$type<"draft" | "published">().notNull().default("draft"),
 snapshot: jsonb("snapshot").$type<import("@/lib/coding/contracts").CodingProblemPrivate>().notNull(),
 creatorId: text("creator_id").notNull().references(() => user.id, { onDelete: "restrict" }),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
 primaryKey({ columns: [table.id, table.version] }),
 index("coding_problems_course_status_idx").on(table.courseId, table.status),
 check("coding_problems_version_check", sql`${table.version} > 0`),
 check("coding_problems_status_check", sql`${table.status} IN ('draft', 'published')`),
]);

export const codingAttempts = pgTable("coding_attempts", {
 id: text("id").primaryKey(),
 learnerId: text("learner_id").notNull().references(() => user.id, { onDelete: "cascade" }),
 courseId: text("course_id").notNull().references(() => mataKuliah.id, { onDelete: "restrict" }),
 problemId: text("problem_id").notNull(),
 problemVersion: bigint("problem_version", { mode: "number" }).notNull(),
 surface: text("surface").$type<"article" | "live_quiz">().notNull(),
 surfaceId: text("surface_id").notNull(),
 requestId: text("request_id").notNull(),
 ordinal: bigint("ordinal", { mode: "number" }).notNull(),
 request: jsonb("request").$type<import("@/lib/coding/contracts").CodingSubmissionRequest>().notNull(),
 evaluation: jsonb("evaluation").$type<import("@/lib/coding/contracts").CodingEvaluation>(),
 status: text("status").$type<"pending" | "completed" | "failed">().notNull().default("pending"),
 leaseToken: text("lease_token").notNull(),
 leaseExpiresAt: bigint("lease_expires_at", { mode: "number" }).notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
 uniqueIndex("coding_attempt_request_idx").on(table.learnerId, table.surface, table.surfaceId, table.requestId),
 index("coding_attempt_history_idx").on(table.learnerId, table.problemId, table.problemVersion),
 check("coding_attempt_status_check", sql`${table.status} IN ('pending', 'completed', 'failed')`),
 check("coding_attempt_surface_check", sql`${table.surface} IN ('article', 'live_quiz')`),
 check("coding_attempt_ordinal_check", sql`${table.ordinal} > 0`),
]);

export const codingDrafts = pgTable("coding_drafts", {
 learnerId: text("learner_id").notNull().references(() => user.id, { onDelete: "cascade" }),
 courseId: text("course_id").notNull().references(() => mataKuliah.id, { onDelete: "restrict" }),
 draftKey: text("draft_key").notNull(),
 code: text("code").notNull(),
 stdin: text("stdin").notNull().default(""),
 revision: bigint("revision", { mode: "number" }).notNull().default(1),
 updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [primaryKey({ columns: [table.learnerId, table.courseId, table.draftKey] })]);

/** Durable admin operation outbox. Running attempts are never automatically replayed. */
export const adminOperationJobs = pgTable("admin_operation_jobs", {
  id: text("id").primaryKey(),
  actorId: text("actor_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  sessionId: text("session_id").notNull(),
  kind: text("kind").$type<"notification_send" | "form_sheet" | "meet_create" | "meet_end" | "generation_start" | "media_upload">().notNull(),
  requiredScope: text("required_scope").notNull(),
  environment: text("environment").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  status: text("status").$type<"prepared" | "queued" | "running" | "succeeded" | "failed" | "unknown" | "cancelled">().default("queued").notNull(),
  result: jsonb("result").$type<Record<string, unknown>>(),
  errorCode: text("error_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
}, table => [index("admin_operation_jobs_queue_idx").on(table.status, table.createdAt), index("admin_operation_jobs_actor_idx").on(table.actorId, table.createdAt)]);

/** Per-feature generation priorities, shared by web and background jobs. */
export const aiModelSettings = pgTable("ai_model_settings", {
  feature: text("feature").primaryKey(),
  models: jsonb("models").$type<string[]>().notNull(),
  updatedBy: text("updated_by").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

// Gamification projections and append-only evidence. All amounts are integer micro-XP.
export const gamificationAccounts = pgTable('gamification_accounts', {
 userId: text('user_id').primaryKey().references(() => user.id, { onDelete: 'cascade' }),
 baseXpMicro: bigint('base_xp_micro', { mode: 'number' }).notNull().default(0),
 bonusXpMicro: bigint('bonus_xp_micro', { mode: 'number' }).notNull().default(0),
 courseCreditsMicro: bigint('course_credits_micro', { mode: 'number' }).notNull().default(0),
 lpBalance: bigint('lp_balance', { mode: 'number' }).notNull().default(0),
 rankKey: text('rank_key').notNull().default('rakyat'),
 updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
