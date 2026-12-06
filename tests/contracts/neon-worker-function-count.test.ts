import { expect, test } from "bun:test";
import {
  expectedComputeFunctionCount,
  expectedComputeFunctionNames,
  readComputeFunctionCount,
} from "../../scripts/neon/worker-function-count.mjs";

const EXPECTED_COMPUTE_FUNCTIONS = [
  "tutorAvailabilityReminderCron",
  "tutorialSessionEmailCron",
  "tutorialSessionEmailWorker",
  "offlineChangeRetentionCron",
  "quietNotificationWorker",
  "assessmentOpeningNotificationWorker",
  "aiModelCatalogCron",
  "googleCalendarSyncCron",
  "googleCalendarSyncWorker",
  "discussionAiCron",
  "discussionThreadTitleWorker",
  "discussionNotificationsWorker",
  "discussionImageSweepCron",
  "gamificationOutboxCron",
  "quizSubmissionOutboxCron",
  "gamificationMissionsCron",
  "gamificationMissionsPage",
  "adminOperationsWorker",
  "pkaDeliveryWorker",
  "sourceReadPageWorker",
  "sourceFigureWorker",
  "productVerificationWorker",
  "vectorSyncWorker",
  "vectorSyncCronWorker",
  "bulkChapterGenerator",
  "masteryRecomputeWorker",
  "ideaMasteryRecomputeWorker",
  "feedbackWorker",
  "courseAnalyticsSnapshotCron",
  "publicPageAnalyticsCron",
  "weeklyReflectionCron",
  "studyReengagementCron",
  "flashcardReminderCron",
  "upcomingSessionReminderCron",
  "tutorDailyDigestCron",
  "masterySnapshotCron",
  "assessmentIngestWorker",
  "contentQualityAuditCron",
  "questionGenerationWorker",
  "studentQuizAnalyticsWorker",
  "syncSearchDocuments",
  "productDiktatPdfWorker",
  "adminOpsKnowledgeSyncWorker",
  "diktatPdfWorker",
  "pdfThumbnailWorker",
];

test("worker readiness follows the canonical registration list", () => {
  expect(expectedComputeFunctionNames).toEqual(EXPECTED_COMPUTE_FUNCTIONS);
  expect(expectedComputeFunctionCount).toBe(EXPECTED_COMPUTE_FUNCTIONS.length);
  expect(readComputeFunctionCount("export const computeFunctions = [first, second,];")).toBe(2);
  for (const source of ["", "export const computeFunctions = [];", "export const computeFunctions = [first, first];", "export const computeFunctions = [factory()];"]) {
    expect(() => readComputeFunctionCount(source)).toThrow();
  }
});
