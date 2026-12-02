import { isCalendarDate } from "@/lib/date-utils/jakarta-calendar";
import type { Locale } from "@/lib/i18n/locale";

export function scheduleNotificationWeekday(sessionDate: string, storedWeekday: string, locale: Locale): string {
  if (!isCalendarDate(sessionDate)) return storedWeekday;
  const date = new Date(`${sessionDate.trim()}T00:00:00Z`);
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "id-ID", {
    weekday: "long",
    timeZone: "UTC",
  }).format(date);
}
