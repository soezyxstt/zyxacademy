import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { exams, questions, quizTemplates } from "@/db/schema";
import { decideAssessmentPublication } from "./publication-policy";
import { notifyCoursePublicationBestEffort } from "./send";

export async function processAssessmentPublication(input: { kind: "quiz" | "tryout"; id: string; courseId: string; expectedOpening?: number }): Promise<void> {
 const [record] = input.kind === "quiz"
  ? await db.select().from(quizTemplates).where(and(eq(quizTemplates.id, input.id), eq(quizTemplates.courseId, input.courseId))).limit(1)
  : await db.select().from(exams).where(and(eq(exams.id, input.id), eq(exams.courseId, input.courseId), eq(exams.type, "tryout"))).limit(1);
 if (!record || record.status !== "published") return;
 if (input.expectedOpening !== undefined && record.openAt?.getTime() !== input.expectedOpening) return;
 if (input.kind === "tryout") {
  const [question] = await db.select({ id: questions.id }).from(questions).where(eq(questions.examId, input.id)).limit(1);
  if (!question) return;
 }
 const decision = decideAssessmentPublication(input.kind, record, new Date(), input.expectedOpening);
 if (decision.action === "skip") return;
 if (decision.action === "schedule") {
  const { opening, checkpoint } = decision;
  const { queueClient } = await import("@/jobs/client");
  await queueClient.send({
   name: "notifications/assessment.opened",
   id: JSON.stringify([input.kind, input.courseId, input.id, opening, checkpoint]),
   ts: checkpoint,
   data: { kind: input.kind, id: input.id, courseId: input.courseId, expectedOpening: opening },
  });
  return;
 }
 await notifyCoursePublicationBestEffort({
  ...input, title: record.title, titleEn: record.titleEn,
  url: `/courses/${encodeURIComponent(input.courseId)}/${input.kind}/${encodeURIComponent(input.id)}`,
 });
}

