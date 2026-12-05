import { defineJob } from "./define-job";
import { processQuizSubmissionOutbox } from "@/lib/quiz/submission-outbox";
import { QUIZ_SUBMISSION_OUTBOX_CONTINUE_EVENT } from "@/lib/quiz/submission-outbox-contract";

export const quizSubmissionOutboxCron = defineJob(
  {
    id: "quiz-submission-outbox-cron",
    name: "Quiz Submission Outbox Cron",
    retries: 3,
    concurrency: { limit: 1 },
    triggers: [{ cron: "*/5 * * * *" }, { event: QUIZ_SUBMISSION_OUTBOX_CONTINUE_EVENT }],
  },
  async ({ step }) => {
    const result = await step.run("process-quiz-submission-outbox", () =>
      processQuizSubmissionOutbox({ limit: 100 }),
    );
    if (result.claimed === 100) {
      await step.enqueueTask("continue-outbox", {
        name: QUIZ_SUBMISSION_OUTBOX_CONTINUE_EVENT,
        data: {},
      });
    }
    return result;
  },
);
