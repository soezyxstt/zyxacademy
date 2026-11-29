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

export const ASSESSMENT_NOTIFICATION_CHECKPOINT_MS = 25 * 86_400_000;

export function scheduledAssessmentOpening(kind: "quiz" | "tryout", input: Publication, now = new Date()): number | null {
  const opening = input.openAt?.getTime();
  if (input.status !== "published" || !opening || opening <= now.getTime() ||
      (input.closeAt && input.closeAt.getTime() <= opening)) return null;
  if (kind === "quiz" && (input.manualStatus === "closed" || input.manualStatus === "open")) return null;
  return opening;
}


export function decideAssessmentPublication(kind: "quiz" | "tryout", input: Publication, now = new Date(), expectedOpening?: number) {
  const currentOpening = input.openAt?.getTime();
  if (expectedOpening !== undefined && currentOpening !== expectedOpening) return { action: "skip" } as const;
  const available = kind === "quiz" ? isQuizImmediatelyPublished(input, now) : isImmediatelyPublished(input, now);
  if (available && (expectedOpening === undefined || expectedOpening <= now.getTime())) return { action: "send" } as const;
  const opening = scheduledAssessmentOpening(kind, input, now);
  if (opening === null) return { action: "skip" } as const;
  const hops = Math.floor((opening - now.getTime() - 1) / ASSESSMENT_NOTIFICATION_CHECKPOINT_MS);
  return { action: "schedule", opening, checkpoint: opening - hops * ASSESSMENT_NOTIFICATION_CHECKPOINT_MS } as const;
}
