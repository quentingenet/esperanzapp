import { useCallback } from "react";
import {
  deleteHabitRelapse,
  getHabitLogsByHabitId,
  getAllHabitLogs,
  recordHabitRelapse,
} from "@/db";
import { format } from "date-fns";
import { compareEventDates, elapsedDays, toInstant } from "@/utils";
import type { HabitLog, HabitStats } from "@/types";

const EVENT_ORDER: Record<string, number> = { relapse: 0, start: 1 };

// Local calendar date of an event in the device's current time zone (same as the history
// display). For legacy date-only values this is the stored date itself.
const localDate = (eventDate: string): string => format(toInstant(eventDate), "yyyy-MM-dd");

// A "day" of streak = 24h elapsed since the streak started (same wall-clock time, DST-aware).
// Legacy date-only logs are anchored at local midnight, which makes this identical to the
// calendar-day count used before v1.3.0 (see src/test/compat/legacyStats.test.ts).
function computeStats(logs: HabitLog[], now: Date = new Date()): HabitStats {
  const sorted = [...logs].sort((a, b) => {
    const dateDiff = compareEventDates(a.eventDate, b.eventDate);
    if (dateDiff !== 0) return dateDiff;
    return (EVENT_ORDER[a.eventType] ?? 0) - (EVENT_ORDER[b.eventType] ?? 0);
  });

  let currentStreak = 0;
  let longestStreak = 0;
  let totalRelapses = 0;
  const streaks: number[] = [];
  // Full eventDate of the start that opened the running streak (may carry a time).
  let streakStart: string | null = null;
  let startDate = "";
  let lastRelapseDate: string | null = null;

  for (const log of sorted) {
    if (log.eventType === "start") {
      if (!startDate) startDate = localDate(log.eventDate);
      if (!streakStart) streakStart = log.eventDate;
    } else {
      if (!startDate) continue;
      totalRelapses++;
      lastRelapseDate = localDate(log.eventDate);
      if (streakStart) {
        const days = elapsedDays(streakStart, log.eventDate);
        streaks.push(days);
        if (days > longestStreak) longestStreak = days;
      }
      streakStart = null;
    }
  }

  if (streakStart) {
    currentStreak = elapsedDays(streakStart, now);
    if (currentStreak > longestStreak) longestStreak = currentStreak;
    streaks.push(currentStreak);
  }

  const averageStreak =
    streaks.length > 0 ? Math.round(streaks.reduce((a, b) => a + b, 0) / streaks.length) : 0;

  return {
    currentStreak,
    longestStreak,
    totalRelapses,
    averageStreak,
    startDate,
    lastRelapseDate,
    currentStreakStart: streakStart,
  };
}

export function useHabitLogs() {
  const getLogsByHabit = useCallback(
    async (habitId: string): Promise<HabitLog[]> => getHabitLogsByHabitId(habitId),
    [],
  );

  const getStatsBatch = useCallback(
    async (habitIds: string[]): Promise<Record<string, HabitStats>> => {
      const allLogs = await getAllHabitLogs();
      const grouped = new Map<string, HabitLog[]>(habitIds.map((id) => [id, []]));
      for (const log of allLogs) {
        const group = grouped.get(log.habitId);
        if (group) group.push(log);
      }
      const result: Record<string, HabitStats> = {};
      for (const [id, logs] of grouped) {
        result[id] = computeStats(logs);
      }
      return result;
    },
    [],
  );

  // Resolves to the relapse log id (to undo it), or null when there is no database.
  const recordRelapse = useCallback(
    async (habitId: string, eventDate: string): Promise<string | null> =>
      recordHabitRelapse(habitId, eventDate),
    [],
  );

  const deleteRelapse = useCallback(
    async (habitId: string, relapseId: string): Promise<void> =>
      deleteHabitRelapse(habitId, relapseId),
    [],
  );

  return { recordRelapse, deleteRelapse, getLogsByHabit, getStatsBatch };
}
