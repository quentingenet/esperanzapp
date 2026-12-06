import { addDays, format, parseISO } from "date-fns";
import type { PositiveHabit, PositiveHabitLog } from "@/types";
import { POSITIVE_GRADES } from "./positiveGrades";
import { getPastOccurrences } from "./recurrenceUtils";

export interface PositiveStreakStats {
  // Consecutive successes up to today (today's still-open occurrence does not break it).
  current: number;
  // Best run of consecutive successes ever.
  longest: number;
  // Highest milestone reached before streak-based milestones existed (v1.5.x and earlier
  // counted cumulative completions). Badges at or below it stay unlocked forever.
  legacyUnlockedThreshold: number;
  // What unlocks badges: the best of the record streak and the grandfathered threshold.
  // A badge, once unlocked, is never taken back.
  unlockedValue: number;
}

// Highest POSITIVE_GRADES threshold reached by a cumulative "taken" count, 0 if none: the
// unlocked level a habit had under the pre-streak (cumulative) milestone rules.
export function legacyThresholdFromTakenCount(takenCount: number): number {
  let reached = 0;
  for (const grade of POSITIVE_GRADES) {
    if (takenCount >= grade.threshold) reached = grade.threshold;
  }
  return reached;
}

function scheduledDates(habit: PositiveHabit, firstDate: string, today: string): string[] {
  if (habit.frequency === "daily") {
    const dates: string[] = [];
    for (let d = parseISO(firstDate); format(d, "yyyy-MM-dd") <= today; d = addDays(d, 1)) {
      dates.push(format(d, "yyyy-MM-dd"));
    }
    return dates;
  }
  return getPastOccurrences(
    habit.frequency,
    habit.reminderDay,
    habit.createdAt,
    parseISO(today),
  ).map((d) => format(d, "yyyy-MM-dd"));
}

// Walks every scheduled occurrence (plus any logged date, e.g. an old log left over from a
// frequency change) in chronological order. A "taken" occurrence extends the streak; any
// other past occurrence — explicitly missed, pending or simply never checked — breaks it.
// Today's occurrence only breaks it when explicitly marked missed: the day isn't over yet.
export function computePositiveStreak(
  habit: PositiveHabit,
  logs: readonly PositiveHabitLog[],
  today: string,
): Omit<PositiveStreakStats, "legacyUnlockedThreshold" | "unlockedValue"> {
  const statusByDate = new Map<string, PositiveHabitLog["status"]>();
  for (const log of logs) {
    if (log.scheduledAt <= today) statusByDate.set(log.scheduledAt, log.status);
  }
  const createdDate = habit.createdAt.slice(0, 10);
  const loggedDates = [...statusByDate.keys()];
  const firstDate = [createdDate, ...loggedDates].reduce((a, b) => (b < a ? b : a));
  const dates = [...new Set([...scheduledDates(habit, firstDate, today), ...loggedDates])].sort();

  let current = 0;
  let longest = 0;
  for (const date of dates) {
    const status = statusByDate.get(date);
    if (status === "taken") {
      current++;
      if (current > longest) longest = current;
    } else if (date !== today || status === "missed") {
      current = 0;
    }
  }
  return { current, longest };
}

export function getPositiveStreakStats(
  habit: PositiveHabit,
  logs: readonly PositiveHabitLog[],
  today: string,
): PositiveStreakStats {
  const { current, longest } = computePositiveStreak(habit, logs, today);
  const legacyUnlockedThreshold = habit.legacyUnlockedThreshold ?? 0;
  return {
    current,
    longest,
    legacyUnlockedThreshold,
    unlockedValue: Math.max(longest, legacyUnlockedThreshold),
  };
}
