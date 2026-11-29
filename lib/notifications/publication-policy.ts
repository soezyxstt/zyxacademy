type Publication = { status: string; openAt?: Date | null; closeAt?: Date | null; manualStatus?: unknown };

export function isImmediatelyPublished(input: Publication, now = new Date()): boolean {
  return input.status === "published" && (!input.openAt || input.openAt <= now) &&
    (!input.closeAt || input.closeAt > now);
}

/** Quiz manual status overrides schedule in the learner-facing UI. */
export function isQuizImmediatelyPublished(input: Publication, now = new Date()): boolean {
  if (input.status !== "published" || input.manualStatus === "closed") return false;
  return input.manualStatus === "open" || isImmediatelyPublished(input, now);
}

export const MAX_ASSESSMENT_NOTIFICATION_DELAY_MS = 30 * 86_400_000;

export function scheduledAssessmentOpening(kind: "quiz" | "tryout", input: Publication, now = new Date()): number | null {
  const opening = input.openAt?.getTime();
  if (input.status !== "published" || !opening || opening <= now.getTime() ||
      opening - now.getTime() > MAX_ASSESSMENT_NOTIFICATION_DELAY_MS ||
      (input.closeAt && input.closeAt.getTime() <= opening)) return null;
  if (kind === "quiz" && (input.manualStatus === "closed" || input.manualStatus === "open")) return null;
  return opening;
}
