import { relations, sql } from "drizzle-orm";
import { pgTable, text, bigint, boolean, timestamp, jsonb, doublePrecision, integer, check, index, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { driveItem, migrationRuns, pengguna, user } from "./core-auth";
import { courses, enrollments, exams, tutorCourses } from "./courses-schedules";
import type { QuestionEnglish } from "@/lib/asesmen/english";

// ───────────────────────────────────────────────────────────// Enums for AI domain

// New Enums for Zyx Content Ecosystem (Revision v4 - Frozen)

// A. ai_material_instances ; top-level knowledge asset metadata
export const aiMaterialInstances = pgTable(
 "ai_material_instances",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 title: text("title").notNull(),
 translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title">>(),
 sourceType: text("source_type").$type<"markdown" | "json" | "pdf_extraction">().notNull(),
 summary: text("summary").notNull(),
 learningObjectives: jsonb("learning_objectives").$defaultFn(() => []).notNull(),
 keywords: jsonb("keywords").$defaultFn(() => []).notNull(),
 chapterIds: jsonb("chapter_ids").$type<string[]>().$defaultFn(() => []),
 pineconeSyncStatus: text("pinecone_sync_status").default("pending").notNull(),
 lastSyncError: text("last_sync_error"),
 thumbnailUrl: text("thumbnail_url"),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 index("ai_instances_course_idx").on(table.courseId),
 ]
);

// B. ai_material_instance_sections ; groups chunks by subtopic
export const aiMaterialInstanceSections = pgTable(
 "ai_material_instance_sections",
 {
 id: text("id").primaryKey(),
 materialInstanceId: text("material_instance_id")
 .notNull()
 .references(() => aiMaterialInstances.id, { onDelete: "cascade" }),
 title: text("title"),
 orderIndex: bigint("order_index", { mode: "number" }).notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("ai_sections_instance_idx").on(table.materialInstanceId, table.orderIndex),
 ]
);

// C. ai_material_instance_chunks ; physical text segments synced with Pinecone
export const aiMaterialInstanceChunks = pgTable(
 "ai_material_instance_chunks",
 {
 id: text("id").primaryKey(),
 sectionId: text("section_id")
 .notNull()
 .references(() => aiMaterialInstanceSections.id, { onDelete: "cascade" }),
 chunkText: text("chunk_text").notNull(),
 orderIndex: bigint("order_index", { mode: "number" }).notNull(),
 pineconeVectorId: text("pinecone_vector_id").notNull(),
 isSynced: boolean("is_synced").default(false).notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("idx_chunks_section").on(table.sectionId, table.orderIndex),
 ]
);

// D. ai_generation_jobs ; tracks background Gemini generation requests
export const aiGenerationJobs = pgTable(
 "ai_generation_jobs",
 {
 id: text("id").primaryKey(),
 tutorId: text("tutor_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 status: text("status").$type<"pending" | "processing" | "completed" | "failed">().default("pending").notNull(),
 promptParameters: jsonb("prompt_parameters").notNull(),
 targetCount: bigint("target_count", { mode: "number" }).notNull(),
 generatedCount: bigint("generated_count", { mode: "number" }).default(0).notNull(),
 tokenUsage: bigint("token_usage", { mode: "number" }).default(0).notNull(),
 errorMessage: text("error_message"),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 index("idx_jobs_status").on(table.courseId, table.status),
 ]
);

// E0. question_generation_runs ; audit trail of batch question generation runs
export const questionGenerationRuns = pgTable(
  "question_generation_runs",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    blueprintVersion: text("blueprint_version").default("2.0").notNull(),
    promptVersion: text("prompt_version").default("2.0").notNull(),
    sourceVersion: text("source_version"),
    shuffleSeed: bigint("shuffle_seed", { mode: "number" }),
    validatorVersion: text("validator_version").default("2.0").notNull(),
    slotCount: bigint("slot_count", { mode: "number" }).default(0).notNull(),
    acceptedCount: bigint("accepted_count", { mode: "number" }).default(0).notNull(),
    status: text("status").$type<"completed" | "failed" | "partial" | "processing">().default("completed").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_qgen_runs_course").on(table.courseId),
  ]
);

// E. ai_question_bank ; permanent, reusable question repository (modified for KO references)
export const aiQuestionBank = pgTable(
  "ai_question_bank",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    sourceSectionId: text("source_section_id")
      .references(() => aiMaterialInstanceSections.id, { onDelete: "set null" }),
    origin: text("origin")
      .$type<"zyx_original" | "historical_reference" | "itb_example">()
      .default("zyx_original")
      .notNull(),
    sourceEventName: text("source_event_name"),
    sourceReferenceId: text("source_reference_id"),
    assessmentSourceId: text("assessment_source_id")
      .references(() => assessmentSources.id, { onDelete: "set null" }),
    sourceQuestionNumber: text("source_question_number"),
    sourceQuestionPart: text("source_question_part"),
    sourcePage: bigint("source_page", { mode: "number" }),
    answerProvenance: text("answer_provenance").$type<"official" | "source_solution" | "zyx_generated" | "unavailable">(),
    solutionProvenance: text("solution_provenance").$type<"official" | "source_solution" | "zyx_generated" | "unavailable">(),
    quizEligible: boolean("quiz_eligible").default(false).notNull(),

    // Final v4 adjustments
    knowledgeObjectId: text("knowledge_object_id")
      .references(() => knowledgeObjects.id, { onDelete: "set null" }),
    sourceMtdId: text("source_mtd_id")
      .references(() => masterTeachingDocuments.id, { onDelete: "set null" }),
    sourceMtdVersion: bigint("source_mtd_version", { mode: "number" }),
    generationHash: text("generation_hash"),
    generationRunId: text("generation_run_id")
      .references(() => questionGenerationRuns.id, { onDelete: "set null" }),
    status: text("status").default("active").notNull(),
    isStale: boolean("is_stale").default(false).notNull(),

    difficulty: text("difficulty").$type<"easy" | "medium" | "hard">().default("medium").notNull(),
    questionType: text("question_type").$type<"multiple_choice" | "multiple_choices" | "short_answer" | "essay">().default("multiple_choice").notNull(),
    tags: jsonb("tags").$defaultFn(() => []).notNull(),
    prompt: text("prompt").notNull(),
    promptUi: jsonb("prompt_ui"),
    options: jsonb("options").notNull(),
    correctIndices: jsonb("correct_indices").notNull(),
    acceptableAnswers: jsonb("acceptable_answers").$type<string[]>(),
    /**
     * EIF E1: per non-correct option, the misconception it represents.
     * One entry per wrong option. Empty/null = not tagged (legacy rows).
     */
    distractorMap: jsonb("distractor_map")
      .$type<Array<{
        optionIndex: number;
        kind: "misconception" | "calc_error" | "unit_error" | "vocab_swap" | "none";
        misconceptionKoId: string | null;
        label: string;
      }>>()
      .$defaultFn(() => []),
    explanation: text("explanation").notNull(),
    explanationUi: jsonb("explanation_ui"),
    english: jsonb("english").$type<QuestionEnglish>(),
    reviewStatus: text("review_status").$type<"generated" | "reviewed" | "published" | "flagged" | "retired">().default("generated").notNull(),
    qualityScore: doublePrecision("quality_score"),
    useCount: bigint("use_count", { mode: "number" }).default(0).notNull(),
    styledAfterAssessmentObjectId: text("styled_after_assessment_object_id")
      .references(() => assessmentObjects.id, { onDelete: "set null" }),
    pattern: text("pattern"),
    reasoningType: text("reasoning_type"),
    applicationLevel: bigint("application_level", { mode: "number" }),
    estimatedSteps: bigint("estimated_steps", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("idx_qbank_selection").on(table.courseId, table.reviewStatus, table.difficulty, table.useCount),
    index("idx_qbank_tags").on(table.tags),
    index("idx_qbank_ko").on(table.knowledgeObjectId),
    index("idx_qbank_gen_run").on(table.generationRunId),
    index("idx_qbank_origin").on(table.origin, table.sourceEventName),
    index("idx_qbank_quiz_eligible").on(table.courseId, table.reviewStatus, table.quizEligible),
  ]
);

// E0.1. distractor_provenance ; machine-readable distractor provenance and misconception mapping
export const distractorProvenance = pgTable(
  "distractor_provenance",
  {
    id: text("id").primaryKey(),
    questionId: text("question_id")
      .notNull()
      .references(() => aiQuestionBank.id, { onDelete: "cascade" }),
    optionIndex: bigint("option_index", { mode: "number" }).notNull(),
    stableOptionId: text("stable_option_id").notNull(),
    targetedMisconception: text("targeted_misconception").notNull(),
    misconceptionKoId: text("misconception_ko_id")
      .references(() => knowledgeObjects.id, { onDelete: "set null" }),
    supportingSourceIds: jsonb("supporting_source_ids").$defaultFn(() => []).notNull(),
    mappingMethod: text("mapping_method")
      .$type<"exact_ko" | "heuristic_pattern" | "lexical_overlap" | "embedding_similarity" | "manual_override" | "unknown">()
      .default("unknown")
      .notNull(),
    score: doublePrecision("score").default(0).notNull(),
    methodVersion: text("method_version").default("2.0").notNull(),
    uncertaintyState: text("uncertainty_state")
      .$type<"confident" | "ambiguous" | "unknown">()
      .default("unknown")
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("uq_distractor_prov_option").on(table.questionId, table.optionIndex),
    index("idx_distractor_prov_q").on(table.questionId),
    index("idx_distractor_prov_ko").on(table.misconceptionKoId),
  ]
);

// E1. question_option_stats ; aggregate per-option selection counters (distractor analytics)
export const questionOptionStats = pgTable(
 "question_option_stats",
 {
 id: text("id").primaryKey(),
 questionId: text("question_id")
 .notNull()
 .references(() => aiQuestionBank.id, { onDelete: "cascade" }),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 optionIndex: bigint("option_index", { mode: "number" }).notNull(),
 selectedCount: bigint("selected_count", { mode: "number" }).default(0).notNull(),
 totalAttempts: bigint("total_attempts", { mode: "number" }).default(0).notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 unique("uq_qos_question_option").on(table.questionId, table.optionIndex),
 index("idx_qos_question").on(table.questionId),
 ]
);

// F. quiz_templates ; publishable quiz configurations with selection rules
export const quizTemplates = pgTable(
  "quiz_templates",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    titleEn: text("title_en"),
    category: text("category").$type<"daily" | "weekly" | "chapter" | "premium" | "simulation">().notNull(),
    visibility: text("visibility").$type<"free" | "paid">().default("free").notNull(),
    status: text("status").$type<"draft" | "published">().default("draft").notNull(),
    timeLimitSeconds: bigint("time_limit_seconds", { mode: "number" }),
    maxAttempts: bigint("max_attempts", { mode: "number" }),
    selectionRules: jsonb("selection_rules").notNull(),
    openAt: timestamp("open_at", { withTimezone: true }),
    closeAt: timestamp("close_at", { withTimezone: true }),
    manualStatus: text("manual_status").$type<"open" | "closed" | "scheduled">().default("scheduled").notNull(),
    showDiscussion: boolean("show_discussion").default(false).notNull(),
    spreadsheetId: text("spreadsheet_id"),
    spreadsheetUrl: text("spreadsheet_url"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
 (table) => [
 index("idx_templates_search").on(table.courseId, table.category, table.visibility),
 ]
);

// G. student_quiz_attempts ; user quiz session with deep question snapshots
export const studentQuizAttempts = pgTable(
 "student_quiz_attempts",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 templateId: text("template_id")
 .notNull()
 .references(() => quizTemplates.id, { onDelete: "cascade" }),
 score: bigint("score", { mode: "number" }),
 durationSeconds: bigint("duration_seconds", { mode: "number" }),
 status: text("status").$type<"in_progress" | "completed" | "abandoned">().default("in_progress").notNull(),
 gradingStatus: text("grading_status").$type<"not_required" | "pending" | "graded">().default("not_required").notNull(),
 questionsSnapshot: jsonb("questions_snapshot").notNull(),
 answersSnapshot: jsonb("answers_snapshot"),
 startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
 submittedAt: timestamp("submitted_at", { withTimezone: true }),
 strongAreas: jsonb("strong_areas"),
 weakAreas: jsonb("weak_areas"),
 recommendedNextSteps: jsonb("recommended_next_steps"),
 /** EIF E2: per-concept mastery score snapshot at attempt start, for the before/after delta. */
 masteryBefore: jsonb("mastery_before").$type<Record<string, number>>(),
 leaderboardEligible: boolean("leaderboard_eligible").default(true).notNull(),
 },
 (table) => [
 index("idx_attempts_student").on(table.studentId, table.status),
 index("idx_attempts_completed").on(table.templateId, table.score).where(sql`"status" = 'completed'`),
 index("idx_attempts_grading_status").on(table.templateId, table.gradingStatus),
 ]
);

/** Tracks when a student first opens pembahasan for a quiz or tryout to enforce leaderboard eligibility. */
export const assessmentDiscussionAccess = pgTable(
  "assessment_discussion_access",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    assessmentKind: text("assessment_kind").$type<"quiz" | "tryout">().notNull(),
    assessmentId: text("assessment_id").notNull(),
    firstOpenedAt: timestamp("first_opened_at", { withTimezone: true }).defaultNow().notNull(),
    openedBeforeCompletion: boolean("opened_before_completion").default(true).notNull(),
  },
  (table) => [
    uniqueIndex("uq_assessment_discussion_access_user_assessment").on(
      table.userId,
      table.assessmentKind,
      table.assessmentId,
    ),
    index("idx_assessment_discussion_access_course_user").on(
      table.courseId,
      table.userId,
    ),
  ],
);

export interface QuizAiInsightData {
  summaryOverview: string;
  misconceptions: Array<{
    concept: string;
    description: string;
    frequency: "high" | "medium" | "low";
    targetedQuestions?: string[];
  }>;
  teachingRecommendations: Array<{
    topic: string;
    actionItem: string;
    rationale: string;
  }>;
  hardestQuestionsAnalysis: Array<{
    questionId: string;
    promptSnippet: string;
    accuracyRate: number;
    diagnosis: string;
    distractorTrap: string;
  }>;
  easiestQuestionsAnalysis: Array<{
    questionId: string;
    promptSnippet: string;
    accuracyRate: number;
    reason: string;
  }>;
  actionableNextSteps: string[];
}

export const quizAiInsights = pgTable(
  "quiz_ai_insights",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id").references(() => quizTemplates.id, { onDelete: "cascade" }),
    examId: text("exam_id").references(() => exams.id, { onDelete: "cascade" }),
    sampleSize: bigint("sample_size", { mode: "number" }).default(0).notNull(),
    insights: jsonb("insights").$type<QuizAiInsightData>().notNull(),
    summary: text("summary"),
    generatedById: text("generated_by_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_qai_template").on(table.templateId),
    index("idx_qai_exam").on(table.examId),
  ]
);

// H. student_quiz_analytics ; per-attempt detailed deterministic facts and AI pedagogical diagnosis
export const studentQuizAnalytics = pgTable(
  "student_quiz_analytics",
  {
    id: text("id").primaryKey(),
    attemptId: text("attempt_id")
      .notNull()
      .unique()
      .references(() => studentQuizAttempts.id, { onDelete: "cascade" }),
    studentId: text("student_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    templateId: text("template_id")
      .notNull()
      .references(() => quizTemplates.id, { onDelete: "cascade" }),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    status: text("status").$type<"processing" | "completed" | "failed">().default("processing").notNull(),
    computedMetrics: jsonb("computed_metrics"),
    aiDiagnosis: jsonb("ai_diagnosis"),
    errorMessage: text("error_message"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("idx_sqa_attempt").on(table.attemptId),
    index("idx_sqa_student").on(table.studentId),
    index("idx_sqa_template").on(table.templateId),
  ]
);

// I. quiz_submission_outbox ; durable post-commit dispatch rows for quiz submit side effects
export const quizSubmissionOutbox = pgTable(
  "quiz_submission_outbox",
  {
    id: text("id").primaryKey(),
    attemptId: text("attempt_id")
      .notNull()
      .references(() => studentQuizAttempts.id, { onDelete: "cascade" }),
    eventName: text("event_name")
      .$type<"quiz/feedback.requested" | "quiz/analytics.requested" | "mastery/recompute.requested">()
      .notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: text("status")
      .$type<"pending" | "claimed" | "dispatched">()
      .default("pending")
      .notNull(),
    attempts: integer("attempts").default(0).notNull(),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
  },
  (table) => [
    unique("quiz_submission_outbox_attempt_event_unique").on(table.attemptId, table.eventName),
    index("quiz_submission_outbox_pending_idx").on(table.status, table.createdAt, table.id),
    check(
      "quiz_submission_outbox_status_check",
      sql`${table.status} in ('pending', 'claimed', 'dispatched') and ${table.attempts} >= 0`,
    ),
    check(
      "quiz_submission_outbox_event_check",
      sql`${table.eventName} in ('quiz/feedback.requested', 'quiz/analytics.requested', 'mastery/recompute.requested')`,
    ),
  ],
);


// ─────────────────────────────────────────────────────────────────────────────
// NEW DOMAINS (Revision v4 - Frozen)
// ─────────────────────────────────────────────────────────────────────────────

// 1. chapters
export const chapters = pgTable(
 "chapters",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 title: text("title").notNull(),
 translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title" | "description">>(),
 description: text("description"),
 orderIndex: bigint("order_index", { mode: "number" }).notNull(),
 status: text("status").default("draft").notNull(), // 'draft', 'published'
 assetGenStatus: text("asset_gen_status").default("idle").notNull(), // 'idle', 'generating', 'completed', 'failed'
 assetGenFlashcardsTotal: bigint("asset_gen_flashcards_total", { mode: "number" }).default(0).notNull(),
 assetGenFlashcardsCurrent: bigint("asset_gen_flashcards_current", { mode: "number" }).default(0).notNull(),
 assetGenQuestionsTotal: bigint("asset_gen_questions_total", { mode: "number" }).default(0).notNull(),
 assetGenQuestionsCurrent: bigint("asset_gen_questions_current", { mode: "number" }).default(0).notNull(),
 assetGenError: text("asset_gen_error"),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 index("idx_chapters_course_order").on(table.courseId, table.orderIndex),
 ]
);

// 2. student_chapter_progress
export const studentChapterProgress = pgTable(
 "student_chapter_progress",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 chapterId: text("chapter_id")
 .notNull()
 .references(() => chapters.id, { onDelete: "cascade" }),
 unlocked: boolean("unlocked").default(false).notNull(),
 completed: boolean("completed").default(false).notNull(),
 completedAt: timestamp("completed_at", { withTimezone: true }),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 index("idx_student_chap_prog").on(table.studentId, table.chapterId),
 ]
);

// 3. master_teaching_documents
export const masterTeachingDocuments = pgTable(
 "master_teaching_documents",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 sourceId: text("source_id")
 .references(() => driveItem.id, { onDelete: "set null" }),
 title: text("title").notNull(),
 markdownContent: text("markdown_content").notNull(),
 originalPdfKey: text("original_pdf_key"),
 canonicalMarkdownKey: text("canonical_markdown_key"),
 version: bigint("version", { mode: "number" }).default(1).notNull(),
 status: text("status").default("draft").notNull(), // 'draft', 'active', 'archived'
 type: text("type").$type<"learning" | "assessment">().default("learning").notNull(),
 sourceHash: text("source_hash"),
 derivedHash: text("derived_hash"),
 createdById: text("created_by_id")
 .notNull()
 .references(() => user.id),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 }
);

// 3.5. concepts & concept_localizations
export const concepts = pgTable(
 "concepts",
 {
 id: text("id").primaryKey(),
 canonicalSlug: text("canonical_slug").notNull().unique(),
 isVerified: boolean("is_verified").default(false).notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 }
);

export const conceptLocalizations = pgTable(
 "concept_localizations",
 {
 id: text("id").primaryKey(),
 conceptId: text("concept_id")
 .notNull()
 .references(() => concepts.id, { onDelete: "cascade" }),
 lang: text("lang").$type<"id" | "en">().notNull(),
 displayName: text("display_name").notNull(),
 aliases: jsonb("aliases").$defaultFn(() => []).notNull(),
 technicalStandardTerm: text("technical_standard_term").$type<"id" | "en">().default("id").notNull(),
 embedding: jsonb("embedding").$type<number[]>(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 index("idx_concept_loc_concept").on(table.conceptId),
 unique("uq_concept_loc_concept_lang").on(table.conceptId, table.lang),
 ]
);

// Plan 003 canonical source and Idea domain. Legacy course, chapter, enrollment,
// tutor assignment, and knowledge-object tables remain unchanged during expand.
export const mataKuliah = pgTable(
 "mata_kuliah",
 {
  id: text("id").primaryKey(),
  code: text("code").notNull(),
  title: text("title").notNull(),
  translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title" | "description">>(),
  status: text("status").$type<"draft" | "active" | "archived">().default("active").notNull(),
  isDemo: boolean("is_demo").default(false).notNull(),
  pricingCategory: text("pricing_category").$type<import("@/lib/student/course-pricing").CoursePricingCategory>().default("premium").notNull(),
  freeStartsAt: timestamp("free_starts_at", { withTimezone: true }),
  freeEndsAt: timestamp("free_ends_at", { withTimezone: true }),
  legacyCourseId: text("legacy_course_id").references(() => courses.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [
  uniqueIndex("mata_kuliah_code_idx").on(table.code),
  uniqueIndex("mata_kuliah_single_demo_idx")
    .on(table.isDemo)
    .where(sql`${table.isDemo} = true`),
  index("mata_kuliah_legacy_course_idx").on(table.legacyCourseId),
  check("mata_kuliah_status_check", sql`${table.status} IN ('draft', 'active', 'archived')`),
  check("mata_kuliah_pricing_check", sql`(${table.pricingCategory} IN ('premium', 'free') AND ${table.freeStartsAt} IS NULL AND ${table.freeEndsAt} IS NULL) OR (${table.pricingCategory} = 'limited_time_free' AND ${table.freeStartsAt} IS NOT NULL AND ${table.freeEndsAt} IS NOT NULL AND ${table.freeStartsAt} < ${table.freeEndsAt})`),
 ],
);

export const publicDemoSnapshots = pgTable("public_demo_snapshots", {
 id: text("id").primaryKey(),
 courseId: text("course_id").notNull().unique().references(() => mataKuliah.id, { onDelete: "cascade" }),
 snapshot: jsonb("snapshot").notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
});

export const bab = pgTable(
 "bab",
 {
  id: text("id").primaryKey(),
  mataKuliahId: text("mata_kuliah_id")
   .notNull()
   .references(() => mataKuliah.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  title: text("title").notNull(),
  translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title" | "description">>(),
  orderIndex: bigint("order_index", { mode: "number" }).notNull(),
  status: text("status").$type<"draft" | "active" | "archived">().default("active").notNull(),
  legacyChapterId: text("legacy_chapter_id").references(() => chapters.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [
  uniqueIndex("bab_course_code_idx").on(table.mataKuliahId, table.code),
  uniqueIndex("bab_course_order_idx").on(table.mataKuliahId, table.orderIndex),
  index("bab_legacy_chapter_idx").on(table.legacyChapterId),
  check("bab_order_index_check", sql`${table.orderIndex} >= 0`),
  check("bab_status_check", sql`${table.status} IN ('draft', 'active', 'archived')`),
 ],
);

export const pendaftaranMurid = pgTable(
 "pendaftaran_murid",
 {
  id: text("id").primaryKey(),
  penggunaId: text("pengguna_id")
   .notNull()
   .references(() => pengguna.id, { onDelete: "restrict" }),
  mataKuliahId: text("mata_kuliah_id")
   .notNull()
   .references(() => mataKuliah.id, { onDelete: "restrict" }),
  status: text("status")
   .$type<"pending" | "active" | "completed" | "cancelled" | "expired">()
   .default("active")
   .notNull(),
  startAt: timestamp("start_at", { withTimezone: true }),
  endAt: timestamp("end_at", { withTimezone: true }),
  legacyEnrollmentId: text("legacy_enrollment_id").references(() => enrollments.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [
  uniqueIndex("pendaftaran_murid_legacy_idx").on(table.legacyEnrollmentId),
  index("pendaftaran_murid_pengguna_idx").on(table.penggunaId),
  index("pendaftaran_murid_mata_kuliah_idx").on(table.mataKuliahId),
  check("pendaftaran_murid_status_check", sql`${table.status} IN ('pending', 'active', 'completed', 'cancelled', 'expired')`),
 ],
);

export const penugasanTutor = pgTable(
 "penugasan_tutor",
 {
  id: text("id").primaryKey(),
  penggunaId: text("pengguna_id")
   .notNull()
   .references(() => pengguna.id, { onDelete: "restrict" }),
  mataKuliahId: text("mata_kuliah_id")
   .notNull()
   .references(() => mataKuliah.id, { onDelete: "restrict" }),
  status: text("status")
   .$type<"pending" | "active" | "suspended" | "ended" | "revoked">()
   .default("active")
   .notNull(),
  assignmentScope: text("assignment_scope")
   .$type<"course" | "chapter" | "content">()
   .default("course")
   .notNull(),
  legacyTutorCourseId: text("legacy_tutor_course_id").references(() => tutorCourses.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [
  uniqueIndex("penugasan_tutor_legacy_idx").on(table.legacyTutorCourseId),
  uniqueIndex("penugasan_tutor_scope_idx").on(table.penggunaId, table.mataKuliahId, table.assignmentScope),
  index("penugasan_tutor_pengguna_idx").on(table.penggunaId),
  index("penugasan_tutor_mata_kuliah_idx").on(table.mataKuliahId),
  check("penugasan_tutor_status_check", sql`${table.status} IN ('pending', 'active', 'suspended', 'ended', 'revoked')`),
  check("penugasan_tutor_scope_check", sql`${table.assignmentScope} IN ('course', 'chapter', 'content')`),
 ],
);

export const sumberMateri = pgTable(
 "sumber_materi",
 {
  id: text("id").primaryKey(),
  mataKuliahId: text("mata_kuliah_id")
   .notNull()
   .references(() => mataKuliah.id, { onDelete: "restrict" }),
  babId: text("bab_id").references(() => bab.id, { onDelete: "set null" }),
  sourceType: text("source_type")
   .$type<"markdown" | "json" | "pdf" | "docx" | "html" | "url" | "transcript" | "tutor_note">()
   .default("markdown")
   .notNull(),
  title: text("title").notNull(),
  canonicalUriOrR2Key: text("canonical_uri_or_r2_key").notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  checksum: text("checksum").notNull(),
  status: text("status")
   .$type<"draft" | "active" | "withdrawn" | "archived">()
   .default("draft")
   .notNull(),
  creatorId: text("creator_id")
   .notNull()
   .references(() => pengguna.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [
  uniqueIndex("sumber_materi_version_idx").on(table.mataKuliahId, table.canonicalUriOrR2Key, table.version),
  index("sumber_materi_bab_idx").on(table.babId),
  index("sumber_materi_status_idx").on(table.status),
  check("sumber_materi_version_check", sql`${table.version} > 0`),
  check("sumber_materi_source_type_check", sql`${table.sourceType} IN ('markdown', 'json', 'pdf', 'docx', 'html', 'url', 'transcript', 'tutor_note')`),
  check("sumber_materi_status_check", sql`${table.status} IN ('draft', 'active', 'withdrawn', 'archived')`),
 ],
);

export const potonganSumber = pgTable(
 "potongan_sumber",
 {
  id: text("id").primaryKey(),
  sumberMateriId: text("sumber_materi_id")
   .notNull()
   .references(() => sumberMateri.id, { onDelete: "cascade" }),
  sourceVersion: bigint("source_version", { mode: "number" }).notNull(),
  content: text("content").notNull(),
  pageNumber: bigint("page_number", { mode: "number" }),
  sectionLocator: text("section_locator"),
  startOffset: bigint("start_offset", { mode: "number" }).notNull(),
  endOffset: bigint("end_offset", { mode: "number" }).notNull(),
  checksum: text("checksum").notNull(),
  embeddingEligible: boolean("embedding_eligible").default(true).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [
  uniqueIndex("potongan_sumber_span_idx").on(table.sumberMateriId, table.sourceVersion, table.startOffset, table.endOffset),
  index("potongan_sumber_source_idx").on(table.sumberMateriId, table.sourceVersion),
  check("potongan_sumber_version_check", sql`${table.sourceVersion} > 0`),
  check("potongan_sumber_offset_check", sql`${table.startOffset} >= 0 AND ${table.endOffset} > ${table.startOffset}`),
  check("potongan_sumber_page_check", sql`${table.pageNumber} IS NULL OR ${table.pageNumber} > 0`),
 ],
);

export const ide = pgTable(
 "ide",
 {
  id: text("id").primaryKey(),
  mataKuliahId: text("mata_kuliah_id")
   .notNull()
   .references(() => mataKuliah.id, { onDelete: "restrict" }),
  babId: text("bab_id")
   .notNull()
   .references(() => bab.id, { onDelete: "restrict" }),
  conceptId: text("concept_id").references(() => concepts.id, { onDelete: "set null" }),
  stableKey: text("stable_key").notNull(),
  code: text("code").notNull(),
  canonicalStatement: text("canonical_statement").notNull(),
  conciseExplanation: text("concise_explanation").notNull(),
  translations: jsonb("translations").$type<import("@/lib/ide/contracts").Idea["translations"]>(),
  latex: text("latex"),
  knowledgeKind: text("knowledge_kind")
   .$type<"definition" | "principle" | "formula" | "procedure" | "example" | "constraint" | "misconception" | "other">()
   .default("other")
   .notNull(),
  instructionalRole: text("instructional_role")
   .$type<"core" | "prerequisite" | "enrichment" | "assessment_support" | "reference">()
   .default("core")
   .notNull(),
  difficultyMetadata: jsonb("difficulty_metadata")
   .$type<Record<string, unknown>>()
   .$defaultFn(() => ({}))
   .notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status")
   .$type<"draft" | "published" | "needs_review" | "withdrawn" | "superseded">()
   .default("draft")
   .notNull(),
  sourcePolicy: text("source_policy")
   .$type<"source_grounded" | "tutor_authored">()
   .default("source_grounded")
   .notNull(),
  schemaVersion: text("schema_version").default("1.0").notNull(),
  semanticHash: text("semantic_hash").notNull(),
  generationHash: text("generation_hash").notNull(),
  creatorId: text("creator_id")
   .notNull()
   .references(() => pengguna.id, { onDelete: "restrict" }),
  curatorId: text("curator_id").references(() => pengguna.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [
  uniqueIndex("ide_stable_key_idx").on(table.stableKey),
  uniqueIndex("ide_course_code_idx").on(table.mataKuliahId, table.code),
  index("ide_bab_idx").on(table.babId),
  index("ide_concept_idx").on(table.conceptId),
  index("ide_status_idx").on(table.status),
  check("ide_version_check", sql`${table.version} > 0`),
  check("ide_status_check", sql`${table.status} IN ('draft', 'published', 'needs_review', 'withdrawn', 'superseded')`),
  check("ide_source_policy_check", sql`${table.sourcePolicy} IN ('source_grounded', 'tutor_authored')`),
 ],
);

export const asalIde = pgTable(
 "asal_ide",
 {
  id: text("id").primaryKey(),
  ideId: text("ide_id")
   .notNull()
   .references(() => ide.id, { onDelete: "cascade" }),
  sourceChunkId: text("source_chunk_id")
   .notNull()
   .references(() => potonganSumber.id, { onDelete: "restrict" }),
  provenanceRole: text("provenance_role")
   .$type<"core" | "supporting" | "prerequisite" | "enrichment" | "assessment_support" | "reference" | "tutor_authored">()
   .default("supporting")
   .notNull(),
  startOffset: bigint("start_offset", { mode: "number" }).notNull(),
  endOffset: bigint("end_offset", { mode: "number" }).notNull(),
  sourceChecksum: text("source_checksum").notNull(),
  note: text("note"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("asal_ide_span_idx").on(table.ideId, table.sourceChunkId, table.startOffset, table.endOffset),
  index("asal_ide_ide_idx").on(table.ideId),
  index("asal_ide_source_idx").on(table.sourceChunkId),
  check("asal_ide_offset_check", sql`${table.startOffset} >= 0 AND ${table.endOffset} > ${table.startOffset}`),
 ],
);

export const relasiIde = pgTable(
 "relasi_ide",
 {
  id: text("id").primaryKey(),
  sourceIdeaId: text("source_idea_id")
   .notNull()
   .references(() => ide.id, { onDelete: "cascade" }),
  targetIdeaId: text("target_idea_id")
   .notNull()
   .references(() => ide.id, { onDelete: "cascade" }),
  relationType: text("relation_type")
   .$type<"prerequisite" | "related" | "extends" | "example_of" | "misconception_of">()
   .notNull(),
  explanation: text("explanation"),
  translations: jsonb("translations").$type<import("@/lib/ide/contracts").IdeaRelation["translations"]>(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status").$type<"active" | "superseded" | "withdrawn">().default("active").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [
  uniqueIndex("relasi_ide_unique_idx").on(table.sourceIdeaId, table.targetIdeaId, table.relationType),
  index("relasi_ide_source_idx").on(table.sourceIdeaId),
  index("relasi_ide_target_idx").on(table.targetIdeaId),
  check("relasi_ide_no_self_check", sql`${table.sourceIdeaId} <> ${table.targetIdeaId}`),
  check("relasi_ide_version_check", sql`${table.version} > 0`),
  check("relasi_ide_type_check", sql`${table.relationType} IN ('prerequisite', 'related', 'extends', 'example_of', 'misconception_of')`),
 ],
);

export const bagianPembelajaran = pgTable(
 "bagian_pembelajaran",
 {
  id: text("id").primaryKey(),
  mataKuliahId: text("mata_kuliah_id").notNull().references(() => mataKuliah.id, { onDelete: "restrict" }),
  babId: text("bab_id").notNull().references(() => bab.id, { onDelete: "restrict" }),
  stableKey: text("stable_key").notNull(),
  parentSectionId: text("parent_section_id").references((): any => bagianPembelajaran.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  slug: text("slug").notNull(),
  orderIndex: bigint("order_index", { mode: "number" }).notNull(),
  learningObjective: text("learning_objective").notNull(),
  translations: jsonb("translations").$type<import("@/lib/bundle/idea-bundle-v2").LearningSection["translations"]>(),
  sourceChunkIds: jsonb("source_chunk_ids").$type<string[]>().$defaultFn(() => []).notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status").$type<"published" | "superseded" | "withdrawn">().default("published").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  uniqueIndex("bagian_pembelajaran_stable_key_idx").on(table.stableKey),
  uniqueIndex("bagian_pembelajaran_slug_idx").on(table.mataKuliahId, table.babId, table.slug),
  uniqueIndex("bagian_pembelajaran_order_idx").on(table.babId, table.parentSectionId, table.orderIndex),
  index("bagian_pembelajaran_parent_idx").on(table.parentSectionId),
  check("bagian_pembelajaran_order_check", sql`${table.orderIndex} >= 0`),
  check("bagian_pembelajaran_version_check", sql`${table.version} > 0`),
  check("bagian_pembelajaran_status_check", sql`${table.status} IN ('published', 'superseded', 'withdrawn')`),
 ],
);

export const bagianPembelajaranIde = pgTable(
 "bagian_pembelajaran_ide",
 {
  id: text("id").primaryKey(),
  bagianPembelajaranId: text("bagian_pembelajaran_id").notNull().references(() => bagianPembelajaran.id, { onDelete: "cascade" }),
  ideId: text("ide_id").notNull().references(() => ide.id, { onDelete: "restrict" }),
  role: text("role").$type<"primary" | "supporting">().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("bagian_pembelajaran_ide_unique_idx").on(table.bagianPembelajaranId, table.ideId),
  index("bagian_pembelajaran_ide_ide_idx").on(table.ideId),
  check("bagian_pembelajaran_ide_role_check", sql`${table.role} IN ('primary', 'supporting')`),
 ],
);

export const ketergantunganProduk = pgTable(
 "ketergantungan_produk",
 {
  id: text("id").primaryKey(),
  upstreamEntityType: text("upstream_entity_type").notNull(),
  upstreamEntityId: text("upstream_entity_id").notNull(),
  upstreamVersion: bigint("upstream_version", { mode: "number" }).notNull(),
  upstreamHash: text("upstream_hash").notNull(),
  downstreamEntityType: text("downstream_entity_type").notNull(),
  downstreamEntityId: text("downstream_entity_id").notNull(),
  downstreamVersion: bigint("downstream_version", { mode: "number" }).notNull(),
  downstreamHash: text("downstream_hash").notNull(),
  freshness: text("freshness")
   .$type<"UP_TO_DATE" | "NEEDS_REVIEW" | "STALE">()
   .default("UP_TO_DATE")
   .notNull(),
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [
  uniqueIndex("ketergantungan_produk_edge_idx").on(table.upstreamEntityType, table.upstreamEntityId, table.upstreamVersion, table.downstreamEntityType, table.downstreamEntityId, table.downstreamVersion),
  index("ketergantungan_produk_upstream_idx").on(table.upstreamEntityType, table.upstreamEntityId),
  index("ketergantungan_produk_downstream_idx").on(table.downstreamEntityType, table.downstreamEntityId),
  check("ketergantungan_produk_upstream_version_check", sql`${table.upstreamVersion} > 0`),
  check("ketergantungan_produk_downstream_version_check", sql`${table.downstreamVersion} > 0`),
  check("ketergantungan_produk_freshness_check", sql`${table.freshness} IN ('UP_TO_DATE', 'NEEDS_REVIEW', 'STALE')`),
  check("ketergantungan_produk_no_self_check", sql`NOT (${table.upstreamEntityType} = ${table.downstreamEntityType} AND ${table.upstreamEntityId} = ${table.downstreamEntityId})`),
 ],
);

export const petaIdLegacy = pgTable(
 "peta_id_legacy",
 {
  id: text("id").primaryKey(),
  legacyTable: text("legacy_table").notNull(),
  legacyId: text("legacy_id").notNull(),
  targetTable: text("target_table").notNull(),
  targetId: text("target_id").notNull(),
  mappingVersion: bigint("mapping_version", { mode: "number" }).notNull(),
  sourceChecksum: text("source_checksum").notNull(),
  targetChecksum: text("target_checksum").notNull(),
  runId: text("run_id")
   .notNull()
   .references(() => migrationRuns.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
   .defaultNow()
   .$onUpdate(() => /* @__PURE__ */ new Date())
   .notNull(),
 },
 (table) => [
  uniqueIndex("peta_id_legacy_source_idx").on(table.legacyTable, table.legacyId),
  uniqueIndex("peta_id_legacy_target_idx").on(table.targetTable, table.targetId),
  index("peta_id_legacy_run_idx").on(table.runId),
  check("peta_id_legacy_mapping_version_check", sql`${table.mappingVersion} > 0`),
 ],
);

// Plan 004 product, assessment, learning-state, bundle, and audit domains.
// These tables are additive; existing product and attempt tables remain intact.
export const artikel = pgTable(
 "artikel",
 {
  id: text("id").primaryKey(),
  mataKuliahId: text("mata_kuliah_id")
   .notNull()
   .references(() => mataKuliah.id, { onDelete: "restrict" }),
  babId: text("bab_id").references(() => bab.id, { onDelete: "set null" }),
  examScope: jsonb("exam_scope").$type<{ exam: "uts" | "uas"; chapterIds: string[] }>(),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title" | "contentMarkdown">>(),
  contentMarkdown: text("content_markdown").notNull(),
  structureStatus: text("structure_status")
   .$type<"legacy_unreviewed" | "structured" | "needs_reauthoring">()
   .default("legacy_unreviewed")
   .notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status").$type<"draft" | "in_review" | "published" | "withdrawn">().default("draft").notNull(),
  sourceHash: text("source_hash").notNull(),
  generationHash: text("generation_hash").notNull(),
  creatorId: text("creator_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  curatorId: text("curator_id").references(() => pengguna.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  uniqueIndex("artikel_slug_idx").on(table.slug),
  index("artikel_course_idx").on(table.mataKuliahId),
  index("artikel_chapter_idx").on(table.babId),
  index("artikel_status_version_idx").on(table.status, table.version),
  index("artikel_structure_status_idx").on(table.structureStatus),
  check("artikel_version_check", sql`${table.version} > 0`),
  check("artikel_status_check", sql`${table.status} IN ('draft', 'in_review', 'published', 'withdrawn')`),
  check("artikel_structure_status_check", sql`${table.structureStatus} IN ('legacy_unreviewed', 'structured', 'needs_reauthoring')`),
 ],
);

export const artikelIde = pgTable(
 "artikel_ide",
 {
  id: text("id").primaryKey(),
  artikelId: text("artikel_id").notNull().references(() => artikel.id, { onDelete: "cascade" }),
  ideId: text("ide_id").notNull().references(() => ide.id, { onDelete: "restrict" }),
  weight: doublePrecision("weight").default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("artikel_ide_unique_idx").on(table.artikelId, table.ideId),
  index("artikel_ide_ide_idx").on(table.ideId),
  check("artikel_ide_weight_check", sql`${table.weight} > 0 AND ${table.weight} <= 1`),
 ],
);

export const bagianArtikel = pgTable(
 "bagian_artikel",
 {
  id: text("id").primaryKey(),
  artikelId: text("artikel_id").notNull().references(() => artikel.id, { onDelete: "cascade" }),
  bagianPembelajaranId: text("bagian_pembelajaran_id").references(() => bagianPembelajaran.id, { onDelete: "restrict" }),
  parentSectionId: text("parent_section_id").references((): any => bagianArtikel.id, { onDelete: "restrict" }),
  sectionKey: text("section_key").notNull(),
  sectionKind: text("section_kind").$type<"overview" | "topic" | "summary">().notNull(),
  slug: text("slug").notNull(),
  title: text("title").notNull(),
  translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title" | "learningObjective">>(),
  learningObjective: text("learning_objective").notNull(),
  orderIndex: bigint("order_index", { mode: "number" }).notNull(),
  estimatedReadingMinutes: bigint("estimated_reading_minutes", { mode: "number" }).notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status").$type<"published" | "withdrawn">().default("published").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  uniqueIndex("bagian_artikel_key_idx").on(table.artikelId, table.version, table.sectionKey),
  uniqueIndex("bagian_artikel_slug_idx").on(table.artikelId, table.version, table.slug),
  uniqueIndex("bagian_artikel_order_idx").on(table.artikelId, table.version, table.parentSectionId, table.orderIndex),
  index("bagian_artikel_learning_section_idx").on(table.bagianPembelajaranId),
  check("bagian_artikel_kind_check", sql`${table.sectionKind} IN ('overview', 'topic', 'summary')`),
  check("bagian_artikel_order_check", sql`${table.orderIndex} >= 0`),
  check("bagian_artikel_minutes_check", sql`${table.estimatedReadingMinutes} > 0`),
  check("bagian_artikel_version_check", sql`${table.version} > 0`),
 ],
);

export const blokArtikel = pgTable(
 "blok_artikel",
 {
  id: text("id").primaryKey(),
  artikelId: text("artikel_id").notNull().references(() => artikel.id, { onDelete: "cascade" }),
  bagianArtikelId: text("bagian_artikel_id").references(() => bagianArtikel.id, { onDelete: "cascade" }),
  blockKey: text("block_key").notNull(),
  blockType: text("block_type").notNull(),
  title: text("title"),
  translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title" | "content">>(),
  orderIndex: bigint("order_index", { mode: "number" }).notNull(),
  content: text("content").notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  generationHash: text("generation_hash").notNull(),
  status: text("status").$type<"draft" | "published" | "withdrawn">().default("draft").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  uniqueIndex("blok_artikel_key_idx").on(table.artikelId, table.version, table.blockKey),
  index("blok_artikel_order_idx").on(table.artikelId, table.version, table.bagianArtikelId, table.orderIndex),
  index("blok_artikel_section_idx").on(table.bagianArtikelId),
  index("blok_artikel_status_idx").on(table.status),
  check("blok_artikel_order_check", sql`${table.orderIndex} >= 0`),
  check("blok_artikel_version_check", sql`${table.version} > 0`),
 ],
);

export const blokArtikelIde = pgTable(
 "blok_artikel_ide",
 {
  id: text("id").primaryKey(),
  blokArtikelId: text("blok_artikel_id").notNull().references(() => blokArtikel.id, { onDelete: "cascade" }),
  ideId: text("ide_id").notNull().references(() => ide.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("blok_artikel_ide_unique_idx").on(table.blokArtikelId, table.ideId),
  index("blok_artikel_ide_ide_idx").on(table.ideId),
 ],
);

export const blokArtikelSumber = pgTable(
 "blok_artikel_sumber",
 {
  id: text("id").primaryKey(),
  blokArtikelId: text("blok_artikel_id").notNull().references(() => blokArtikel.id, { onDelete: "cascade" }),
  sumberMateriId: text("sumber_materi_id").notNull().references(() => sumberMateri.id, { onDelete: "restrict" }),
  sourceVersion: bigint("source_version", { mode: "number" }).notNull(),
  sourceChecksum: text("source_checksum").notNull(),
  excerptIds: jsonb("excerpt_ids").$type<string[]>().$defaultFn(() => []).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("blok_artikel_sumber_unique_idx").on(table.blokArtikelId, table.sumberMateriId, table.sourceVersion),
  index("blok_artikel_sumber_source_idx").on(table.sumberMateriId),
  check("blok_artikel_sumber_version_check", sql`${table.sourceVersion} > 0`),
 ],
);

export const diktatMateri = pgTable(
 "diktat_materi",
 {
  id: text("id").primaryKey(),
  mataKuliahId: text("mata_kuliah_id").notNull().references(() => mataKuliah.id, { onDelete: "restrict" }),
  babId: text("bab_id").references(() => bab.id, { onDelete: "set null" }),
  examScope: jsonb("exam_scope").$type<{ exam: "uts" | "uas"; chapterIds: string[] }>(),
  title: text("title").notNull(),
  translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title" | "contentMarkdown">>(),
  contentMarkdown: text("content_markdown").notNull(),
  fileKey: text("file_key"),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status").$type<"draft" | "in_review" | "published" | "withdrawn">().default("draft").notNull(),
  sourceHash: text("source_hash").notNull(),
  generationHash: text("generation_hash").notNull(),
  creatorId: text("creator_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  curatorId: text("curator_id").references(() => pengguna.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  index("diktat_materi_course_idx").on(table.mataKuliahId),
  index("diktat_materi_chapter_idx").on(table.babId),
  index("diktat_materi_status_version_idx").on(table.status, table.version),
  check("diktat_materi_version_check", sql`${table.version} > 0`),
  check("diktat_materi_status_check", sql`${table.status} IN ('draft', 'in_review', 'published', 'withdrawn')`),
 ],
);

export const diktatIde = pgTable(
 "diktat_ide",
 {
  id: text("id").primaryKey(),
  diktatMateriId: text("diktat_materi_id").notNull().references(() => diktatMateri.id, { onDelete: "cascade" }),
  ideId: text("ide_id").notNull().references(() => ide.id, { onDelete: "restrict" }),
  weight: doublePrecision("weight").default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("diktat_ide_unique_idx").on(table.diktatMateriId, table.ideId),
  index("diktat_ide_ide_idx").on(table.ideId),
  check("diktat_ide_weight_check", sql`${table.weight} > 0 AND ${table.weight} <= 1`),
 ],
);

export const soal = pgTable(
 "soal",
 {
  id: text("id").primaryKey(),
  mataKuliahId: text("mata_kuliah_id").notNull().references(() => mataKuliah.id, { onDelete: "restrict" }),
  babId: text("bab_id").references(() => bab.id, { onDelete: "set null" }),
  questionType: text("question_type").$type<"multiple_choice" | "multiple_choices" | "short_answer" | "essay">().notNull(),
  prompt: text("prompt").notNull(),
  optionsSnapshot: jsonb("options_snapshot").$type<unknown[]>().$defaultFn(() => []).notNull(),
  english: jsonb("english").$type<QuestionEnglish>(),
  origin: text("origin").$type<"zyx_original" | "historical_reference" | "itb_example">().default("zyx_original").notNull(),
  sourceEventName: text("source_event_name"),
  sourceReferenceId: text("source_reference_id"),
  assessmentSourceId: text("assessment_source_id").references(() => assessmentSources.id, { onDelete: "set null" }),
  sourceQuestionNumber: text("source_question_number"),
  sourceQuestionPart: text("source_question_part"),
  sourcePage: bigint("source_page", { mode: "number" }),
  sourceLocator: jsonb("source_locator").$type<Record<string, unknown>>(),
  answerProvenance: text("answer_provenance").$type<"official" | "source_solution" | "zyx_generated" | "unavailable">(),
  solutionProvenance: text("solution_provenance").$type<"official" | "source_solution" | "zyx_generated" | "unavailable">(),
  quizEligible: boolean("quiz_eligible").default(false).notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status").$type<"draft" | "in_review" | "published" | "retired">().default("draft").notNull(),
  difficulty: text("difficulty").$type<"easy" | "medium" | "hard">().notNull(),
  cognitiveLevel: text("cognitive_level").$type<"remember" | "understand" | "apply" | "analyze" | "evaluate" | "create">().notNull(),
  reasoningPattern: text("reasoning_pattern").notNull(),
  generationHash: text("generation_hash").notNull(),
  creatorId: text("creator_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  curatorId: text("curator_id").references(() => pengguna.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  index("soal_course_idx").on(table.mataKuliahId),
  index("soal_chapter_idx").on(table.babId),
  index("soal_status_version_idx").on(table.status, table.version),
  index("soal_origin_idx").on(table.origin, table.sourceEventName),
  index("soal_assessment_source_idx").on(table.assessmentSourceId, table.sourceQuestionNumber),
  index("soal_quiz_eligible_idx").on(table.mataKuliahId, table.status, table.quizEligible),
  check("soal_version_check", sql`${table.version} > 0`),
  check("soal_status_check", sql`${table.status} IN ('draft', 'in_review', 'published', 'retired')`),
 ],
);

export const questionReferenceLinks = pgTable(
 "question_reference_links",
 {
  id: text("id").primaryKey(),
  questionId: text("question_id").notNull().references(() => soal.id, { onDelete: "cascade" }),
  referenceQuestionId: text("reference_question_id").notNull().references(() => soal.id, { onDelete: "restrict" }),
  role: text("role").$type<"inspired_by" | "adapted_from" | "derived_from">().notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("question_ref_links_unique_idx").on(table.questionId, table.referenceQuestionId, table.role),
  index("question_ref_links_q_idx").on(table.questionId),
  index("question_ref_links_ref_idx").on(table.referenceQuestionId),
  check("question_ref_links_role_check", sql`${table.role} IN ('inspired_by', 'adapted_from', 'derived_from')`),
  check("question_ref_links_no_self_ref_check", sql`${table.questionId} != ${table.referenceQuestionId}`),
 ],
);

export const soalIde = pgTable(
 "soal_ide",
 {
  id: text("id").primaryKey(),
  soalId: text("soal_id").notNull().references(() => soal.id, { onDelete: "cascade" }),
  ideId: text("ide_id").notNull().references(() => ide.id, { onDelete: "restrict" }),
  weight: doublePrecision("weight").notNull(),
  role: text("role").$type<"primary" | "supporting" | "required">().default("supporting").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("soal_ide_unique_idx").on(table.soalId, table.ideId),
  index("soal_ide_ide_idx").on(table.ideId),
  check("soal_ide_weight_check", sql`${table.weight} > 0 AND ${table.weight} <= 1`),
 ],
);

export const soalRelasiIde = pgTable(
 "soal_relasi_ide",
 {
  id: text("id").primaryKey(),
  soalId: text("soal_id").notNull().references(() => soal.id, { onDelete: "cascade" }),
  ideId: text("ide_id").notNull().references(() => ide.id, { onDelete: "restrict" }),
  relationType: text("relation_type").$type<"required" | "prerequisite" | "related">().notNull(),
  rationale: text("rationale"),
  status: text("status").$type<"active" | "withdrawn">().default("active").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("soal_relasi_ide_unique_idx").on(table.soalId, table.ideId, table.relationType),
  index("soal_relasi_ide_ide_idx").on(table.ideId),
  check("soal_relasi_ide_type_check", sql`${table.relationType} IN ('required', 'prerequisite', 'related')`),
 ],
);

export const pembahasanSoal = pgTable(
 "pembahasan_soal",
 {
  id: text("id").primaryKey(),
  soalId: text("soal_id").notNull().references(() => soal.id, { onDelete: "cascade" }),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  content: text("content").notNull(),
  english: jsonb("english").$type<Pick<QuestionEnglish, "explanation">>(),
  status: text("status").$type<"draft" | "in_review" | "published" | "retired">().default("draft").notNull(),
  generationHash: text("generation_hash").notNull(),
  creatorId: text("creator_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  curatorId: text("curator_id").references(() => pengguna.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  uniqueIndex("pembahasan_soal_version_idx").on(table.soalId, table.version),
  check("pembahasan_soal_version_check", sql`${table.version} > 0`),
  check("pembahasan_soal_status_check", sql`${table.status} IN ('draft', 'in_review', 'published', 'retired')`),
 ],
);

export const diktatPembahasan = pgTable(
 "diktat_pembahasan",
 {
  id: text("id").primaryKey(),
  diktatMateriId: text("diktat_materi_id").notNull().references(() => diktatMateri.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  content: text("content").notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status").$type<"draft" | "in_review" | "published" | "retired">().default("draft").notNull(),
  generationHash: text("generation_hash").notNull(),
  creatorId: text("creator_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  curatorId: text("curator_id").references(() => pengguna.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  index("diktat_pembahasan_diktat_idx").on(table.diktatMateriId),
  check("diktat_pembahasan_version_check", sql`${table.version} > 0`),
  check("diktat_pembahasan_status_check", sql`${table.status} IN ('draft', 'in_review', 'published', 'retired')`),
 ],
);

export const itemDiktatPembahasan = pgTable(
 "item_diktat_pembahasan",
 {
  id: text("id").primaryKey(),
  diktatPembahasanId: text("diktat_pembahasan_id").notNull().references(() => diktatPembahasan.id, { onDelete: "cascade" }),
  soalId: text("soal_id").notNull().references(() => soal.id, { onDelete: "restrict" }),
  orderIndex: bigint("order_index", { mode: "number" }).notNull(),
  contentSnapshot: jsonb("content_snapshot").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("item_diktat_pembahasan_order_idx").on(table.diktatPembahasanId, table.orderIndex),
  uniqueIndex("item_diktat_pembahasan_soal_idx").on(table.diktatPembahasanId, table.soalId),
  check("item_diktat_pembahasan_order_check", sql`${table.orderIndex} >= 0`),
 ],
);

export const soalItbReferensi = pgTable(
 "soal_itb_referensi",
 {
  id: text("id").primaryKey(),
  soalId: text("soal_id").references(() => soal.id, { onDelete: "set null" }),
  sourceLabel: text("source_label").notNull(),
  authoringVisibility: text("authoring_visibility").$type<"allowed" | "holdout">().notNull(),
  contentSnapshot: jsonb("content_snapshot").$type<Record<string, unknown>>().notNull(),
  checksum: text("checksum").notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("soal_itb_referensi_checksum_idx").on(table.checksum),
  index("soal_itb_referensi_visibility_idx").on(table.authoringVisibility),
  check("soal_itb_referensi_visibility_check", sql`${table.authoringVisibility} IN ('allowed', 'holdout')`),
  check("soal_itb_referensi_version_check", sql`${table.version} > 0`),
 ],
);

export const benchmarkSoal = pgTable(
 "benchmark_soal",
 {
  id: text("id").primaryKey(),
  soalItbReferensiId: text("soal_itb_referensi_id").references(() => soalItbReferensi.id, { onDelete: "set null" }),
  datasetKey: text("dataset_key").notNull(),
  authoringVisibility: text("authoring_visibility").$type<"allowed" | "holdout">().notNull(),
  questionSnapshot: jsonb("question_snapshot").$type<Record<string, unknown>>().notNull(),
  answerSnapshot: jsonb("answer_snapshot").$type<Record<string, unknown>>().notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  checksum: text("checksum").notNull(),
  status: text("status").$type<"active" | "retired">().default("active").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("benchmark_soal_checksum_idx").on(table.checksum),
  index("benchmark_soal_dataset_idx").on(table.datasetKey),
  check("benchmark_soal_visibility_check", sql`${table.authoringVisibility} IN ('allowed', 'holdout')`),
  check("benchmark_soal_version_check", sql`${table.version} > 0`),
 ],
);

export const setFlashcard = pgTable(
 "set_flashcard",
 {
  id: text("id").primaryKey(),
  mataKuliahId: text("mata_kuliah_id").notNull().references(() => mataKuliah.id, { onDelete: "restrict" }),
  babId: text("bab_id").references(() => bab.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title">>(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status").$type<"draft" | "in_review" | "published" | "retired">().default("draft").notNull(),
  generationHash: text("generation_hash").notNull(),
  creatorId: text("creator_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  curatorId: text("curator_id").references(() => pengguna.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  index("set_flashcard_course_idx").on(table.mataKuliahId),
  index("set_flashcard_chapter_idx").on(table.babId),
  index("set_flashcard_status_version_idx").on(table.status, table.version),
  check("set_flashcard_version_check", sql`${table.version} > 0`),
  check("set_flashcard_status_check", sql`${table.status} IN ('draft', 'in_review', 'published', 'retired')`),
 ],
);

export const flashcard = pgTable(
 "flashcard",
 {
  id: text("id").primaryKey(),
  setFlashcardId: text("set_flashcard_id").notNull().references(() => setFlashcard.id, { onDelete: "cascade" }),
  front: text("front").notNull(),
  translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"front" | "back" | "explanation">>(),
  back: text("back").notNull(),
  explanation: text("explanation"),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status").$type<"draft" | "published" | "retired">().default("draft").notNull(),
  generationHash: text("generation_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  index("flashcard_set_idx").on(table.setFlashcardId),
  index("flashcard_status_version_idx").on(table.status, table.version),
  check("flashcard_version_check", sql`${table.version} > 0`),
 ],
);

export const flashcardIde = pgTable(
 "flashcard_ide",
 {
  id: text("id").primaryKey(),
  flashcardId: text("flashcard_id").notNull().references(() => flashcard.id, { onDelete: "cascade" }),
  ideId: text("ide_id").notNull().references(() => ide.id, { onDelete: "restrict" }),
  weight: doublePrecision("weight").default(1).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("flashcard_ide_unique_idx").on(table.flashcardId, table.ideId),
  index("flashcard_ide_ide_idx").on(table.ideId),
  check("flashcard_ide_weight_check", sql`${table.weight} > 0 AND ${table.weight} <= 1`),
 ],
);

export const kemajuanFlashcardMurid = pgTable(
 "kemajuan_flashcard_murid",
 {
  id: text("id").primaryKey(),
  penggunaId: text("pengguna_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  flashcardId: text("flashcard_id").notNull().references(() => flashcard.id, { onDelete: "restrict" }),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  intervalDays: doublePrecision("interval_days").default(0).notNull(),
  easeFactor: doublePrecision("ease_factor").default(2.5).notNull(),
  repetitions: bigint("repetitions", { mode: "number" }).default(0).notNull(),
  lapses: bigint("lapses", { mode: "number" }).default(0).notNull(),
  lastReviewedAt: timestamp("last_reviewed_at", { withTimezone: true }),
  status: text("status").$type<"active" | "suspended" | "completed">().default("active").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  uniqueIndex("kemajuan_flashcard_murid_unique_idx").on(table.penggunaId, table.flashcardId),
  index("kemajuan_flashcard_murid_due_idx").on(table.penggunaId, table.dueAt),
  check("kemajuan_flashcard_murid_interval_check", sql`${table.intervalDays} >= 0`),
  check("kemajuan_flashcard_murid_ease_check", sql`${table.easeFactor} > 0`),
 ],
);

export const reviewFlashcard = pgTable(
 "review_flashcard",
 {
  id: text("id").primaryKey(),
  kemajuanFlashcardMuridId: text("kemajuan_flashcard_murid_id").notNull().references(() => kemajuanFlashcardMurid.id, { onDelete: "restrict" }),
  grade: bigint("grade", { mode: "number" }).notNull(),
  responseMs: bigint("response_ms", { mode: "number" }),
  previousDueAt: timestamp("previous_due_at", { withTimezone: true }).notNull(),
  nextDueAt: timestamp("next_due_at", { withTimezone: true }).notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  index("review_flashcard_progress_idx").on(table.kemajuanFlashcardMuridId, table.reviewedAt),
  check("review_flashcard_grade_check", sql`${table.grade} >= 0 AND ${table.grade} <= 5`),
  check("review_flashcard_response_check", sql`${table.responseMs} IS NULL OR ${table.responseMs} >= 0`),
 ],
);

export const blueprintAsesmen = pgTable(
 "blueprint_asesmen",
 {
  id: text("id").primaryKey(),
  mataKuliahId: text("mata_kuliah_id").notNull().references(() => mataKuliah.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  titleEn: text("title_en"),
  assessmentType: text("assessment_type").$type<"quiz" | "tryout">().notNull(),
  blueprint: jsonb("blueprint").$type<Record<string, unknown>>().notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status").$type<"draft" | "approved" | "retired">().default("draft").notNull(),
  generationHash: text("generation_hash").notNull(),
  creatorId: text("creator_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  curatorId: text("curator_id").references(() => pengguna.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  index("blueprint_asesmen_course_idx").on(table.mataKuliahId),
  index("blueprint_asesmen_status_version_idx").on(table.status, table.version),
  check("blueprint_asesmen_version_check", sql`${table.version} > 0`),
  check("blueprint_asesmen_type_check", sql`${table.assessmentType} IN ('quiz', 'tryout')`),
 ],
);

export const asesmen = pgTable(
 "asesmen",
 {
  id: text("id").primaryKey(),
  blueprintAsesmenId: text("blueprint_asesmen_id").notNull().references(() => blueprintAsesmen.id, { onDelete: "restrict" }),
  mataKuliahId: text("mata_kuliah_id").notNull().references(() => mataKuliah.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  titleEn: text("title_en"),
  assessmentType: text("assessment_type").$type<"quiz" | "tryout">().notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  status: text("status").$type<"draft" | "published" | "ended" | "retired">().default("draft").notNull(),
  generationHash: text("generation_hash").notNull(),
  creatorId: text("creator_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  curatorId: text("curator_id").references(() => pengguna.id, { onDelete: "set null" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  index("asesmen_course_idx").on(table.mataKuliahId),
  index("asesmen_status_version_idx").on(table.status, table.version),
  check("asesmen_version_check", sql`${table.version} > 0`),
  check("asesmen_type_check", sql`${table.assessmentType} IN ('quiz', 'tryout')`),
 ],
);

export const cakupanAsesmen = pgTable(
 "cakupan_asesmen",
 {
  id: text("id").primaryKey(),
  asesmenId: text("asesmen_id").notNull().references(() => asesmen.id, { onDelete: "cascade" }),
  babId: text("bab_id").notNull().references(() => bab.id, { onDelete: "restrict" }),
  orderIndex: bigint("order_index", { mode: "number" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("cakupan_asesmen_chapter_idx").on(table.asesmenId, table.babId),
  uniqueIndex("cakupan_asesmen_order_idx").on(table.asesmenId, table.orderIndex),
  check("cakupan_asesmen_order_check", sql`${table.orderIndex} >= 0`),
 ],
);

export const itemAsesmen = pgTable(
 "item_asesmen",
 {
  id: text("id").primaryKey(),
  asesmenId: text("asesmen_id").notNull().references(() => asesmen.id, { onDelete: "cascade" }),
  soalId: text("soal_id").notNull().references(() => soal.id, { onDelete: "restrict" }),
  orderIndex: bigint("order_index", { mode: "number" }).notNull(),
  renderedQuestionSnapshot: jsonb("rendered_question_snapshot").$type<Record<string, unknown>>().notNull(),
  optionOrderSnapshot: jsonb("option_order_snapshot").$type<string[]>().notNull(),
  gradingPolicySnapshot: jsonb("grading_policy_snapshot").$type<Record<string, unknown>>().notNull(),
  contentVersion: bigint("content_version", { mode: "number" }).notNull(),
  generationHash: text("generation_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("item_asesmen_order_idx").on(table.asesmenId, table.orderIndex),
  uniqueIndex("item_asesmen_soal_idx").on(table.asesmenId, table.soalId),
  check("item_asesmen_order_check", sql`${table.orderIndex} >= 0`),
  check("item_asesmen_content_version_check", sql`${table.contentVersion} > 0`),
 ],
);

export const percobaanAsesmen = pgTable(
 "percobaan_asesmen",
 {
  id: text("id").primaryKey(),
  asesmenId: text("asesmen_id").notNull().references(() => asesmen.id, { onDelete: "restrict" }),
  penggunaId: text("pengguna_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  status: text("status").$type<"in_progress" | "submitted" | "graded" | "cancelled">().default("in_progress").notNull(),
  renderedQuestionSnapshot: jsonb("rendered_question_snapshot").$type<Record<string, unknown>>().notNull(),
  optionOrderSnapshot: jsonb("option_order_snapshot").$type<Record<string, unknown>>().notNull(),
  gradingPolicySnapshot: jsonb("grading_policy_snapshot").$type<Record<string, unknown>>().notNull(),
  contentVersion: bigint("content_version", { mode: "number" }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  index("percobaan_asesmen_murid_idx").on(table.penggunaId, table.createdAt),
  index("percobaan_asesmen_assessment_idx").on(table.asesmenId, table.status),
  check("percobaan_asesmen_content_version_check", sql`${table.contentVersion} > 0`),
 ],
);

export const jawabanMurid = pgTable(
 "jawaban_murid",
 {
  id: text("id").primaryKey(),
  percobaanAsesmenId: text("percobaan_asesmen_id").notNull().references(() => percobaanAsesmen.id, { onDelete: "restrict" }),
  itemAsesmenId: text("item_asesmen_id").notNull().references(() => itemAsesmen.id, { onDelete: "restrict" }),
  renderedQuestionSnapshot: jsonb("rendered_question_snapshot").$type<Record<string, unknown>>().notNull(),
  optionOrderSnapshot: jsonb("option_order_snapshot").$type<string[]>().notNull(),
  responseSnapshot: jsonb("response_snapshot").$type<Record<string, unknown>>().notNull(),
  gradingPolicySnapshot: jsonb("grading_policy_snapshot").$type<Record<string, unknown>>().notNull(),
  contentVersion: bigint("content_version", { mode: "number" }).notNull(),
  score: doublePrecision("score"),
  status: text("status").$type<"ungraded" | "correct" | "incorrect" | "partial" | "needs_review">().default("ungraded").notNull(),
  reviewerId: text("reviewer_id").references(() => pengguna.id, { onDelete: "set null" }),
  reviewNotes: text("review_notes"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  reviewRevision: bigint("review_revision", { mode: "number" }).default(0).notNull(),
  answeredAt: timestamp("answered_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("jawaban_murid_attempt_item_idx").on(table.percobaanAsesmenId, table.itemAsesmenId),
  index("jawaban_murid_status_idx").on(table.status),
  check("jawaban_murid_content_version_check", sql`${table.contentVersion} > 0`),
 ],
);

export const buktiIdeJawaban = pgTable(
 "bukti_ide_jawaban",
 {
  id: text("id").primaryKey(),
  jawabanMuridId: text("jawaban_murid_id").notNull().references(() => jawabanMurid.id, { onDelete: "restrict" }),
  ideId: text("ide_id").notNull().references(() => ide.id, { onDelete: "restrict" }),
  scoreContribution: doublePrecision("score_contribution").notNull(),
  weight: doublePrecision("weight").notNull(),
  confidence: bigint("confidence", { mode: "number" }).notNull(),
  evidenceSource: text("evidence_source").notNull(),
  rubricVersion: text("rubric_version").notNull(),
  derivationStatus: text("derivation_status").$type<"deterministic" | "reviewed" | "ambiguous" | "rejected">().notNull(),
  ambiguous: boolean("ambiguous").default(false).notNull(),
  affectsMastery: boolean("affects_mastery").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("bukti_ide_jawaban_unique_idx").on(table.jawabanMuridId, table.ideId),
  index("bukti_ide_jawaban_ide_idx").on(table.ideId),
   check("bukti_ide_jawaban_weight_check", sql`${table.weight} > 0 AND ${table.weight} <= 1`),
   check("bukti_ide_jawaban_confidence_check", sql`${table.confidence} >= 0 AND ${table.confidence} <= 100`),
   check("bukti_ide_jawaban_ambiguous_mastery_check", sql`NOT (${table.ambiguous} AND ${table.affectsMastery})`),
 ],
);

export const buktiPembelajaran = pgTable(
 "bukti_pembelajaran",
 {
  id: text("id").primaryKey(),
  penggunaId: text("pengguna_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  ideId: text("ide_id").notNull().references(() => ide.id, { onDelete: "restrict" }),
  evidenceSource: text("evidence_source").notNull(),
  sourceId: text("source_id").notNull(),
  scoreContribution: doublePrecision("score_contribution").notNull(),
  confidence: bigint("confidence", { mode: "number" }).notNull(),
  rubricVersion: text("rubric_version").notNull(),
  derivationStatus: text("derivation_status").$type<"deterministic" | "reviewed" | "ambiguous" | "rejected">().notNull(),
  ambiguous: boolean("ambiguous").default(false).notNull(),
  affectsMastery: boolean("affects_mastery").default(false).notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  index("bukti_pembelajaran_murid_ide_idx").on(table.penggunaId, table.ideId),
   index("bukti_pembelajaran_source_idx").on(table.evidenceSource, table.sourceId),
   uniqueIndex("bukti_pembelajaran_idempotency_idx").on(table.evidenceSource, table.sourceId, table.ideId, table.rubricVersion),
   check("bukti_pembelajaran_confidence_check", sql`${table.confidence} >= 0 AND ${table.confidence} <= 100`),
   check("bukti_pembelajaran_ambiguous_mastery_check", sql`NOT (${table.ambiguous} AND ${table.affectsMastery})`),
 ],
);

export const pemahamanIde = pgTable(
 "pemahaman_ide",
 {
  id: text("id").primaryKey(),
  penggunaId: text("pengguna_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  ideId: text("ide_id").notNull().references(() => ide.id, { onDelete: "restrict" }),
  skor: bigint("skor", { mode: "number" }).notNull(),
  keyakinan: bigint("keyakinan", { mode: "number" }).notNull(),
  evidenceCount: bigint("evidence_count", { mode: "number" }).default(0).notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  algorithmVersion: text("algorithm_version").default("per-idea.v1").notNull(),
  inputWatermark: text("input_watermark").default("").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("pemahaman_ide_murid_ide_idx").on(table.penggunaId, table.ideId),
  index("pemahaman_ide_ide_idx").on(table.ideId),
  check("pemahaman_ide_score_check", sql`${table.skor} >= 0 AND ${table.skor} <= 100`),
  check("pemahaman_ide_confidence_check", sql`${table.keyakinan} >= 0 AND ${table.keyakinan} <= 100`),
  check("pemahaman_ide_evidence_check", sql`${table.evidenceCount} >= 0`),
  check("pemahaman_ide_version_check", sql`${table.version} > 0`),
 ],
);

export const perubahanPemahaman = pgTable(
 "perubahan_pemahaman",
 {
  id: text("id").primaryKey(),
  pemahamanIdeId: text("pemahaman_ide_id").notNull().references(() => pemahamanIde.id, { onDelete: "restrict" }),
  evidenceId: text("evidence_id").references(() => buktiPembelajaran.id, { onDelete: "set null" }),
  previousScore: bigint("previous_score", { mode: "number" }).notNull(),
  nextScore: bigint("next_score", { mode: "number" }).notNull(),
  previousConfidence: bigint("previous_confidence", { mode: "number" }).notNull(),
  nextConfidence: bigint("next_confidence", { mode: "number" }).notNull(),
  reason: text("reason").notNull(),
  evidenceIds: jsonb("evidence_ids").$type<string[]>().default([]).notNull(),
  algorithmVersion: text("algorithm_version").default("per-idea.v1").notNull(),
  inputWatermark: text("input_watermark").default("").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  index("perubahan_pemahaman_ide_idx").on(table.pemahamanIdeId, table.createdAt),
  check("perubahan_pemahaman_score_check", sql`${table.previousScore} >= 0 AND ${table.previousScore} <= 100 AND ${table.nextScore} >= 0 AND ${table.nextScore} <= 100`),
  check("perubahan_pemahaman_confidence_check", sql`${table.previousConfidence} >= 0 AND ${table.previousConfidence} <= 100 AND ${table.nextConfidence} >= 0 AND ${table.nextConfidence} <= 100`),
 ],
);

export const rekomendasiFlashcard = pgTable(
 "rekomendasi_flashcard",
 {
  id: text("id").primaryKey(),
  penggunaId: text("pengguna_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  flashcardId: text("flashcard_id").notNull().references(() => flashcard.id, { onDelete: "restrict" }),
  ideId: text("ide_id").notNull().references(() => ide.id, { onDelete: "restrict" }),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  reason: text("reason").notNull(),
  status: text("status").$type<"pending" | "accepted" | "dismissed" | "completed">().default("pending").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("rekomendasi_flashcard_unique_idx").on(table.penggunaId, table.flashcardId, table.dueAt),
  index("rekomendasi_flashcard_due_idx").on(table.penggunaId, table.dueAt),
 ],
);

export const imporBundle = pgTable(
 "impor_bundle",
 {
 id: text("id").primaryKey(),
 insertionOrder: bigint("insertion_order", { mode: "number" }).generatedByDefaultAsIdentity().notNull(),
 bundleId: text("bundle_id").notNull(),
 checksum: text("checksum").notNull(),
 bundleType: text("bundle_type").$type<"source" | "idea" | "product" | "assessment" | "mixed">().notNull(),
 courseId: text("course_id").references(() => courses.id, { onDelete: "restrict" }),
 sourceUriOrKey: text("source_uri_or_key").notNull(),
 version: bigint("version", { mode: "number" }).default(1).notNull(),
 status: text("status").$type<"received" | "validated" | "rejected" | "approved" | "draft" | "published" | "withdrawn" | "discarding">().default("received").notNull(),
 validationReport: jsonb("validation_report").$type<Record<string, unknown>>().$defaultFn(() => ({})).notNull(),
  requestedBy: text("requested_by").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  uniqueIndex("impor_bundle_identity_idx").on(table.bundleId, table.checksum),
  index("impor_bundle_status_idx").on(table.status),
  check("impor_bundle_version_check", sql`${table.version} > 0`),
 ],
);

export const itemImporBundle = pgTable(
 "item_impor_bundle",
 {
  id: text("id").primaryKey(),
  imporBundleId: text("impor_bundle_id").notNull().references(() => imporBundle.id, { onDelete: "cascade" }),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  entityVersion: bigint("entity_version", { mode: "number" }).notNull(),
  entityHash: text("entity_hash").notNull(),
  status: text("status").$type<"pending" | "validated" | "rejected" | "draft" | "published" | "withdrawn">().default("pending").notNull(),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("item_impor_bundle_entity_idx").on(table.imporBundleId, table.entityType, table.entityId, table.entityVersion),
  index("item_impor_bundle_status_idx").on(table.status),
  check("item_impor_bundle_version_check", sql`${table.entityVersion} > 0`),
 ],
);

export const reviewBundle = pgTable(
 "review_bundle",
 {
  id: text("id").primaryKey(),
  imporBundleId: text("impor_bundle_id").notNull().references(() => imporBundle.id, { onDelete: "restrict" }),
  reviewerId: text("reviewer_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  status: text("status").$type<"pending" | "approved" | "rejected">().default("pending").notNull(),
  notes: text("notes"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("review_bundle_reviewer_idx").on(table.imporBundleId, table.reviewerId),
  index("review_bundle_status_idx").on(table.status),
 ],
);

export const reviewItemBundle = pgTable(
 "review_item_bundle",
 {
  id: text("id").primaryKey(),
  imporBundleId: text("impor_bundle_id").notNull().references(() => imporBundle.id, { onDelete: "cascade" }),
  reviewerId: text("reviewer_id").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  productId: text("product_id"),
  blockId: text("block_id"),
  targetType: text("target_type").$type<"idea" | "article_section" | "article_block">().default("article_block").notNull(),
  targetId: text("target_id"),
  status: text("status").$type<"pending" | "approved" | "changes_requested">().default("pending").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  unique("review_item_bundle_target_scoped_unique").on(table.imporBundleId, table.reviewerId, table.targetType, table.targetId, table.productId).nullsNotDistinct(),
  index("review_item_bundle_import_idx").on(table.imporBundleId),
  index("review_item_bundle_status_idx").on(table.status),
  check("review_item_bundle_target_type_check", sql`${table.targetType} IN ('idea', 'article_section', 'article_block')`),
 ],
);

export const publikasiBundle = pgTable(
 "publikasi_bundle",
 {
  id: text("id").primaryKey(),
  imporBundleId: text("impor_bundle_id").notNull().references(() => imporBundle.id, { onDelete: "restrict" }),
  approvedReviewId: text("approved_review_id").notNull().references(() => reviewBundle.id, { onDelete: "restrict" }),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  publicationHash: text("publication_hash").notNull(),
  status: text("status").$type<"pending" | "published" | "withdrawn">().default("pending").notNull(),
  publishedBy: text("published_by").notNull().references(() => pengguna.id, { onDelete: "restrict" }),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  uniqueIndex("publikasi_bundle_version_idx").on(table.imporBundleId, table.version),
  index("publikasi_bundle_status_idx").on(table.status),
  check("publikasi_bundle_version_check", sql`${table.version} > 0`),
 ],
);

/** Reviewed standalone worked examples, kept outside Article and assessment storage. */
export const solutionCollections = pgTable("solution_collections", {
  id: text("id").primaryKey(),
  productId: text("product_id").notNull(),
  version: bigint("version", { mode: "number" }).notNull(),
  courseId: text("course_id").notNull().references(() => mataKuliah.id, { onDelete: "restrict" }),
  chapterId: text("chapter_id").notNull().references(() => bab.id, { onDelete: "restrict" }),
  importId: text("import_id").references(() => imporBundle.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title">>(),
  content: jsonb("content").$type<unknown>().notNull(),
  trace: jsonb("trace").$type<unknown>().notNull(),
  generationHash: text("generation_hash").notNull(),
  status: text("status").$type<"draft" | "published" | "withdrawn">().notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  uniqueIndex("solution_collections_product_version_idx").on(table.productId, table.version),
  uniqueIndex("solution_collections_one_published_idx").on(table.productId).where(sql`${table.status} = 'published'`),
  uniqueIndex("solution_collections_import_idx").on(table.importId),
  index("solution_collections_course_chapter_status_idx").on(table.courseId, table.chapterId, table.status),
  check("solution_collections_version_check", sql`${table.version} > 0`),
  check("solution_collections_status_check", sql`${table.status} IN ('draft', 'published', 'withdrawn')`),
]);

export const reviewPedagogiBundle = pgTable(
  "review_pedagogi_bundle",
  {
    id: text("id").primaryKey(),
    imporBundleId: text("impor_bundle_id")
      .notNull()
      .references(() => imporBundle.id, { onDelete: "cascade" }),
    reviewerId: text("reviewer_id")
      .notNull()
      .references(() => pengguna.id, { onDelete: "restrict" }),
    contentFingerprint: text("content_fingerprint").notNull(),
    policyVersion: text("policy_version").notNull(),
    status: text("status")
      .$type<"pending" | "approved" | "rejected" | "changes_requested">()
      .default("pending")
      .notNull(),
    rubric: jsonb("rubric")
      .$type<Record<string, unknown>>()
      .notNull(),
    exceptions: jsonb("exceptions")
      .$type<Array<Record<string, unknown>>>()
      .default([])
      .notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("review_pedagogi_bundle_decision_idx").on(
      table.imporBundleId,
      table.reviewerId,
      table.contentFingerprint,
      table.policyVersion,
    ),
    index("review_pedagogi_bundle_import_idx").on(table.imporBundleId),
    index("review_pedagogi_bundle_reviewer_idx").on(table.reviewerId),
    index("review_pedagogi_bundle_fingerprint_idx").on(table.contentFingerprint),
    index("review_pedagogi_bundle_status_idx").on(table.status),
    check(
      "review_pedagogi_bundle_status_check",
      sql`${table.status} IN ('pending', 'approved', 'rejected', 'changes_requested')`,
    ),
  ],
);

export const reviewPedagogiBundleRelations = relations(reviewPedagogiBundle, ({ one }) => ({
  imporBundle: one(imporBundle, {
    fields: [reviewPedagogiBundle.imporBundleId],
    references: [imporBundle.id],
  }),
  reviewer: one(pengguna, {
    fields: [reviewPedagogiBundle.reviewerId],
    references: [pengguna.id],
  }),
}));

export const buktiPdfBundle = pgTable(
  "bukti_pdf_bundle",
  {
    id: text("id").primaryKey(),
    imporBundleId: text("impor_bundle_id")
      .notNull()
      .references(() => imporBundle.id, { onDelete: "cascade" }),
    productId: text("product_id").notNull(),
    articleVersion: bigint("article_version", { mode: "number" }).notNull(),
    articleHash: text("article_hash").notNull(),
    diktatHash: text("diktat_hash").notNull(),
    rendererVersion: text("renderer_version").notNull(),
    printProfile: text("print_profile").notNull(),
    storageKey: text("storage_key"),
    pageCount: bigint("page_count", { mode: "number" }),
    status: text("status")
      .$type<"pending" | "ready" | "failed" | "stale">()
      .default("pending")
      .notNull(),
    failureCode: text("failure_code"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("bukti_pdf_bundle_lineage_idx").on(
      table.imporBundleId,
      table.productId,
      table.diktatHash,
      table.printProfile,
    ),
    index("bukti_pdf_bundle_import_idx").on(table.imporBundleId),
    index("bukti_pdf_bundle_product_idx").on(table.productId),
    index("bukti_pdf_bundle_status_idx").on(table.status),
    index("bukti_pdf_bundle_diktat_hash_idx").on(table.diktatHash),
    index("bukti_pdf_bundle_article_hash_idx").on(table.articleHash),
    check(
      "bukti_pdf_bundle_page_count_check",
      sql`${table.pageCount} IS NULL OR (${table.pageCount} >= 1 AND ${table.pageCount} <= CASE WHEN ${table.printProfile} IN ('a4-exam-review-v1', 'a4-exam-review-v1-en') THEN 15 ELSE 4 END)`,
    ),
    check(
      "bukti_pdf_bundle_status_check",
      sql`${table.status} IN ('pending', 'ready', 'failed', 'stale')`,
    ),
    check(
      "bukti_pdf_bundle_article_version_check",
      sql`${table.articleVersion} > 0`,
    ),
  ],
);

export const buktiPdfBundleRelations = relations(buktiPdfBundle, ({ one }) => ({
  imporBundle: one(imporBundle, {
    fields: [buktiPdfBundle.imporBundleId],
    references: [imporBundle.id],
  }),
}));

export const auditMutasi = pgTable(
 "audit_mutasi",
 {
  id: text("id").primaryKey(),
  actorId: text("actor_id").references(() => pengguna.id, { onDelete: "set null" }),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  action: text("action").notNull(),
  beforeSnapshot: jsonb("before_snapshot").$type<Record<string, unknown> | null>(),
  afterSnapshot: jsonb("after_snapshot").$type<Record<string, unknown> | null>(),
  correlationId: text("correlation_id"),
  courseId: text("course_id"),
  outcome: text("outcome").$type<"success" | "rejected" | "failed">(),
  reason: text("reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  index("audit_mutasi_entity_idx").on(table.entityType, table.entityId, table.createdAt),
  index("audit_mutasi_actor_idx").on(table.actorId, table.createdAt),
  index("audit_mutasi_course_outcome_idx").on(table.courseId, table.outcome, table.createdAt),
  check("audit_mutasi_outcome_check", sql`${table.outcome} IS NULL OR ${table.outcome} IN ('success', 'rejected', 'failed')`),
 ],
);

export const alurKonten = pgTable(
 "alur_konten",
 {
  id: text("id").primaryKey(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  courseId: text("course_id").notNull(),
  version: bigint("version", { mode: "number" }).notNull(),
  state: text("state")
   .$type<"uploaded" | "validated" | "staged" | "tutor_review" | "changes_requested" | "admin_review" | "approved" | "published" | "superseded" | "withdrawn">()
   .notNull(),
  contentHash: text("content_hash").notNull(),
  assignedTutorId: text("assigned_tutor_id").references(() => pengguna.id, { onDelete: "set null" }),
  lastRequestId: text("last_request_id").notNull(),
  lastReason: text("last_reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  uniqueIndex("alur_konten_entity_version_idx").on(table.entityType, table.entityId, table.version),
  index("alur_konten_course_state_idx").on(table.courseId, table.state),
  check("alur_konten_version_check", sql`${table.version} > 0`),
  check("alur_konten_state_check", sql`${table.state} IN ('uploaded', 'validated', 'staged', 'tutor_review', 'changes_requested', 'admin_review', 'approved', 'published', 'superseded', 'withdrawn')`),
 ],
);

// 4. knowledge_objects
export const knowledgeObjects = pgTable(
 "knowledge_objects",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 mtdId: text("mtd_id")
 .notNull()
 .references(() => masterTeachingDocuments.id, { onDelete: "cascade" }),
 chapterId: text("chapter_id")
 .notNull()
 .references(() => chapters.id, { onDelete: "cascade" }),
 conceptId: text("concept_id")
 .notNull()
 .references(() => concepts.id, { onDelete: "cascade" }),
 learningOrder: bigint("learning_order", { mode: "number" }).notNull(),
 title: text("title").notNull(),
 conceptName: text("concept_name").notNull(),
 content: text("content").notNull(), // Markdown + LaTeX
 type: text("type").$type<"definition" | "formula" | "example" | "misconception" | "exercise" | "summary" | "objective" | "concept_overview">().notNull(),
 difficulty: text("difficulty").$type<"easy" | "medium" | "hard">().default("medium").notNull(),
 bloomLevel: text("bloom_level").$type<"remember" | "understand" | "apply" | "analyze" | "evaluate" | "create">().notNull(),
 tags: jsonb("tags").$defaultFn(() => []).notNull(),
 importance: text("importance").$type<"high" | "medium" | "low">().default("medium").notNull(),
 metadata: jsonb("metadata").$defaultFn(() => ({})).notNull(),
 pineconeVectorId: text("pinecone_vector_id"), // Nullable until vector sync succeeds
 status: text("status").$type<"active" | "retired" | "superseded" | "needs_review">().default("active").notNull(),
 stableKey: text("stable_key"),
 semanticHash: text("semantic_hash"),
 version: bigint("version", { mode: "number" }).default(1).notNull(),
 knowledgeKind: text("knowledge_kind").$type<"definition" | "principle" | "formula" | "procedure" | "example" | "constraint" | "misconception" | "other">().default("other").notNull(),
 instructionalRole: text("instructional_role").$type<"core" | "prerequisite" | "enrichment" | "assessment_support" | "reference">().default("core").notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 index("idx_ko_course").on(table.courseId),
 index("idx_ko_chapter").on(table.chapterId),
 index("idx_ko_concept").on(table.conceptId),
 index("idx_ko_status").on(table.status),
 index("idx_ko_stable_key").on(table.stableKey),
 ]
);

// 4b. extraction_runs
export const extractionRuns = pgTable(
 "extraction_runs",
 {
 id: text("id").primaryKey(),
 mtdId: text("mtd_id")
 .notNull()
 .references(() => masterTeachingDocuments.id, { onDelete: "cascade" }),
 chapterId: text("chapter_id")
 .notNull()
 .references(() => chapters.id, { onDelete: "cascade" }),
 state: text("state").$type<"staged" | "accepted" | "needs_review" | "failed" | "superseded">().default("staged").notNull(),
 createdBy: text("created_by"),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 index("idx_extraction_runs_chapter").on(table.chapterId),
 index("idx_extraction_runs_state").on(table.state),
 ]
);

// 4c. knowledge_object_sources
export const knowledgeObjectSources = pgTable(
 "knowledge_object_sources",
 {
 id: text("id").primaryKey(),
 koId: text("ko_id")
 .notNull()
 .references(() => knowledgeObjects.id, { onDelete: "cascade" }),
 sourceDocumentId: text("source_document_id").notNull(),
 sourceVersion: text("source_version").default("1.0").notNull(),
 chapterId: text("chapter_id").notNull(),
 startOffset: bigint("start_offset", { mode: "number" }).notNull(),
 endOffset: bigint("end_offset", { mode: "number" }).notNull(),
 sourceHash: text("source_hash").notNull(),
 excerptHash: text("excerpt_hash").notNull(),
 extractionRunId: text("extraction_run_id").references(() => extractionRuns.id, { onDelete: "set null" }),
 supportRole: text("support_role").$type<"core" | "prerequisite" | "enrichment" | "assessment_support" | "reference">().default("core").notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("idx_ko_sources_ko").on(table.koId),
 index("idx_ko_sources_doc_chapter").on(table.sourceDocumentId, table.chapterId),
 ]
);

// 4d. learning_objectives
export const learningObjectives = pgTable(
 "learning_objectives",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 chapterId: text("chapter_id")
 .notNull()
 .references(() => chapters.id, { onDelete: "cascade" }),
 objectiveText: text("objective_text").notNull(),
 bloomLevel: text("bloom_level").$type<"remember" | "understand" | "apply" | "analyze" | "evaluate" | "create">().notNull(),
 evidenceSourceIds: jsonb("evidence_source_ids").$defaultFn(() => []).notNull(),
 relatedKoIds: jsonb("related_ko_ids").$defaultFn(() => []).notNull(),
 status: text("status").$type<"active" | "superseded">().default("active").notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 index("idx_learning_objectives_chapter").on(table.chapterId),
 ]
);

// 5. website_materials (Single Material per Chapter, M:N links removed)
export const websiteMaterials = pgTable(
 "website_materials",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 chapterId: text("chapter_id")
 .notNull()
 .references(() => chapters.id, { onDelete: "cascade" }),
 sourceMtdId: text("source_mtd_id")
 .notNull()
 .references(() => masterTeachingDocuments.id, { onDelete: "cascade" }),
 sourceMtdVersion: bigint("source_mtd_version", { mode: "number" }).notNull(),
 isStale: boolean("is_stale").default(false).notNull(),
 generationHash: text("generation_hash").notNull(),
 title: text("title").notNull(),
 translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title" | "contentMarkdown">>(),
 slug: text("slug").notNull(),
 canonicalMarkdown: text("canonical_markdown").notNull(), // Markdown = editable
 structuredContent: jsonb("structured_content").notNull(), // AST = executable
 /** EIF E3: normalized term -> concept index, built at publish for the interactive material popover. */
 termIndex: jsonb("term_index")
 .$type<Array<{ term: string; conceptId: string; conceptName: string }>>(),
 contentVersion: bigint("content_version", { mode: "number" }).default(1).notNull(),
 status: text("status").default("draft").notNull(),
 coverageStatus: text("coverage_status")
    .$type<"not_verified" | "fully_covered" | "partially_covered" | "coverage_failed">()
    .default("not_verified")
    .notNull(),
  coverageReport: jsonb("coverage_report")
    .$type<{
      totalKOs: number;
      mappedKOs: number;
      missingKOs: Array<{ id: string; title: string; type: string }>;
      formulaFailures: Array<{ koId: string; expected: string; actual: string; reason: string }>;
      issues: string[];
      verifiedAt: string;
    }>()
    .$defaultFn(() => ({
      totalKOs: 0,
      mappedKOs: 0,
      missingKOs: [],
      formulaFailures: [],
      issues: [],
      verifiedAt: ""
    }))
    .notNull(),
 thumbnailUrl: text("thumbnail_url"),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 index("idx_web_mat_stale").on(table.isStale),
 index("idx_web_mat_chapter").on(table.chapterId),
 ]
);

// 5b. website_material_versions
export const websiteMaterialVersions = pgTable(
 "website_material_versions",
 {
 id: text("id").primaryKey(),
 materialId: text("material_id")
 .notNull()
 .references(() => websiteMaterials.id, { onDelete: "cascade" }),
 versionNumber: bigint("version_number", { mode: "number" }).notNull(),
 canonicalMarkdown: text("canonical_markdown").notNull(),
 structuredContent: jsonb("structured_content").notNull(),
 authorId: text("author_id")
 .references(() => user.id, { onDelete: "set null" }),
 changeSummary: text("change_summary"),
 isAiGenerated: boolean("is_ai_generated").default(false).notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("idx_web_mat_ver_mat").on(table.materialId),
 ]
);

// 6. vector_sync_queue (Transactional Outbox)
export const vectorSyncQueue = pgTable(
 "vector_sync_queue",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 koId: text("ko_id")
 .references(() => knowledgeObjects.id, { onDelete: "set null" }),
 action: text("action").$type<"upsert" | "delete">().notNull(),
 namespace: text("namespace").default("learning").notNull(),
 payload: jsonb("payload").notNull(),
 status: text("status").$type<"pending" | "processing" | "completed" | "failed">().default("pending").notNull(),
 attempts: bigint("attempts", { mode: "number" }).default(0).notNull(),
 lastError: text("last_error"),
 leaseId: text("lease_id"),
 leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 index("idx_vector_sync_status").on(table.status),
 index("idx_vector_sync_lease").on(table.leaseExpiresAt),
 ]
);

// 7. flashcard_sets
export const flashcardSets = pgTable(
 "flashcard_sets",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 chapterId: text("chapter_id")
 .notNull()
 .references(() => chapters.id, { onDelete: "cascade" }),
 sourceMtdId: text("source_mtd_id")
 .notNull()
 .references(() => masterTeachingDocuments.id, { onDelete: "cascade" }),
 sourceMtdVersion: bigint("source_mtd_version", { mode: "number" }).notNull(),
 isStale: boolean("is_stale").default(false).notNull(),
 generationHash: text("generation_hash").notNull(),
 title: text("title").notNull(),
 translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title">>(),
 status: text("status").default("draft").notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
  index("flashcard_sets_course_status_idx").on(table.courseId, table.status),
  index("flashcard_sets_chapter_idx").on(table.chapterId),
 ]
);

// 8. flashcards
export const flashcards = pgTable(
 "flashcards",
 {
 id: text("id").primaryKey(),
 setId: text("set_id")
 .notNull()
 .references(() => flashcardSets.id, { onDelete: "cascade" }),
 koId: text("ko_id")
 .references(() => knowledgeObjects.id, { onDelete: "set null" }),
 front: text("front").notNull(),
 translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"front" | "back" | "explanation">>(),
 back: text("back").notNull(),
 explanation: text("explanation"),
 status: text("status").$type<"active" | "retired">().default("active").notNull(),
 metadata: jsonb("metadata").$defaultFn(() => ({})).notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
  index("flashcards_set_status_idx").on(table.setId, table.status),
  index("flashcards_ko_idx").on(table.koId),
 ]
);

// 9. student_flashcard_progress
export const studentFlashcardProgress = pgTable(
 "student_flashcard_progress",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 flashcardId: text("flashcard_id")
 .notNull()
 .references(() => flashcards.id, { onDelete: "cascade" }),
 easeFactor: doublePrecision("ease_factor").default(2.5).notNull(),
 intervalDays: bigint("interval_days", { mode: "number" }).default(0).notNull(),
 repetitions: bigint("repetitions", { mode: "number" }).default(0).notNull(),
 lapses: bigint("lapses", { mode: "number" }).default(0).notNull(),
 dueDate: timestamp("due_date", { withTimezone: true }).defaultNow().notNull(),
 lastReviewedAt: timestamp("last_reviewed_at", { withTimezone: true }),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 unique("uq_student_flashcard").on(table.studentId, table.flashcardId),
 index("idx_student_fc_due").on(table.studentId, table.dueDate),
 ]
);

// 9.5. flashcard_reviews
export const flashcardReviews = pgTable(
 "flashcard_reviews",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 flashcardId: text("flashcard_id")
 .notNull()
 .references(() => flashcards.id, { onDelete: "cascade" }),
 grade: bigint("grade", { mode: "number" }).notNull(), // 1 = Again, 2 = Hard, 3 = Good, 4 = Easy
 responseTimeMs: bigint("response_time_ms", { mode: "number" }).notNull(),
 reviewedAt: timestamp("reviewed_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("idx_fc_reviews_student").on(table.studentId),
 index("idx_fc_reviews_card").on(table.flashcardId),
 ]
);

// 9.6. student_material_progress
export const studentMaterialProgress = pgTable(
 "student_material_progress",
 {
 id: text("id").primaryKey(),
 studentId: text("student_id")
 .notNull()
 .references(() => user.id, { onDelete: "cascade" }),
 materialId: text("material_id")
 .notNull()
 .references(() => websiteMaterials.id, { onDelete: "cascade" }),
 completionPercent: bigint("completion_percent", { mode: "number" }).default(0).notNull(), // range 0-100
 lastSectionId: text("last_section_id"), // Deprecated: use lastPosition instead
 lastPosition: jsonb("last_position").$type<{
   type: "pdf" | "article";
   page?: number;
   section?: string;
 }>(),
 timeSpentSeconds: bigint("time_spent_seconds", { mode: "number" }).default(0).notNull(), // accumulative
 lastOpenedAt: timestamp("last_opened_at", { withTimezone: true }).defaultNow().notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 },
 (table) => [
 unique("uq_student_material").on(table.studentId, table.materialId),
 index("idx_student_mat_prog").on(table.studentId, table.materialId),
 ]
);

export const kemajuanBacaArtikel = pgTable(
 "kemajuan_baca_artikel",
 {
  id: text("id").primaryKey(),
  penggunaId: text("pengguna_id").notNull().references(() => pengguna.id, { onDelete: "cascade" }),
  artikelId: text("artikel_id").notNull().references(() => artikel.id, { onDelete: "cascade" }),
  artikelVersion: bigint("artikel_version", { mode: "number" }).notNull(),
  bagianArtikelId: text("bagian_artikel_id").notNull().references(() => bagianArtikel.id, { onDelete: "cascade" }),
  maxReadPercent: bigint("max_read_percent", { mode: "number" }).default(0).notNull(),
  timeSpentSeconds: bigint("time_spent_seconds", { mode: "number" }).default(0).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  lastReadAt: timestamp("last_read_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().$onUpdate(() => new Date()).notNull(),
 },
 (table) => [
  uniqueIndex("kemajuan_baca_artikel_unique_idx").on(table.penggunaId, table.artikelId, table.artikelVersion, table.bagianArtikelId),
  index("kemajuan_baca_artikel_resume_idx").on(table.penggunaId, table.artikelId, table.lastReadAt),
  check("kemajuan_baca_artikel_version_check", sql`${table.artikelVersion} > 0`),
  check("kemajuan_baca_artikel_percent_check", sql`${table.maxReadPercent} >= 0 AND ${table.maxReadPercent} <= 100`),
  check("kemajuan_baca_artikel_time_check", sql`${table.timeSpentSeconds} >= 0`),
 ],
);

// 10. diktats
export const diktats = pgTable(
 "diktats",
 {
 id: text("id").primaryKey(),
 courseId: text("course_id")
 .notNull()
 .references(() => courses.id, { onDelete: "cascade" }),
 sourceMtdId: text("source_mtd_id")
 .notNull()
 .references(() => masterTeachingDocuments.id, { onDelete: "cascade" }),
 sourceMtdVersion: bigint("source_mtd_version", { mode: "number" }).notNull(),
 isStale: boolean("is_stale").default(false).notNull(),
 generationHash: text("generation_hash").notNull(),
 title: text("title").notNull(),
 translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title">>(),
 fileUrl: text("file_url"),
 chapterIds: jsonb("chapter_ids").notNull(),
 settings: jsonb("settings").$defaultFn(() => ({})).notNull(),
 status: text("status").default("draft").notNull(), // 'draft', 'generating', 'ready', 'failed'
 downloadCount: bigint("download_count", { mode: "number" }).default(0).notNull(),
 thumbnailUrl: text("thumbnail_url"),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 updatedAt: timestamp("updated_at", { withTimezone: true })
 .defaultNow()
 .$onUpdate(() => new Date())
 .notNull(),
 }
);

// 11. knowledge_relationships

export const knowledgeRelationships = pgTable(
 "knowledge_relationships",
 {
 id: text("id").primaryKey(),
 sourceKoId: text("source_ko_id")
 .notNull()
 .references(() => knowledgeObjects.id, { onDelete: "cascade" }),
 targetKoId: text("target_ko_id")
 .notNull()
 .references(() => knowledgeObjects.id, { onDelete: "cascade" }),
 type: text("type").$type<"prerequisite" | "related" | "extends" | "example_of" | "misconception_of">().notNull(),
 createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
 },
 (table) => [
 index("idx_rel_source").on(table.sourceKoId),
 index("idx_rel_target").on(table.targetKoId),
 index("idx_rel_source_target_type").on(table.sourceKoId, table.targetKoId, table.type),
 ]
);

// 11.4. assessment_sources
export const assessmentSources = pgTable("assessment_sources", {
  id: text("id").primaryKey(),
  courseId: text("course_id")
    .notNull()
    .references(() => courses.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  origin: text("origin").$type<"uploaded" | "generated">().default("uploaded").notNull(),
  category: text("category").$type<"tutorial" | "quiz" | "uts" | "uas" | "tryout" | "homework" | "exercise" | "other">().notNull(),
  assessmentType: text("assessment_type").$type<"uts" | "uas" | "quiz" | "tutorial" | "homework" | "exercise" | "other">(),
  year: bigint("year", { mode: "number" }),
  institution: text("institution"),
  academicYearLabel: text("academic_year_label"),
  term: text("term"),
  canonicalCourseId: text("canonical_course_id").references(() => mataKuliah.id, { onDelete: "set null" }),
  sourceDocumentId: text("source_document_id").references(() => courseMaterials.id, { onDelete: "set null" }),
  solutionDocumentId: text("solution_document_id").references(() => courseMaterials.id, { onDelete: "set null" }),
  status: text("status").$type<"draft" | "in_review" | "published" | "retired">().default("draft").notNull(),
  semester: bigint("semester", { mode: "number" }),
  sourceMarkdown: text("source_markdown").notNull(),
  sourceHash: text("source_hash").notNull(),
  version: bigint("version", { mode: "number" }).default(1).notNull(),
  parserVersion: text("parser_version").default("1.0.0").notNull(),
  ingestionStatus: text("ingestion_status")
    .$type<"pending" | "processing" | "completed" | "failed">()
    .default("pending")
    .notNull(),
  ingestionError: text("ingestion_error"),
  ingestionStartedAt: timestamp("ingestion_started_at", { withTimezone: true }),
  ingestionCompletedAt: timestamp("ingestion_completed_at", { withTimezone: true }),
  originalFilename: text("original_filename"),
  uploadthingKey: text("uploadthing_key"),
  uploadedByUserId: text("uploaded_by_user_id")
    .notNull()
    .references(() => user.id),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  deletedByUserId: text("deleted_by_user_id")
    .references(() => user.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
}, (table) => [
  index("assessment_sources_canonical_course_idx").on(table.canonicalCourseId, table.status),
  index("assessment_sources_document_idx").on(table.sourceDocumentId, table.solutionDocumentId),
]);

// 11.4.5. assessment_source_chapters
export const assessmentSourceChapters = pgTable(
  "assessment_source_chapters",
  {
    id: text("id").primaryKey(),
    assessmentSourceId: text("assessment_source_id")
      .notNull()
      .references(() => assessmentSources.id, { onDelete: "cascade" }),
    chapterId: text("chapter_id")
      .notNull()
      .references(() => chapters.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("idx_asc_source").on(table.assessmentSourceId),
    index("idx_asc_chapter").on(table.chapterId),
  ]
);

// 11.4.8. chapter_aliases
export const chapterAliases = pgTable("chapter_aliases", {
  id: text("id").primaryKey(),
  chapterId: text("chapter_id")
    .notNull()
    .references(() => chapters.id, { onDelete: "cascade" }),
  aliasName: text("alias_name").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

// 11.5. assessment_objects
export const assessmentObjects = pgTable(
  "assessment_objects",
  {
    id: text("id").primaryKey(),
    sourceId: text("source_id")
      .notNull()
      .references(() => assessmentSources.id, { onDelete: "cascade" }),
    questionOrder: bigint("question_order", { mode: "number" }).notNull(),
    sourceQuestionNumber: text("source_question_number"),
    questionType: text("question_type").notNull(),
    difficulty: bigint("difficulty", { mode: "number" }).notNull(),
    applicationLevel: bigint("application_level", { mode: "number" }).notNull(),
    pattern: text("pattern").notNull(),
    reasoningType: text("reasoning_type").notNull(),
    estimatedSteps: bigint("estimated_steps", { mode: "number" }).notNull(),
    questionMarkdown: text("question_markdown").default("").notNull(),
    answerMarkdown: text("answer_markdown"),
    options: jsonb("options").$type<string[]>(),
    canonicalQuestionHash: text("canonical_question_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  }
);

// Join table: Assessment Objects to Concepts (Concept-First Mapping)
export const assessmentObjectConcepts = pgTable(
  "assessment_object_concepts",
  {
    id: text("id").primaryKey(),
    assessmentObjectId: text("assessment_object_id")
      .notNull()
      .references(() => assessmentObjects.id, { onDelete: "cascade" }),
    conceptId: text("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("idx_ao_concepts_ao").on(table.assessmentObjectId),
    index("idx_ao_concepts_concept").on(table.conceptId),
  ]
);

// Join table: Assessment Objects to specific tested KOs
export const assessmentObjectKos = pgTable(
  "assessment_object_kos",
  {
    id: text("id").primaryKey(),
    assessmentObjectId: text("assessment_object_id")
      .notNull()
      .references(() => assessmentObjects.id, { onDelete: "cascade" }),
    koId: text("ko_id")
      .notNull()
      .references(() => knowledgeObjects.id, { onDelete: "cascade" }),
  },
  (table) => [
    index("idx_ao_kos_ao").on(table.assessmentObjectId),
    index("idx_ao_kos_ko").on(table.koId),
  ]
);

// 11.6. assessment_profiles
export const assessmentProfiles = pgTable(
  "assessment_profiles",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .unique()
      .references(() => courses.id, { onDelete: "cascade" }),
    applicationLevel: bigint("application_level", { mode: "number" }).notNull(),
    difficultyDistribution: jsonb("difficulty_distribution")
      .$type<{ easy: number; medium: number; hard: number }>()
      .notNull(),
    commonPatterns: jsonb("common_patterns").$type<string[]>().notNull(),
    topContexts: jsonb("top_contexts")
      .$type<{ conceptName: string; percentage: number }[]>()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  }
);

// 11.7. course_policies
export const coursePolicies = pgTable(
  "course_policies",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .unique()
      .references(() => courses.id, { onDelete: "cascade" }),
    maxApplicationLevel: bigint("max_application_level", { mode: "number" }).default(2).notNull(),
    maxEstimatedSteps: bigint("max_estimated_steps", { mode: "number" }).default(4).notNull(),
    maxReadingComplexity: bigint("max_reading_complexity", { mode: "number" }).default(2).notNull(),
    allowEngineeringTerms: boolean("allow_engineering_terms").default(true).notNull(),
    forbiddenContexts: jsonb("forbidden_contexts").$type<string[]>().notNull(),
    allowedPatterns: jsonb("allowed_patterns").$type<string[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  }
);

// 12. course_materials (Uploaded PDF files: Materi, Soal, & Pembahasan Soal)
export const courseMaterials = pgTable(
	"course_materials",
	{
		id: text("id").primaryKey(),
		courseId: text("course_id")
			.notNull()
			.references(() => courses.id, { onDelete: "cascade" }),
		title: text("title").notNull(),
		translations: jsonb("translations").$type<import("@/lib/study/presentation").StudyTranslations<"title">>(),
		type: text("type").$type<"materi" | "soal" | "pembahasan_soal" | "materi_kelas" | "contoh_soal">().notNull(),
		subcategory: text("subcategory").$type<
			| "materi_dosen"
			| "scl"
			| "modul"
			| "ebook"
			| "kuis"
			| "kbf"
			| "tutorial"
			| "uts"
			| "uas"
			| "up"
			| "ltm"
			| "lainnya"
		>(),
		year: bigint("year", { mode: "number" }),
		fileUrl: text("file_url").notNull(),
		checksum: text("checksum"),
		chapterIds: jsonb("chapter_ids").$type<string[]>().notNull(),
		thumbnailUrl: text("thumbnail_url"),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		index("idx_course_materials_course").on(table.courseId),
	]
);

// 12.1. course_video_playlists
export const courseVideoPlaylists = pgTable(
	"course_video_playlists",
	{
		id: text("id").primaryKey(),
		courseId: text("course_id")
			.notNull()
			.references(() => courses.id, { onDelete: "cascade" }),
		title: text("title").notNull(),
		description: text("description"),
		orderIndex: bigint("order_index", { mode: "number" }).notNull().default(0),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		index("idx_course_video_playlists_course").on(table.courseId),
	]
);

// 12.2. course_videos
export const courseVideos = pgTable(
	"course_videos",
	{
		id: text("id").primaryKey(),
		courseId: text("course_id")
			.notNull()
			.references(() => courses.id, { onDelete: "cascade" }),
		playlistId: text("playlist_id")
			.notNull()
			.references(() => courseVideoPlaylists.id, { onDelete: "cascade" }),
		chapterId: text("chapter_id")
			.references(() => chapters.id, { onDelete: "set null" }),
		title: text("title").notNull(),
		description: text("description"),
		videoUrl: text("video_url").notNull(),
		thumbnailUrl: text("thumbnail_url"),
		duration: bigint("duration", { mode: "number" }),
		fileSize: bigint("file_size", { mode: "number" }),
		orderIndex: bigint("order_index", { mode: "number" }).notNull().default(0),
		uploadedBy: text("uploaded_by").references(() => user.id, { onDelete: "set null" }),
		createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
		updatedAt: timestamp("updated_at", { withTimezone: true })
			.defaultNow()
			.$onUpdate(() => new Date())
			.notNull(),
	},
	(table) => [
		index("idx_course_videos_course").on(table.courseId),
		index("idx_course_videos_playlist").on(table.playlistId),
		index("idx_course_videos_chapter").on(table.chapterId),
		index("idx_course_videos_video_url").on(table.videoUrl),
	]
);
