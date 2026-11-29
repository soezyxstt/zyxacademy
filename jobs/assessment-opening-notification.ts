import { defineJob } from "./define-job";

export const assessmentOpeningNotificationWorker = defineJob({
  id: "assessment-opening-notification",
  triggers: [{ event: "notifications/assessment.opened" }],
  retries: 5,
}, async ({ event, step }) => {
  const { kind, id, courseId, expectedOpening } = event.data;
  if ((kind !== "quiz" && kind !== "tryout") || typeof id !== "string" || !id ||
      typeof courseId !== "string" || !courseId || typeof expectedOpening !== "number" ||
      !Number.isSafeInteger(expectedOpening) || expectedOpening <= 0) return { skipped: "invalid" };
  await step.run("check-current-assessment-and-send", async () => {
    const { processAssessmentPublication } = await import("@/lib/notifications/assessment-publication");
    await processAssessmentPublication({ kind, id, courseId, expectedOpening });
  });
});
