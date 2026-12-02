"use server";

import { submitReview as dbSubmitReview } from "@/lib/flashcard-actions";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { getAppLocale } from "@/lib/i18n/server";
import { auth } from "@/lib/auth";

export async function submitReviewAction(
  studentId: string,
  flashcardId: string,
  grade: number,
  manualAnswer?: string,
  isExamMode: boolean = false,
  courseId?: string
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) throw new Error("Unauthorized");
  if (studentId !== session.user.id) throw new Error("Account changed");
  const result = await dbSubmitReview(session.user.id, flashcardId, grade, manualAnswer, isExamMode, courseId, await getAppLocale());
  if (courseId) {
    revalidatePath(`/courses/${courseId}/flashcard`);
  }
  return result;
}
