"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAppLocale, useTranslations } from "@/lib/i18n/client";
import { matchesScheduleCourse } from "@/lib/schedule/course-filter";
import {
  CalendarCheck2,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  MapPin,
  SlidersHorizontal,
  Trash2,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminEmptyState } from "@/components/admin/state-panels";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { canBookTutorialSlot } from "@/lib/schedule/week-policy";
import {
  addCalendarDays,
  addCalendarMonths,
  diffCalendarDays,
  getCalendarDayIndex,
  getCalendarMonthRange,
  getCalendarWeekRange,
  getJakartaCalendarDate,
  parseCalendarDate,
  type CalendarDate,
} from "@/lib/schedule/calendar-date";

const START_HOUR = 7;
const END_HOUR = 24;
const HOUR_HEIGHT = 48;
const START_MINUTES = START_HOUR * 60;
const END_MINUTES = END_HOUR * 60;
const HOURS = Array.from({ length: END_HOUR - START_HOUR }, (_, index) => START_HOUR + index);

export type ScheduleCalendarProps = {
  allowPastBooking?: boolean;
  role: "student" | "teacher" | "admin";
  adminMode?: "all" | "academic" | "tutorial";
  currentUserId: string;
  weekInfo: {
    startOfWeekIso: string;
    endOfWeekIso: string;
    mondayDate: Date;
    days: Array<{
      dateIso: string;
      dayName: string;
      dayOfMonth: number;
      monthName: string;
      isToday: boolean;
      isPast: boolean;
    }>;
  };
  isWeekLocked: boolean;
  weekOffset: number;
  onWeekChange: (offset: number) => void;
  coursesList: Array<{ id: string; title: string }>;
  tutorsList?: Array<{ id: string; name: string }>;
  groupsList?: Array<{ id: string; name: string }>;
  slots: any[];
  bookings: any[];
  academicSchedules?: any[];
  onSelectSlotToBook?: (slot: any, dateIso: string) => void;
  onCreateScheduleDirect?: (dateIso: string, startTimeStr?: string, endTimeStr?: string) => void;
  onOpenPreSession?: (booking: any) => void;
  onOpenPostSession?: (booking: any) => void;
  onOpenRescheduleTicket?: (booking: any) => void;
  onOpenAuditLog?: (booking: any) => void;
  onEditSchedule?: (schedule: any) => void;
  onDeleteSchedule?: (schedule: any) => void;
  onMoveSession?: (booking: any) => void;
  onEditSlot?: (slot: any) => void;
  onDeleteSlot?: (slotId: string) => void;
  onAssignTutorialSlot?: (slot: any) => void;
  onOpenSessionDetail?: (booking: any) => void;
  initialCourseFilter?: string;
  compatibleCourseIds?: readonly string[];
  toolbarControls?: ReactNode;
  leadingToolbarControls?: ReactNode;
  trailingToolbarControls?: ReactNode;
  filterControls?: ReactNode;
  hasExtraActiveFilter?: boolean;
};

type CalendarViewMode = "day" | "week" | "month";
type EventKind = "availability" | "booking" | "academic";

type CalendarEvent = {
  id: string;
  kind: EventKind;
  dateIso: CalendarDate;
  startMinutes: number;
  endMinutes: number;
  title: string;
  subtitle?: string | null;
  meta?: string | null;
  mode?: "online" | "offline" | string | null;
  location?: string | null;
  courseId?: string | null;
  tutorId?: string | null;
  locked?: boolean;
  hasBookingHistory?: boolean;
  allDay?: boolean;
  source: any;
};

type PositionedEvent = CalendarEvent & {
  lane: number;
  laneCount: number;
};

function timeToMinutes(value?: string | null): number {
  if (!value || !/^\d{1,2}:\d{2}$/.test(value)) return START_MINUTES;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

function minutesToTime(value: number): string {
  const bounded = Math.max(0, Math.min(24 * 60, value));
  const hour = Math.floor(bounded / 60);
  const minute = bounded % 60;
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function formatCalendarDateLabel(dateIso: CalendarDate, options: Intl.DateTimeFormatOptions, locale: "id" | "en" = "id"): string {
  const { year, month, day } = parseCalendarDate(dateIso);
  return new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", { ...options, timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day, 12, 0, 0, 0)),
  );
}

function getJakartaClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return Number(values.hour) * 60 + Number(values.minute);
}

function parseAcademicInstant(value: unknown): { dateIso: CalendarDate; minutes: number } | null {
  if (!value) return null;
  const date = new Date(value as string | number | Date);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const dateIso = `${values.year}-${values.month}-${values.day}` as CalendarDate;
  return {
    dateIso,
    minutes: Number(values.hour) * 60 + Number(values.minute),
  };
}

function eventTone(event: CalendarEvent): string {
  if (event.locked) {
    return "border-zinc-500/60 bg-zinc-500/10 text-muted-foreground";
  }
  if (event.kind === "availability") {
    return "border-emerald-500/70 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100";
  }
  if (event.kind === "booking") {
    return "border-indigo-500/70 bg-indigo-500/10 text-indigo-950 dark:text-indigo-100";
  }
  const type = event.source?.type;
  if (type === "official_exam") return "border-amber-500/80 bg-amber-500/15 text-amber-950 dark:text-amber-100";
  if (type === "tryout") return "border-violet-500/70 bg-violet-500/10 text-violet-950 dark:text-violet-100";
  if (type === "quiz") return "border-sky-500/70 bg-sky-500/10 text-sky-950 dark:text-sky-100";
  return "border-brand-primary/60 bg-brand-primary/10 text-foreground";
}

function eventAccent(event: CalendarEvent): string {
  if (event.locked) return "bg-zinc-500";
  if (event.kind === "availability") return "bg-emerald-500";
  if (event.kind === "booking") return "bg-indigo-500";
  if (event.source?.type === "official_exam") return "bg-amber-500";
  if (event.source?.type === "tryout") return "bg-violet-500";
  if (event.source?.type === "quiz") return "bg-sky-500";
  return "bg-brand-primary";
}

/**
 * Calculates horizontal lanes for overlapping events within the calendar column.
 */
function layoutEvents(events: CalendarEvent[]): PositionedEvent[] {
  const sorted = [...events].sort((a, b) => a.startMinutes - b.startMinutes || a.endMinutes - b.endMinutes);
  const result: PositionedEvent[] = [];
  let group: CalendarEvent[] = [];
  let groupEnd = -1;

  const flush = () => {
    if (group.length === 0) return;
    const laneEnds: number[] = [];
    const staged: Array<{ event: CalendarEvent; lane: number }> = [];
    for (const event of group) {
      let lane = laneEnds.findIndex((end) => end <= event.startMinutes);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(event.endMinutes);
      } else {
        laneEnds[lane] = event.endMinutes;
      }
      staged.push({ event, lane });
    }
    const laneCount = Math.max(1, laneEnds.length);
    result.push(...staged.map(({ event, lane }) => ({ ...event, lane, laneCount })));
    group = [];
    groupEnd = -1;
  };

  for (const event of sorted) {
    if (group.length > 0 && event.startMinutes >= groupEnd) flush();
    group.push(event);
    groupEnd = Math.max(groupEnd, event.endMinutes);
  }
  flush();
  return result;
}

/**
 * Renders a compact month picker popover for jumping between calendar dates.
 */
function MonthPicker({
  value,
  viewMode,
  onSelect,
  locale,
  labels,
}: {
  value: CalendarDate;
  viewMode: CalendarViewMode;
  onSelect: (dateIso: CalendarDate) => void;
  locale: "id" | "en";
  labels: { previous: string; next: string; today: string };
}) {
  const [cursor, setCursor] = useState<CalendarDate>(() => getCalendarMonthRange(value).startIso);

  useEffect(() => {
    setCursor(getCalendarMonthRange(value).startIso);
  }, [value]);

  const monthRange = getCalendarMonthRange(cursor);
  const firstDay = getCalendarDayIndex(monthRange.startIso);
  const mondayOffset = (firstDay + 6) % 7;
  const gridStart = addCalendarDays(monthRange.startIso, -mondayOffset);
  const selectedWeek = getCalendarWeekRange(value);
  const days = Array.from({ length: 42 }, (_, index) => addCalendarDays(gridStart, index));
  const today = getJakartaCalendarDate();
  const cursorParts = parseCalendarDate(cursor);

  return (
    <div className="w-[min(22rem,calc(100vw-2rem))] p-1">
      <div className="mb-3 flex items-center justify-between gap-2">
        <Button type="button" size="icon-sm" variant="ghost" onClick={() => setCursor(addCalendarMonths(cursor, -1))} aria-label={labels.previous}>
          <ChevronLeft className="size-4" />
        </Button>
        <p className="font-heading text-body-sm font-semibold">
          {formatCalendarDateLabel(cursor, { month: "long", year: "numeric" }, locale)}
        </p>
        <Button type="button" size="icon-sm" variant="ghost" onClick={() => setCursor(addCalendarMonths(cursor, 1))} aria-label={labels.next}>
          <ChevronRight className="size-4" />
        </Button>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] font-semibold text-muted-foreground">
        {["S", "S", "R", "K", "J", "S", "M"].map((label, index) => (
          <div key={`${label}-${index}`} className="py-1">{label}</div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {days.map((dateIso) => {
          const parts = parseCalendarDate(dateIso);
          const isCurrentMonth = parts.month === cursorParts.month;
          const selected = viewMode === "week"
            ? dateIso >= selectedWeek.startIso && dateIso <= selectedWeek.endIso
            : viewMode === "month"
              ? parts.month === parseCalendarDate(value).month && parts.year === parseCalendarDate(value).year
              : dateIso === value;
          const isToday = dateIso === today;
          return (
            <button
              key={dateIso}
              type="button"
              onClick={() => onSelect(dateIso)}
              className={cn(
                "relative flex h-9 items-center justify-center rounded-md text-body-xs transition-colors hover:bg-muted",
                !isCurrentMonth && "text-muted-foreground/45",
                selected && "bg-brand-primary/10 text-brand-primary",
                dateIso === value && "font-bold ring-1 ring-brand-primary/60",
                isToday && "after:absolute after:bottom-1 after:size-1 after:rounded-full after:bg-brand-primary",
              )}
            >
              {parts.day}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex justify-end">
        <Button type="button" variant="ghost" size="sm" onClick={() => onSelect(today)}>{labels.today}</Button>
      </div>
    </div>
  );
}

/**
 * Renders an individual event card in the schedule calendar.
 */
function EventCard({
  event,
  compact = false,
  onOpen,
  onDeleteSlot,
  labels,
}: {
  event: CalendarEvent;
  compact?: boolean;
  onOpen?: () => void;
  onDeleteSlot?: (slotId: string) => void;
  labels: { deleteSlot: string; allDay: string; online: string; offline: string };
}) {
  const interactive = Boolean(onOpen);
  return (
    <div
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={(eventKey) => {
        if (interactive && (eventKey.key === "Enter" || eventKey.key === " ")) {
          eventKey.preventDefault();
          onOpen?.();
        }
      }}
      className={cn(
        "group relative h-full min-h-10 overflow-hidden rounded-md border pl-2 pr-1.5 py-1.5 text-left shadow-xs",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        eventTone(event),
        interactive && "cursor-pointer hover:brightness-[1.04]",
      )}
    >
      <span className={cn("absolute inset-y-0 left-0 w-1", eventAccent(event))} aria-hidden />
      <div className="flex h-full min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 items-start gap-1">
          <p className={cn("min-w-0 flex-1 break-words font-semibold leading-tight", compact ? "text-[10px]" : "text-[11px]")}>{event.title}</p>
          {event.kind === "availability" && onDeleteSlot && !event.locked && !event.hasBookingHistory ? (
            <button
              type="button"
              onClick={(clickEvent) => {
                clickEvent.stopPropagation();
                onDeleteSlot(event.source.id);
              }}
              className="shrink-0 rounded p-0.5 text-current/65 opacity-0 transition-opacity hover:bg-black/5 group-hover:opacity-100 pointer-coarse:opacity-100 focus-within:opacity-100 focus:opacity-100 dark:hover:bg-white/10"
              aria-label={labels.deleteSlot}
            >
              <Trash2 className="size-3" />
            </button>
          ) : null}
        </div>
        {event.allDay ? (
          <p className={cn("break-words leading-tight text-current/80", compact ? "text-[9px]" : "text-[10px]")}>{labels.allDay}</p>
        ) : (
          <p className={cn("break-words leading-tight text-current/80", compact ? "text-[9px]" : "text-[10px]")}>{minutesToTime(event.startMinutes)} - {minutesToTime(event.endMinutes)}</p>
        )}
        {event.subtitle ? <p className={cn("break-words leading-tight text-current/75", compact ? "text-[9px]" : "text-[10px]")}>{event.subtitle}</p> : null}
        {!compact && event.meta ? <p className="break-words text-[10px] leading-tight text-current/65">{event.meta}</p> : null}
        {!compact && (event.mode || event.location) ? (
          <div className="mt-auto flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pt-0.5 text-[9px] font-medium text-current/75">
            {event.mode === "online" ? <span className="inline-flex items-center gap-1"><Video className="size-2.5" /> {labels.online}</span> : null}
            {event.mode === "offline" ? <span className="inline-flex items-center gap-1"><MapPin className="size-2.5" /> {labels.offline}</span> : null}
            {event.location ? <span className="break-words">{event.location}</span> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Interactive calendar view for academic schedules, tutor availability, and group tutorial sessions.
 */
export function ScheduleCalendarView({
  role,
  adminMode = "all",
  weekInfo,
  weekOffset,
  onWeekChange,
  coursesList,
  tutorsList = [],
  slots,
  bookings,
  academicSchedules = [],
  onSelectSlotToBook,
  onCreateScheduleDirect,
  onOpenPreSession,
  onOpenPostSession,
  onEditSchedule,
  onEditSlot,
  onDeleteSlot,
  onAssignTutorialSlot,
  onOpenSessionDetail,
  initialCourseFilter = "all",
  compatibleCourseIds,
  allowPastBooking = false,
  toolbarControls,
  leadingToolbarControls,
  trailingToolbarControls,
  filterControls,
  hasExtraActiveFilter = false,
}: ScheduleCalendarProps) {
  const t = useTranslations("schedule");
  const { locale } = useAppLocale();
  const [viewMode, setViewMode] = useState<CalendarViewMode>("week");
  const [activeDate, setActiveDate] = useState<CalendarDate>(() => weekInfo.startOfWeekIso as CalendarDate);
  const [courseFilter, setCourseFilter] = useState(initialCourseFilter || "all");
  const [tutorFilter, setTutorFilter] = useState("all");
  const [now, setNow] = useState(() => new Date());
  const [bookingPickerOpen, setBookingPickerOpen] = useState(false);
  const gridScrollRef = useRef<HTMLDivElement>(null);
  const today = getJakartaCalendarDate(now);
  const nowMinutes = getJakartaClock(now);

  useEffect(() => {
    setCourseFilter(initialCourseFilter || "all");
  }, [initialCourseFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => setNow(new Date()), 60_000 - Date.now() % 60_000);
    return () => window.clearTimeout(timer);
  }, [now]);

  const eventLabels = { deleteSlot: t("calendar.deleteSlot"), allDay: t("calendar.allDay"), online: t("session.online"), offline: t("calendar.offline") };
  const weekdayLabels = Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat(locale === "id" ? "id-ID" : "en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, index + 1))));

  useEffect(() => {
    const incomingStart = weekInfo.startOfWeekIso as CalendarDate;
    const incomingEnd = weekInfo.endOfWeekIso as CalendarDate;
    if (activeDate < incomingStart || activeDate > incomingEnd) {
      setActiveDate(incomingStart);
    }
  }, [activeDate, weekInfo.endOfWeekIso, weekInfo.startOfWeekIso]);

  const selectAnchor = (dateIso: CalendarDate) => {
    setActiveDate(dateIso);
    const currentWeekStart = getCalendarWeekRange(today).startIso;
    const targetWeekStart = getCalendarWeekRange(dateIso).startIso;
    const targetOffset = Math.round(diffCalendarDays(targetWeekStart, currentWeekStart) / 7);
    if (targetOffset !== weekOffset) onWeekChange(targetOffset);
  };

  const navigate = (direction: -1 | 1) => {
    const next = viewMode === "day"
      ? addCalendarDays(activeDate, direction)
      : viewMode === "week"
        ? addCalendarDays(activeDate, direction * 7)
        : addCalendarMonths(activeDate, direction);
    selectAnchor(next);
  };

  const normalizedEvents = useMemo<CalendarEvent[]>(() => {
    const result: CalendarEvent[] = [];
    const bookingSlotIds = new Set(bookings.filter((booking) => booking.status !== "cancelled").map((booking) => booking.slotId));
    const cancelledSlotIds = new Set(bookings.filter((booking) => booking.status === "cancelled").map((booking) => booking.slotId));

    for (const slot of slots) {
      const dateIso = slot.sessionDate as CalendarDate | null | undefined;
      if (!dateIso || bookingSlotIds.has(slot.id) || slot.booking) continue;
      const startMinutes = timeToMinutes(slot.startTime);
      const endMinutes = Math.max(startMinutes + 30, timeToMinutes(slot.endTime));
      const tutorName = slot.tutor?.name || t("session.tutorFallback");
      result.push({
        id: `slot-${slot.id}`,
        kind: "availability",
        dateIso,
        startMinutes,
        endMinutes,
        title: `${minutesToTime(startMinutes)}-${minutesToTime(endMinutes)}`,
        subtitle: `${t("audit.tutor")}: ${tutorName}`,
        meta: slot.notes || null,
        mode: slot.mode,
        location: slot.location,
        tutorId: slot.tutorId || slot.tutor?.id || null,
        locked: role === "student" ? !allowPastBooking && !canBookTutorialSlot(dateIso, slot.startTime, now) : dateIso < today,
        hasBookingHistory: cancelledSlotIds.has(slot.id),
        source: slot,
      });
    }

    for (const booking of bookings) {
      const dateIso = booking.sessionDate as CalendarDate | null | undefined;
      if (!dateIso) continue;
      const startMinutes = timeToMinutes(booking.startTime || booking.slot?.startTime);
      const endMinutes = Math.max(startMinutes + 30, timeToMinutes(booking.endTime || booking.slot?.endTime));
      const groupName = booking.group?.name || booking.groupName;
      const tutorName = booking.slot?.tutor?.name || booking.tutor?.name;
      const subtitle = [booking.status === "cancelled" ? t("session.status.cancelled") : null, groupName, tutorName ? `${t("audit.tutor")}: ${tutorName}` : null].filter(Boolean).join(" • ") || null;
      result.push({
        id: `booking-${booking.id}`,
        kind: "booking",
        dateIso,
        startMinutes,
        endMinutes,
        title: booking.course?.title || booking.courseTitle || booking.topic || t("session.title"),
        subtitle,
        meta: booking.topic || booking.preSessionNotes || null,
        mode: booking.mode || booking.slot?.mode,
        location: booking.location || booking.slot?.location,
        courseId: booking.courseId || booking.course?.id || null,
        tutorId: booking.slot?.tutorId || booking.tutorId || booking.slot?.tutor?.id || null,
        locked: false,
        source: booking,
      });
    }

    for (const schedule of academicSchedules) {
      const start = parseAcademicInstant(schedule.startDate);
      if (!start) continue;
      const end = parseAcademicInstant(schedule.endDate);
      const allDay = start.minutes === 0 && !schedule.endDate;
      const sameDayEnd = end && end.dateIso === start.dateIso ? end.minutes : null;
      const endMinutes = allDay
        ? END_MINUTES
        : sameDayEnd && sameDayEnd > start.minutes
          ? sameDayEnd
          : start.minutes + 90;
      result.push({
        id: `academic-${schedule.id}`,
        kind: "academic",
        dateIso: start.dateIso,
        startMinutes: start.minutes,
        endMinutes,
        title: schedule.title || t(`academic.types.${schedule.type === "official_exam" || schedule.type === "tryout" || schedule.type === "quiz" ? schedule.type : "general"}`),
        subtitle: schedule.course?.title || schedule.courseTitle || t(`academic.types.${schedule.type === "official_exam" || schedule.type === "tryout" || schedule.type === "quiz" ? schedule.type : "general"}`),
        meta: schedule.description || null,
        location: schedule.location,
        courseId: schedule.courseId || schedule.course?.id || null,
        allDay,
        source: schedule,
      });
    }

    return result;
  }, [academicSchedules, bookings, slots, role, allowPastBooking, now, today, t]);

  const filteredEvents = useMemo(() => normalizedEvents.filter((event) => {
    if (courseFilter !== "all") {
      if (event.kind === "availability") {
        const tutorCourses = event.source?.tutor?.tutorCourses || [];
        const hasCourse = event.source?.matchedCourseIds
          ? event.source.matchedCourseIds.some((id: string) => matchesScheduleCourse(id, courseFilter, compatibleCourseIds))
          : tutorCourses.some((entry: any) => matchesScheduleCourse(entry.courseId || entry.course?.id, courseFilter, compatibleCourseIds));
        if (!hasCourse) return false;
      } else if (!matchesScheduleCourse(event.courseId, courseFilter, compatibleCourseIds)) {
        return false;
      }
    }
    if (tutorFilter !== "all" && event.kind !== "academic" && event.tutorId !== tutorFilter) return false;
    if (role === "admin" && adminMode === "academic" && event.kind !== "academic") return false;
    if (role === "admin" && adminMode === "tutorial" && event.kind === "academic") return false;
    return true;
  }), [adminMode, courseFilter, normalizedEvents, role, tutorFilter, compatibleCourseIds]);

  const visibleDays = useMemo(() => {
    if (viewMode === "day") {
      const info = weekInfo.days.find((day) => day.dateIso === activeDate);
      return [info || {
        dateIso: activeDate,
        dayName: formatCalendarDateLabel(activeDate, { weekday: "long" }, locale),
        dayOfMonth: parseCalendarDate(activeDate).day,
        monthName: formatCalendarDateLabel(activeDate, { month: "short" }, locale),
        isToday: activeDate === today,
        isPast: activeDate < today,
      }];
    }
    return weekInfo.days;
  }, [activeDate, locale, today, viewMode, weekInfo.days]);

  const timedDays = visibleDays.map((day) => {
    const events = layoutEvents(filteredEvents.filter((event) =>
      !event.allDay && event.dateIso === day.dateIso && event.endMinutes > START_MINUTES && event.startMinutes < END_MINUTES
    ));
    const laneCount = events.reduce((max, event) => Math.max(max, event.laneCount), 1);
    return { day, events, minWidth: laneCount === 1 ? 108 : laneCount * 128 };
  });
  const gridTemplateColumns = ["56px", ...timedDays.map(({ minWidth }) => `minmax(${minWidth}px, 1fr)`)].join(" ");
  const gridMinWidth = timedDays.reduce((width, column) => width + column.minWidth, 56);
  const visibleEventsCount = useMemo(
    () => filteredEvents.filter((event) => visibleDays.some((day) => day.dateIso === event.dateIso)).length,
    [filteredEvents, visibleDays],
  );
  const hasActiveFilter = courseFilter !== "all" || tutorFilter !== "all" || Boolean(hasExtraActiveFilter);

  useEffect(() => {
    const container = gridScrollRef.current;
    if (!container || viewMode === "month") return;
    const showsToday = visibleDays.some((day) => day.isToday);
    const earliestTimed = timedDays.reduce<number | null>((min, col) => {
      for (const ev of col.events) {
        if (min === null || ev.startMinutes < min) min = ev.startMinutes;
      }
      return min;
    }, null);
    const anchorMinutes = showsToday && nowMinutes >= START_MINUTES && nowMinutes <= END_MINUTES
      ? Math.max(START_MINUTES, nowMinutes - 90)
      : earliestTimed !== null
        ? Math.max(START_MINUTES, earliestTimed - 60)
        : 8 * 60;
    container.scrollTop = ((anchorMinutes - START_MINUTES) / 60) * HOUR_HEIGHT;
    // Scroll when the visible week/day or viewMode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, weekInfo.startOfWeekIso, activeDate]);

  const rangeLabel = viewMode === "day"
    ? formatCalendarDateLabel(activeDate, { weekday: "short", day: "numeric", month: "short", year: "numeric" }, locale)
    : viewMode === "month"
      ? formatCalendarDateLabel(activeDate, { month: "long", year: "numeric" }, locale)
      : `${formatCalendarDateLabel(weekInfo.startOfWeekIso as CalendarDate, { day: "numeric", month: "short" }, locale)} - ${formatCalendarDateLabel(weekInfo.endOfWeekIso as CalendarDate, { day: "numeric", month: "short", year: "numeric" }, locale)}`;

  const openEvent = (event: CalendarEvent) => {
    if (event.kind === "availability") {
      if (role === "student" && (allowPastBooking || canBookTutorialSlot(event.dateIso, event.source.startTime))) {
        onSelectSlotToBook?.(event.source, event.dateIso);
      } else if (role === "admin") {
        onAssignTutorialSlot?.(event.source);
      } else if (role === "teacher" && onEditSlot && !event.locked && !event.hasBookingHistory) {
        onEditSlot(event.source);
      }
      return;
    }
    if (event.kind === "academic") {
      onEditSchedule?.(event.source);
      return;
    }
    if (onOpenSessionDetail) onOpenSessionDetail(event.source);
    else if (role === "student") onOpenPreSession?.(event.source);
    else onOpenPostSession?.(event.source);
  };

  const eventHandler = (event: CalendarEvent) => {
    if (event.kind === "availability") {
      if (role === "admin") return () => openEvent(event);
      if (role === "student" && !event.locked) return () => openEvent(event);
      if (role === "teacher" && onEditSlot && !event.locked && !event.hasBookingHistory) {
        return () => openEvent(event);
      }
      return undefined;
    }
    return () => openEvent(event);
  };

  const handleGridCreate = (dateIso: CalendarDate, hour: number) => {
    if (!onCreateScheduleDirect) return;
    const start = hour * 60;
    const end = role === "teacher" ? start + 90 : start + 60;
    if (end > END_MINUTES) return;
    onCreateScheduleDirect(dateIso, minutesToTime(start), minutesToTime(end));
  };

  return (
    <TooltipProvider>
    <div className="min-w-0 max-w-full space-y-2">
      <div className="flex min-w-0 max-w-full flex-col gap-1.5 lg:flex-row lg:items-center lg:justify-between lg:gap-1.5">
        {(leadingToolbarControls || trailingToolbarControls) ? (
          <div className="flex min-w-0 items-center justify-between gap-1.5 lg:contents">
            {leadingToolbarControls ? (
              <div className="min-w-0 shrink-0 lg:order-1">{leadingToolbarControls}</div>
            ) : null}
            {trailingToolbarControls ? (
              <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5 lg:order-4 lg:ml-0">
                {trailingToolbarControls}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-1 sm:gap-1.5 lg:contents">
          <div className="flex min-w-0 items-center gap-1 sm:gap-1.5 lg:order-2">
            {role === "student" && onSelectSlotToBook ? (
              <Button size="sm" className="h-8 sm:h-9 shrink-0" onClick={() => setBookingPickerOpen(true)}>{t("booking.openPicker")}</Button>
            ) : null}
            <Select value={viewMode} onValueChange={(value: CalendarViewMode) => setViewMode(value)}>
              <SelectTrigger variant="inline" aria-label={t("calendar.view")} className="shrink-0">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="day">{t("calendar.day")}</SelectItem>
                <SelectItem value="week">{t("calendar.week")}</SelectItem>
                <SelectItem value="month">{t("calendar.month")}</SelectItem>
              </SelectContent>
            </Select>

            <div className="flex shrink-0 items-center">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-7 sm:h-9 sm:w-8" onClick={() => navigate(-1)} aria-label={t("calendar.previousRange")}>
                    <ChevronLeft className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("calendar.previousRange")}</TooltipContent>
              </Tooltip>

              <Popover>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 sm:h-9 sm:w-9 shrink-0" aria-label={rangeLabel}>
                        <CalendarDays className="size-4 text-brand-primary" />
                      </Button>
                    </PopoverTrigger>
                  </TooltipTrigger>
                  <TooltipContent>{rangeLabel}</TooltipContent>
                </Tooltip>
                <PopoverContent align="start" className="w-auto p-2">
                  <MonthPicker value={activeDate} viewMode={viewMode} onSelect={selectAnchor} locale={locale} labels={{ previous: t("calendar.previousMonth"), next: t("calendar.nextMonth"), today: t("calendar.today") }} />
                </PopoverContent>
              </Popover>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-7 sm:h-9 sm:w-8" onClick={() => navigate(1)} data-tour="schedule-next" aria-label={t("calendar.nextRange")}>
                    <ChevronRight className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("calendar.nextRange")}</TooltipContent>
              </Tooltip>
            </div>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" variant="outline" size="icon" className="h-8 w-8 sm:h-9 sm:w-9 shrink-0" aria-label={t("calendar.today")} onClick={() => selectAnchor(today)}>
                  <CalendarCheck2 className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("calendar.today")}</TooltipContent>
            </Tooltip>
          </div>

          <div className="ml-auto flex shrink-0 flex-nowrap items-center gap-1 sm:gap-1.5 lg:order-3">
            {visibleEventsCount === 0 ? (
              <span className={`${trailingToolbarControls ? "hidden xl:inline-flex" : "hidden sm:inline-flex"} shrink-0 rounded-md border border-border bg-muted/40 px-2 py-1 text-body-xs text-muted-foreground`}>
                {t("calendar.zeroSessions")}
              </span>
            ) : null}

            {toolbarControls}

            <Popover>
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger asChild>
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8 sm:h-9 sm:w-9 shrink-0" aria-label={t("calendar.legendLabel")}>
                      <CircleHelp className="size-4" />
                    </Button>
                  </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent>{t("calendar.legendLabel")}</TooltipContent>
              </Tooltip>
              <PopoverContent align="end" className="w-60 space-y-2 p-3 text-body-xs">
                <p className="font-semibold text-foreground">{t("calendar.legend")}</p>
                <div className="space-y-1.5 text-muted-foreground">
                  <p className="flex items-center gap-2"><span className="size-2.5 rounded-sm bg-emerald-500" /> {t("calendar.availableSlots")}</p>
                  <p className="flex items-center gap-2"><span className="size-2.5 rounded-sm bg-indigo-500" /> {t("calendar.scheduledSessions")}</p>
                  <p className="flex items-center gap-2"><span className="size-2.5 rounded-sm bg-amber-500" /> {t("calendar.academicSchedules")}</p>
                  <p className="flex items-center gap-2"><span className="size-2.5 rounded-sm bg-zinc-500" /> {t("calendar.completedOrPast")}</p>
                </div>
              </PopoverContent>
            </Popover>

            <Popover>
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger asChild>
                    <Button type="button" variant="outline" size="icon" aria-label={t("calendar.filter")} className="relative h-8 w-8 sm:h-9 sm:w-9 shrink-0">
                      <SlidersHorizontal className="size-4" />
                      {hasActiveFilter ? <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-brand-primary" /> : null}
                    </Button>
                  </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent>{t("calendar.filter")}</TooltipContent>
              </Tooltip>
              <PopoverContent align="end" className="w-72 space-y-3 p-3">
                {filterControls}
                <div className="space-y-1.5">
                  <p className="text-body-xs font-semibold">{t("academic.course")}</p>
                  <Select value={courseFilter} onValueChange={setCourseFilter}>
                    <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">{t("calendar.allCourses")}</SelectItem>
                      {coursesList.map((course) => <SelectItem key={course.id} value={course.id}>{course.title}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                {tutorsList.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-body-xs font-semibold">{t("audit.tutor")}</p>
                    <Select value={tutorFilter} onValueChange={setTutorFilter}>
                      <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">{t("calendar.allTutors")}</SelectItem>
                        {tutorsList.map((tutor) => <SelectItem key={tutor.id} value={tutor.id}>{tutor.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </PopoverContent>
            </Popover>
          </div>
        </div>
      </div>

      {role === "student" && onSelectSlotToBook ? (
        <Dialog open={bookingPickerOpen} onOpenChange={setBookingPickerOpen}>
          <DialogContent className="max-h-[85dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{t("booking.pickerTitle")}</DialogTitle>
              <DialogDescription>{t("booking.pickerDescription")}</DialogDescription>
            </DialogHeader>
            {filteredEvents.some(event => event.kind === "availability" && !event.locked) ? (
              <ul className="divide-y divide-border">
                {filteredEvents.filter(event => event.kind === "availability" && !event.locked)
                  .sort((a, b) => a.dateIso.localeCompare(b.dateIso) || a.startMinutes - b.startMinutes)
                  .map(event => (
                    <li key={event.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0 text-body-sm">
                        <p className="font-semibold">{event.source.tutor?.name || t("session.tutorFallback")}</p>
                        <p className="text-body-xs text-muted-foreground">{formatCalendarDateLabel(event.dateIso, { weekday: "short", day: "numeric", month: "short" }, locale)}, {minutesToTime(event.startMinutes)} - {minutesToTime(event.endMinutes)} WIB</p>
                      </div>
                      <Button size="sm" onClick={() => { setBookingPickerOpen(false); openEvent(event); }}>{t("booking.openPicker")}</Button>
                    </li>
                  ))}
              </ul>
            ) : <AdminEmptyState icon={CalendarDays} title={t("booking.noSlots")} description={t("booking.noSlotsHelp")} />}
          </DialogContent>
        </Dialog>
      ) : null}

      {viewMode === "month" ? (
        <MonthView
          activeDate={activeDate}
          events={filteredEvents}
          today={today}
          onSelectDate={(dateIso) => {
            setViewMode("day");
            selectAnchor(dateIso);
          }}
          eventHandler={eventHandler}
          weekdayLabels={weekdayLabels}
          labels={eventLabels}
        />
      ) : (
        <div ref={gridScrollRef} className="max-h-[76vh] overflow-auto border-y border-border">
          <div style={{ minWidth: gridMinWidth }}>
            <div
              className="sticky top-0 z-30 grid border-b border-border/70 bg-card/95 backdrop-blur-sm"
              style={{ gridTemplateColumns }}
            >
              <div className="flex flex-col items-center justify-center border-r border-border/70 py-1.5 text-body-2xs font-semibold text-muted-foreground">
                <span>WIB</span><span className="text-[9px]">GMT+7</span>
              </div>
              {visibleDays.map((day) => (
                <div key={day.dateIso} className={cn("flex items-center justify-center gap-1.5 border-r border-border/60 px-2 py-2 text-center", day.isToday && "bg-brand-primary/5")}>
                  <span className="text-body-xs font-medium text-muted-foreground">{formatCalendarDateLabel(day.dateIso as CalendarDate, { weekday: "short" }, locale)}</span>
                  <span className={cn("flex size-6 items-center justify-center rounded-full text-body-sm font-bold", day.isToday && "bg-brand-primary text-white")}>{day.dayOfMonth}</span>
                </div>
              ))}
            </div>

            {filteredEvents.some((event) => event.allDay && visibleDays.some((day) => day.dateIso === event.dateIso)) ? (
              <div
                className="grid border-b border-border/70 bg-card"
                style={{ gridTemplateColumns }}
              >
                <div className="flex items-center justify-end border-r border-border/70 px-1 py-1.5 text-[9px] font-medium text-muted-foreground">
                  {t("calendar.allDay")}
                </div>
                {visibleDays.map((day) => {
                  const allDayEvents = filteredEvents.filter((event) => event.allDay && event.dateIso === day.dateIso);
                  return (
                    <div key={`all-day-${day.dateIso}`} className={cn("min-h-10 space-y-1 border-r border-border/60 p-1", day.isToday && "bg-brand-primary/[0.02]")}>
                      {allDayEvents.map((event) => (
                        <div key={event.id} className="min-h-10">
                          <EventCard event={event} compact onOpen={() => openEvent(event)} labels={eventLabels} />
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
            ) : null}

            <div>
              <div
                className="grid relative"
                style={{
                  gridTemplateColumns,
                  height: `${HOURS.length * HOUR_HEIGHT}px`,
                }}
              >
                <div className="relative border-r border-border/70 bg-muted/5">
                  {HOURS.map((hour) => (
                    <div key={hour} style={{ height: HOUR_HEIGHT }} className="border-b border-border/35 pr-1 pt-1 text-right text-[10px] font-medium text-muted-foreground">
                      {String(hour).padStart(2, "0")}:00
                    </div>
                  ))}
                  <span className="absolute bottom-0 right-1 translate-y-1/2 bg-card px-0.5 text-[9px] text-muted-foreground">24:00</span>
                </div>

                {timedDays.map(({ day, events: dayEvents }) => {
                  const dayIso = day.dateIso as CalendarDate;
                  const canCreate = Boolean(onCreateScheduleDirect) && (role === "admin" || role === "teacher") && dayIso >= today;
                  return (
                    <div key={dayIso} className={cn("relative border-r border-border/60", day.isToday && "bg-brand-primary/[0.02]") }>
                      {HOURS.map((hour) => (
                        <button
                          key={hour}
                          type="button"
                          aria-label={t("calendar.createScheduleAt", { date: formatCalendarDateLabel(dayIso, { dateStyle: "long" }, locale), hour: `${hour}:00` })}
                          onClick={() => canCreate && handleGridCreate(dayIso, hour)}
                          className={cn("block w-full border-b border-border/35 transition-colors", canCreate && "cursor-pointer hover:bg-brand-primary/5")}
                          style={{ height: HOUR_HEIGHT }}
                          disabled={!canCreate}
                        />
                      ))}

                      {day.isToday && nowMinutes >= START_MINUTES && nowMinutes <= END_MINUTES ? (
                        <div className="pointer-events-none absolute left-0 right-0 z-30 flex items-center" style={{ top: `${((nowMinutes - START_MINUTES) / 60) * HOUR_HEIGHT}px` }}>
                          <span className="-ml-1 size-2 rounded-full bg-red-500 ring-2 ring-card" />
                          <span className="h-0.5 flex-1 bg-red-500" />
                        </div>
                      ) : null}

                      {dayEvents.map((event) => {
                        const visibleStart = Math.max(START_MINUTES, event.startMinutes);
                        const visibleEnd = Math.min(END_MINUTES, event.endMinutes);
                        const top = ((visibleStart - START_MINUTES) / 60) * HOUR_HEIGHT;
                        const height = Math.max(42, ((visibleEnd - visibleStart) / 60) * HOUR_HEIGHT - 3);
                        const laneWidth = 100 / event.laneCount;
                        const left = event.lane * laneWidth;
                        return (
                          <div
                            key={event.id}
                            className="absolute z-20 px-0.5"
                            style={{ top, height, left: `${left}%`, width: `${laneWidth}%` }}
                          >
                            <EventCard
                              event={event}
                              onOpen={eventHandler(event)}
                              onDeleteSlot={(role === "teacher" || (role === "admin" && (adminMode === "tutorial" || adminMode === "all"))) ? onDeleteSlot : undefined}
                              labels={eventLabels}
                            />
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
    </TooltipProvider>
  );
}

/**
 * Renders the month-level overview grid with interactive date selection and event indicators.
 */
function MonthView({
  activeDate,
  events,
  today,
  onSelectDate,
  eventHandler,
  weekdayLabels,
  labels,
}: {
  activeDate: CalendarDate;
  events: CalendarEvent[];
  today: CalendarDate;
  onSelectDate: (dateIso: CalendarDate) => void;
  eventHandler: (event: CalendarEvent) => (() => void) | undefined;
  weekdayLabels: string[];
  labels: { deleteSlot: string; allDay: string; online: string; offline: string };
}) {
  const monthRange = getCalendarMonthRange(activeDate);
  const firstDay = getCalendarDayIndex(monthRange.startIso);
  const gridStart = addCalendarDays(monthRange.startIso, -((firstDay + 6) % 7));
  const days = Array.from({ length: 42 }, (_, index) => addCalendarDays(gridStart, index));
  const activeParts = parseCalendarDate(activeDate);

  return (
    <div className="overflow-x-auto border-y border-border">
      <div className="min-w-[760px]">
        <div className="grid grid-cols-7 border-b border-border/70 bg-muted/20">
          {weekdayLabels.map((label) => (
            <div key={label} className="border-r border-border/60 px-2 py-2 text-center text-[10px] font-semibold text-muted-foreground">{label}</div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((dateIso) => {
            const parts = parseCalendarDate(dateIso);
            const inMonth = parts.month === activeParts.month && parts.year === activeParts.year;
            const dayEvents = events.filter((event) => event.dateIso === dateIso).sort((a, b) => a.startMinutes - b.startMinutes);
            return (
              <div key={dateIso} className={cn("min-h-32 border-b border-r border-border/50 p-1.5", !inMonth && "bg-muted/10 text-muted-foreground/55", dateIso === today && "bg-brand-primary/[0.025]") }>
                <button type="button" onClick={() => onSelectDate(dateIso)} className={cn("mb-1 flex size-7 items-center justify-center rounded-full text-body-xs font-semibold hover:bg-muted", dateIso === today && "bg-brand-primary text-white")}>{parts.day}</button>
                <div className="space-y-1">
                  {dayEvents.map((event) => (
                    <div key={event.id} className="min-h-12">
                      <EventCard event={event} compact onOpen={eventHandler(event)} labels={labels} />
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
