import { addTutorDays } from "../../../../../packages/native-parity/academic/tutor/fixture-interactions";
import { Calendar, type CalendarEvent } from "../../shared-ui";
import type { TutorTheme } from "./ui";
import { academicDateFormat, useAcademicLocale, useAcademicCopy, type AcademicCopy } from "../locale";

const shortDate = academicDateFormat({ dateStyle: "medium", timeZone: "UTC" });
const fullDate = academicDateFormat({ dateStyle: "full", timeZone: "UTC" });
const weekday = academicDateFormat({ weekday: "short", timeZone: "UTC" });
const jakartaDate = new Intl.DateTimeFormat("en", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: "Asia/Jakarta" });

const labels = (localize: AcademicCopy) => ({
  previous: localize("Pekan lalu", "Previous week"),
  next: localize("Pekan depan", "Next week"),
  today: localize("Hari ini", "Today"),
  empty: localize("Tidak ada slot atau sesi pada tanggal ini.", "No slots or sessions on this date."),
  getEventCountLabel: (count: number) => localize(`${count} agenda`, `${count} events`),
});

export function tutorJakartaToday() {
  const parts = jakartaDate.formatToParts(new Date());
  return ["year", "month", "day"].map((type) => parts.find((part) => part.type === type)?.value).join("-");
}

export function TutorWeekCalendar({
  theme, start, week, today, selectedDate, events, onWeekChange, onDateChange, onEventPress,
}: {
  theme: TutorTheme;
  start: string;
  week: number;
  today: string;
  selectedDate: string;
  events: readonly CalendarEvent[];
  onWeekChange: (direction: -1 | 1) => void;
  onDateChange: (date: string) => void;
  onEventPress?: (id: string) => void;
}) {
  const localize = useAcademicCopy();
  const locale = useAcademicLocale();
  const days = Array.from({ length: 7 }, (_, index) => {
    const id = addTutorDays(start, index);
    const date = new Date(id);
    return { id, weekday: weekday(locale).format(date), day: String(date.getUTCDate()), label: fullDate(locale).format(date), today: id === today };
  });
  const end = days[6].id;
  return <Calendar
    theme={theme}
    periodLabel={localize(`${shortDate(locale).format(new Date(start))} sampai ${shortDate(locale).format(new Date(end))}`, `${shortDate(locale).format(new Date(start))} to ${shortDate(locale).format(new Date(end))}`)}
    days={days}
    events={events}
    selectedDateId={selectedDate}
    onDateChange={onDateChange}
    onPeriodChange={onWeekChange}
    onEventPress={onEventPress}
    previousDisabled={week <= -520}
    nextDisabled={week >= 520}
    labels={labels(localize)}
    testID="tutor-schedule-calendar"
  />;
}
