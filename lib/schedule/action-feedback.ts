import { DEFAULT_LOCALE } from "@/lib/i18n/locale";
import { getAppLocale } from "@/lib/i18n/server";
import en from "@/messages/en/schedule.json";
import id from "@/messages/id/schedule.json";

const messages = { id: id.actionFeedback, en: en.actionFeedback };

export type ScheduleActionCopy = typeof id.actionFeedback;

export async function getScheduleActionCopy(): Promise<ScheduleActionCopy> {
  // Internal executors can run without a Next.js request.
  const locale = await getAppLocale().catch(() => DEFAULT_LOCALE);
  return messages[locale];
}

export function tutorScheduleAuthError(copy: ScheduleActionCopy, error: unknown) {
  switch (error instanceof Error ? error.message : undefined) {
    case "USER_NOT_FOUND": return copy.tutorProfileNotFound;
    case "TUTOR_INACTIVE": return copy.tutorInactive;
    case "FORBIDDEN_NOT_A_TUTOR": return copy.tutorAccessRequired;
    default: return copy.signInRequired;
  }
}
