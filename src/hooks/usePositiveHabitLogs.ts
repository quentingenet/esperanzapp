import { useCallback } from "react";
import {
  getPositiveHabitLogsByDate,
  getPositiveHabitLogsByPositiveHabitId,
  upsertPositiveHabitLogForDate,
} from "@/db";
import type { PositiveHabit, PositiveHabitLog, TreatmentStatus } from "@/types";
import { todayLocalDate } from "@/utils/dates";
import { getPositiveStreakStats, type PositiveStreakStats } from "@/utils/positiveStreak";

export function usePositiveHabitLogs() {
  const logStatusForDate = useCallback(
    async (
      positiveHabitId: string,
      date: string,
      status: TreatmentStatus,
    ): Promise<PositiveHabitLog> => {
      return upsertPositiveHabitLogForDate(positiveHabitId, date, status);
    },
    [],
  );

  const getLogsByDate = useCallback(
    async (date: string): Promise<PositiveHabitLog[]> => getPositiveHabitLogsByDate(date),
    [],
  );

  const getStreakStats = useCallback(
    async (positiveHabit: PositiveHabit): Promise<PositiveStreakStats> =>
      getPositiveStreakStats(
        positiveHabit,
        await getPositiveHabitLogsByPositiveHabitId(positiveHabit.id),
        todayLocalDate(),
      ),
    [],
  );

  return { logStatusForDate, getLogsByDate, getStreakStats };
}
