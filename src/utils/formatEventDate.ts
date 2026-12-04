import { format } from "date-fns";
import type { Locale } from "date-fns";
import type { TFunction } from "i18next";
import { isEventTimestamp, toInstant } from "./dates";

// History label of a habit log: "02/12/2026 à 20h41" (hours + minutes only) when the event was
// recorded with its time (v1.3.0+), or just the date for legacy date-only logs, whose time of
// day is unknown.
export function formatEventDate(eventDate: string, locale: Locale, t: TFunction): string {
  const instant = toInstant(eventDate);
  const date = format(instant, "P", { locale });
  if (!isEventTimestamp(eventDate)) return date;
  return t("history.dateAtTime", { date, time: formatTime(instant, locale, t) });
}

// history.timeFormat is a date-fns pattern living in the translations: a broken one (unescaped
// letters, missing key) must not take the whole app down through the root error boundary.
const FALLBACK_TIME_FORMAT = "HH:mm";
const LOOKS_LIKE_TIME = /^\d{1,2}\D+\d{2}/;

function formatTime(instant: Date, locale: Locale, t: TFunction): string {
  try {
    const time = format(instant, t("history.timeFormat"), { locale });
    if (LOOKS_LIKE_TIME.test(time)) return time;
  } catch {
    // fall through to the safe pattern
  }
  return format(instant, FALLBACK_TIME_FORMAT, { locale });
}
