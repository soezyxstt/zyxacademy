import { relations } from "drizzle-orm";
import { user } from "./core-auth";
import { courses, enrollments, groupCourses } from "./courses-schedules";
import { aiGenerationJobs, aiMaterialInstanceChunks, aiMaterialInstanceSections, aiMaterialInstances, aiQuestionBank, assessmentDiscussionAccess, assessmentObjectConcepts, assessmentObjects, assessmentProfiles, assessmentSourceChapters, assessmentSources, chapterAliases, chapters, conceptLocalizations, concepts, courseMaterials, coursePolicies, courseVideoPlaylists, courseVideos, diktats, flashcardReviews, flashcardSets, flashcards, knowledgeObjects, knowledgeRelationships, masterTeachingDocuments, quizTemplates, studentChapterProgress, studentFlashcardProgress, studentMaterialProgress, studentQuizAnalytics, studentQuizAttempts, vectorSyncQueue, websiteMaterialVersions, websiteMaterials } from "./academic-content";

// ─── Relations ────────────────────────────────────────────────────────────────

export const coursesRelations = relations(courses, ({ one, many }) => ({
	courseMaterials: many(courseMaterials),
	videoPlaylists: many(courseVideoPlaylists),
	videos: many(courseVideos),
	assessmentSources: many(assessmentSources),
	groupCourses: many(groupCourses),
	enrollments: many(enrollments),
	assessmentProfile: one(assessmentProfiles, {
		fields: [courses.id],
		references: [assessmentProfiles.courseId],
	}),
	coursePolicy: one(coursePolicies, {
		fields: [courses.id],
		references: [coursePolicies.courseId],
	}),
}));

export const courseVideoPlaylistsRelations = relations(courseVideoPlaylists, ({ one, many }) => ({
	course: one(courses, {
		fields: [courseVideoPlaylists.courseId],
		references: [courses.id],
	}),
	videos: many(courseVideos),
}));

export const courseVideosRelations = relations(courseVideos, ({ one }) => ({
	course: one(courses, {
		fields: [courseVideos.courseId],
		references: [courses.id],
	}),
	playlist: one(courseVideoPlaylists, {
		fields: [courseVideos.playlistId],
		references: [courseVideoPlaylists.id],
	}),
	chapter: one(chapters, {
		fields: [courseVideos.chapterId],
		references: [chapters.id],
	}),
	uploader: one(user, {
		fields: [courseVideos.uploadedBy],
		references: [user.id],
	}),
}));

export const assessmentSourcesRelations = relations(assessmentSources, ({ one, many }) => ({
	course: one(courses, {
		fields: [assessmentSources.courseId],
		references: [courses.id],
	}),
	assessmentObjects: many(assessmentObjects),
	chapters: many(assessmentSourceChapters),
}));

export const assessmentSourceChaptersRelations = relations(assessmentSourceChapters, ({ one }) => ({
	assessmentSource: one(assessmentSources, {
		fields: [assessmentSourceChapters.assessmentSourceId],
		references: [assessmentSources.id],
	}),
	chapter: one(chapters, {
		fields: [assessmentSourceChapters.chapterId],
		references: [chapters.id],
	}),
}));

export const chapterAliasesRelations = relations(chapterAliases, ({ one }) => ({
	chapter: one(chapters, {
		fields: [chapterAliases.chapterId],
		references: [chapters.id],
	}),
}));

export const assessmentObjectsRelations = relations(assessmentObjects, ({ one, many }) => ({
	source: one(assessmentSources, {
		fields: [assessmentObjects.sourceId],
		references: [assessmentSources.id],
	}),
	concepts: many(assessmentObjectConcepts),
}));

export const assessmentObjectConceptsRelations = relations(assessmentObjectConcepts, ({ one }) => ({
	assessmentObject: one(assessmentObjects, {
		fields: [assessmentObjectConcepts.assessmentObjectId],
		references: [assessmentObjects.id],
	}),
	concept: one(concepts, {
		fields: [assessmentObjectConcepts.conceptId],
		references: [concepts.id],
	}),
}));

export const assessmentProfilesRelations = relations(assessmentProfiles, ({ one }) => ({
	course: one(courses, {
		fields: [assessmentProfiles.courseId],
		references: [courses.id],
	}),
}));

export const coursePoliciesRelations = relations(coursePolicies, ({ one }) => ({
	course: one(courses, {
		fields: [coursePolicies.courseId],
		references: [courses.id],
	}),
}));

export const courseMaterialsRelations = relations(courseMaterials, ({ one }) => ({
	course: one(courses, {
		fields: [courseMaterials.courseId],
		references: [courses.id],
	}),
}));

export const aiMaterialInstancesRelations = relations(aiMaterialInstances, ({ one, many }) => ({
 course: one(courses, {
 fields: [aiMaterialInstances.courseId],
 references: [courses.id],
 }),
 sections: many(aiMaterialInstanceSections),
}));

export const aiMaterialInstanceSectionsRelations = relations(aiMaterialInstanceSections, ({ one, many }) => ({
 instance: one(aiMaterialInstances, {
 fields: [aiMaterialInstanceSections.materialInstanceId],
 references: [aiMaterialInstances.id],
 }),
 chunks: many(aiMaterialInstanceChunks),
 questions: many(aiQuestionBank),
}));

export const aiMaterialInstanceChunksRelations = relations(aiMaterialInstanceChunks, ({ one }) => ({
 section: one(aiMaterialInstanceSections, {
 fields: [aiMaterialInstanceChunks.sectionId],
 references: [aiMaterialInstanceSections.id],
 }),
}));

export const aiGenerationJobsRelations = relations(aiGenerationJobs, ({ one }) => ({
 tutor: one(user, {
 fields: [aiGenerationJobs.tutorId],
 references: [user.id],
 }),
 course: one(courses, {
 fields: [aiGenerationJobs.courseId],
 references: [courses.id],
 }),
}));

export const aiQuestionBankRelations = relations(aiQuestionBank, ({ one }) => ({
 course: one(courses, {
 fields: [aiQuestionBank.courseId],
 references: [courses.id],
 }),
 sourceSection: one(aiMaterialInstanceSections, {
 fields: [aiQuestionBank.sourceSectionId],
 references: [aiMaterialInstanceSections.id],
 }),
 knowledgeObject: one(knowledgeObjects, {
 fields: [aiQuestionBank.knowledgeObjectId],
 references: [knowledgeObjects.id],
 }),
 sourceMtd: one(masterTeachingDocuments, {
 fields: [aiQuestionBank.sourceMtdId],
 references: [masterTeachingDocuments.id],
 }),
}));

export const quizTemplatesRelations = relations(quizTemplates, ({ one, many }) => ({
 course: one(courses, {
 fields: [quizTemplates.courseId],
 references: [courses.id],
 }),
 attempts: many(studentQuizAttempts),
}));

export const studentQuizAttemptsRelations = relations(studentQuizAttempts, ({ one }) => ({
  student: one(user, {
    fields: [studentQuizAttempts.studentId],
    references: [user.id],
  }),
  template: one(quizTemplates, {
    fields: [studentQuizAttempts.templateId],
    references: [quizTemplates.id],
  }),
  analytics: one(studentQuizAnalytics, {
    fields: [studentQuizAttempts.id],
    references: [studentQuizAnalytics.attemptId],
  }),
}));

export const assessmentDiscussionAccessRelations = relations(assessmentDiscussionAccess, ({ one }) => ({
  user: one(user, {
    fields: [assessmentDiscussionAccess.userId],
    references: [user.id],
  }),
  course: one(courses, {
    fields: [assessmentDiscussionAccess.courseId],
    references: [courses.id],
  }),
}));

export const studentQuizAnalyticsRelations = relations(studentQuizAnalytics, ({ one }) => ({
  attempt: one(studentQuizAttempts, {
    fields: [studentQuizAnalytics.attemptId],
    references: [studentQuizAttempts.id],
  }),
  student: one(user, {
    fields: [studentQuizAnalytics.studentId],
    references: [user.id],
  }),
  template: one(quizTemplates, {
    fields: [studentQuizAnalytics.templateId],
    references: [quizTemplates.id],
  }),
  course: one(courses, {
    fields: [studentQuizAnalytics.courseId],
    references: [courses.id],
  }),
}));

// New domain relations
export const chaptersRelations = relations(chapters, ({ one, many }) => ({
 course: one(courses, {
 fields: [chapters.courseId],
 references: [courses.id],
 }),
 knowledgeObjects: many(knowledgeObjects),
 websiteMaterials: many(websiteMaterials),
 flashcardSets: many(flashcardSets),
 progressions: many(studentChapterProgress),
 videos: many(courseVideos),
}));

export const studentChapterProgressRelations = relations(studentChapterProgress, ({ one }) => ({
 student: one(user, {
 fields: [studentChapterProgress.studentId],
 references: [user.id],
 }),
 chapter: one(chapters, {
 fields: [studentChapterProgress.chapterId],
 references: [chapters.id],
 }),
}));

export const masterTeachingDocumentsRelations = relations(masterTeachingDocuments, ({ one, many }) => ({
 course: one(courses, {
 fields: [masterTeachingDocuments.courseId],
 references: [courses.id],
 }),
 knowledgeObjects: many(knowledgeObjects),
 websiteMaterials: many(websiteMaterials),
 flashcardSets: many(flashcardSets),
 diktats: many(diktats),
 questions: many(aiQuestionBank),
}));

export const conceptsRelations = relations(concepts, ({ many }) => ({
 localizations: many(conceptLocalizations),
 knowledgeObjects: many(knowledgeObjects),
}));

export const conceptLocalizationsRelations = relations(conceptLocalizations, ({ one }) => ({
 concept: one(concepts, {
 fields: [conceptLocalizations.conceptId],
 references: [concepts.id],
 }),
}));

export const knowledgeObjectsRelations = relations(knowledgeObjects, ({ one, many }) => ({
 concept: one(concepts, {
 fields: [knowledgeObjects.conceptId],
 references: [concepts.id],
 }),
 course: one(courses, {
 fields: [knowledgeObjects.courseId],
 references: [courses.id],
 }),
 mtd: one(masterTeachingDocuments, {
 fields: [knowledgeObjects.mtdId],
 references: [masterTeachingDocuments.id],
 }),
 chapter: one(chapters, {
 fields: [knowledgeObjects.chapterId],
 references: [chapters.id],
 }),
 flashcards: many(flashcards),
 questions: many(aiQuestionBank),
 syncActions: many(vectorSyncQueue),
}));

export const websiteMaterialsRelations = relations(websiteMaterials, ({ one, many }) => ({
 course: one(courses, {
 fields: [websiteMaterials.courseId],
 references: [courses.id],
 }),
 chapter: one(chapters, {
 fields: [websiteMaterials.chapterId],
 references: [chapters.id],
 }),
 sourceMtd: one(masterTeachingDocuments, {
 fields: [websiteMaterials.sourceMtdId],
 references: [masterTeachingDocuments.id],
 }),
 versions: many(websiteMaterialVersions),
}));

export const websiteMaterialVersionsRelations = relations(websiteMaterialVersions, ({ one }) => ({
 material: one(websiteMaterials, {
 fields: [websiteMaterialVersions.materialId],
 references: [websiteMaterials.id],
 }),
 author: one(user, {
 fields: [websiteMaterialVersions.authorId],
 references: [user.id],
 }),
}));

export const vectorSyncQueueRelations = relations(vectorSyncQueue, ({ one }) => ({
 course: one(courses, {
 fields: [vectorSyncQueue.courseId],
 references: [courses.id],
 }),
 ko: one(knowledgeObjects, {
 fields: [vectorSyncQueue.koId],
 references: [knowledgeObjects.id],
 }),
}));

export const flashcardSetsRelations = relations(flashcardSets, ({ one, many }) => ({
 course: one(courses, {
 fields: [flashcardSets.courseId],
 references: [courses.id],
 }),
 chapter: one(chapters, {
 fields: [flashcardSets.chapterId],
 references: [chapters.id],
 }),
 sourceMtd: one(masterTeachingDocuments, {
 fields: [flashcardSets.sourceMtdId],
 references: [masterTeachingDocuments.id],
 }),
 flashcards: many(flashcards),
}));

export const flashcardsRelations = relations(flashcards, ({ one, many }) => ({
 set: one(flashcardSets, {
 fields: [flashcards.setId],
 references: [flashcardSets.id],
 }),
 ko: one(knowledgeObjects, {
 fields: [flashcards.koId],
 references: [knowledgeObjects.id],
 }),
 progressions: many(studentFlashcardProgress),
}));

export const studentFlashcardProgressRelations = relations(studentFlashcardProgress, ({ one }) => ({
 student: one(user, {
 fields: [studentFlashcardProgress.studentId],
 references: [user.id],
 }),
 flashcard: one(flashcards, {
 fields: [studentFlashcardProgress.flashcardId],
 references: [flashcards.id],
 }),
}));

export const flashcardReviewsRelations = relations(flashcardReviews, ({ one }) => ({
 student: one(user, {
 fields: [flashcardReviews.studentId],
 references: [user.id],
 }),
 flashcard: one(flashcards, {
 fields: [flashcardReviews.flashcardId],
 references: [flashcards.id],
 }),
}));

export const studentMaterialProgressRelations = relations(studentMaterialProgress, ({ one }) => ({
 student: one(user, {
 fields: [studentMaterialProgress.studentId],
 references: [user.id],
 }),
 material: one(websiteMaterials, {
 fields: [studentMaterialProgress.materialId],
 references: [websiteMaterials.id],
 }),
}));

export const diktatsRelations = relations(diktats, ({ one }) => ({
 course: one(courses, {
 fields: [diktats.courseId],
 references: [courses.id],
 }),
 sourceMtd: one(masterTeachingDocuments, {
 fields: [diktats.sourceMtdId],
 references: [masterTeachingDocuments.id],
 }),
}));

export const knowledgeRelationshipsRelations = relations(knowledgeRelationships, ({ one }) => ({
 sourceKo: one(knowledgeObjects, {
 fields: [knowledgeRelationships.sourceKoId],
 references: [knowledgeObjects.id],
 }),
 targetKo: one(knowledgeObjects, {
 fields: [knowledgeRelationships.targetKoId],
 references: [knowledgeObjects.id],
 }),
}));
