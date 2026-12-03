import { useCallback, useRef } from "react";
import { useShallow } from "zustand/shallow";
import {
  createHabitWithInitialLog as dbCreateHabitWithInitialLog,
  deleteHabit as dbDeleteHabit,
  getAllHabits,
  updateHabit as dbUpdateHabit,
  updateHabitsSortOrder,
} from "@/db";
import { useHabitsStore } from "@/store/habitsStore";
import { format } from "date-fns";
import { toEventTimestamp } from "@/utils";
import { logError } from "@/utils/logger";
import {
  cancelMilestoneNotifications,
  scheduleMilestoneNotifications,
} from "@/utils/milestoneNotifications";
import type { Habit } from "@/types";

export function useHabits() {
  const {
    habits,
    loading,
    error,
    setHabits,
    addHabit: storeAdd,
    updateHabit: storeUpdate,
    removeHabit,
  } = useHabitsStore(
    useShallow((s) => ({
      habits: s.habits,
      loading: s.loading,
      error: s.error,
      setHabits: s.setHabits,
      addHabit: s.addHabit,
      updateHabit: s.updateHabit,
      removeHabit: s.removeHabit,
    })),
  );

  const loadId = useRef(0);

  const loadHabits = useCallback(async () => {
    const id = ++loadId.current;
    useHabitsStore.setState({ loading: true, error: null });
    try {
      const data = await getAllHabits();
      if (id !== loadId.current) return;
      setHabits(data);
    } catch (e) {
      if (id !== loadId.current) return;
      logError("useHabits.loadHabits", e);
      useHabitsStore.setState({ error: e instanceof Error ? e.message : "error" });
    } finally {
      if (id === loadId.current) useHabitsStore.setState({ loading: false });
    }
  }, [setHabits]);

  const addHabitWithInitialLog = useCallback(
    async (data: Omit<Habit, "id">): Promise<Habit> => {
      const now = new Date();
      const today = format(now, "yyyy-MM-dd");
      if (data.startDate > today) {
        throw new Error("startDate cannot be in the future");
      }
      // Started today -> the streak starts now (24h days). Back-dated to a past day -> local
      // midnight of that day, as before (no time is asked for in the form).
      const initialEventDate = data.startDate === today ? toEventTimestamp(now) : data.startDate;
      const created = await dbCreateHabitWithInitialLog(data, initialEventDate);
      storeAdd(created);
      void scheduleMilestoneNotifications(created.id, initialEventDate);
      return created;
    },
    [storeAdd],
  );

  const editHabit = useCallback(
    async (id: string, data: { label: string }): Promise<void> => {
      await dbUpdateHabit(id, data);
      storeUpdate(id, data);
    },
    [storeUpdate],
  );

  const deleteHabit = useCallback(
    async (id: string): Promise<void> => {
      await dbDeleteHabit(id);
      removeHabit(id);
      void cancelMilestoneNotifications(id);
    },
    [removeHabit],
  );

  const reorderHabits = useCallback(
    (orderedIds: string[]): void => {
      const byId = new Map(habits.map((h) => [h.id, h]));
      const sorted = orderedIds
        .map((id) => byId.get(id))
        .filter((h): h is Habit => h !== undefined);
      const orderedSet = new Set(orderedIds);
      const remaining = habits.filter((h) => !orderedSet.has(h.id));
      setHabits([...sorted, ...remaining]);
    },
    [habits, setHabits],
  );

  const saveHabitsOrder = useCallback(async (): Promise<void> => {
    await updateHabitsSortOrder(habits.map((h) => h.id));
  }, [habits]);

  return {
    habits,
    loading,
    error,
    loadHabits,
    addHabitWithInitialLog,
    editHabit,
    deleteHabit,
    reorderHabits,
    saveHabitsOrder,
  };
}
