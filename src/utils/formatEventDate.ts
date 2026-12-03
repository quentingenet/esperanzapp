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
  const time = format(instant, t("history.timeFormat"), { locale });
  return t("history.dateAtTime", { date, time });
}
