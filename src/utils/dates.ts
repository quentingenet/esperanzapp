import { differenceInCalendarDays, differenceInDays, format, isValid, parseISO } from "date-fns";

export function diffInDays(from: string, to: string): number {
  return differenceInCalendarDays(parseISO(to.slice(0, 10)), parseISO(from.slice(0, 10)));
}

export function todayLocalDate(): string {
  return format(new Date(), "yyyy-MM-dd");
}

// Habit log event dates come in two shapes:
// - legacy "YYYY-MM-DD" (every log written before v1.3.0, and habits back-dated to a past
//   day): the event is anchored at local midnight of that day;
// - "YYYY-MM-DDTHH:mm:ss±HH:MM" (or "Z"): the exact instant the event was recorded.
// The first 10 characters are always the local calendar date of the event, so every
// date-only consumer (display, history, CSV) can keep using slice(0, 10).
const EVENT_TIMESTAMP_RE =
  /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:Z|[+-](?:0\d|1[0-4]):[0-5]\d)$/;

export function isEventTimestamp(v: unknown): v is string {
  return typeof v === "string" && EVENT_TIMESTAMP_RE.test(v) && isValid(parseISO(v));
}

export function toEventTimestamp(date: Date): string {
  return format(date, "yyyy-MM-dd'T'HH:mm:ssXXX");
}

export function toInstant(eventDate: string): Date {
  return parseISO(eventDate);
}

export function compareEventDates(a: string, b: string): number {
  return toInstant(a).getTime() - toInstant(b).getTime();
}

// Number of full days between two events: a day is complete when the same wall-clock time
// comes back (DST-aware). For legacy midnight anchors this is exactly the calendar-day
// difference the app always used, so pre-v1.3.0 streaks keep their values at any hour.
export function elapsedDays(from: string, to: string | Date = new Date()): number {
  const end = typeof to === "string" ? toInstant(to) : to;
  return Math.max(0, differenceInDays(end, toInstant(from)));
}
