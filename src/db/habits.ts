import type { SQLiteDBConnection } from "@capacitor-community/sqlite";
import type { Habit } from "@/types";
import { runInTransaction, withDb, withDbVoid } from "./client";
import { updateSortOrder } from "./sortOrder";
import { compareEventDates } from "@/utils/dates";

type HabitRow = {
  id: number;
  label: string;
  icon: string;
  color: string;
  bg_color: string;
  start_date: string;
  created_at: string;
  is_custom: number;
};

function rowToHabit(row: HabitRow): Habit {
  return {
    id: String(row.id),
    label: row.label,
    icon: row.icon,
    color: row.color,
    bgColor: row.bg_color,
    startDate: row.start_date,
    createdAt: row.created_at,
    isCustom: row.is_custom !== 0,
  };
}

async function insertHabit(
  db: SQLiteDBConnection,
  data: Omit<Habit, "id">,
  transaction = true,
): Promise<Habit> {
  await db.run(
    "INSERT INTO habits (label, icon, color, bg_color, start_date, created_at, is_custom) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [
      data.label,
      data.icon,
      data.color,
      data.bgColor,
      data.startDate,
      data.createdAt,
      data.isCustom === false ? 0 : 1,
    ],
    transaction,
  );
  const idRow = await db.query("SELECT last_insert_rowid() AS id");
  const lastId = (idRow.values?.[0] as { id?: number } | undefined)?.id;
  if (!lastId) throw new Error("Failed to insert habit");
  return { ...data, id: String(lastId) };
}

export function createHabitWithInitialLog(
  data: Omit<Habit, "id">,
  eventDate: string,
): Promise<Habit> {
  return runInTransaction(async (database) => {
    if (!database) throw new Error("DB not initialized");
    const habit = await insertHabit(database, data, false);
    await database.run(
      "INSERT INTO habit_logs (habit_id, event_type, event_date) VALUES (?, 'start', ?)",
      [habit.id, eventDate],
      false,
    );
    return habit;
  });
}

// Returns the id of the inserted relapse log (used to undo it), or null without a database.
export function recordHabitRelapse(habitId: string, eventDate: string): Promise<string | null> {
  return runInTransaction(async (database) => {
    if (!database) return null;
    await database.run(
      "INSERT INTO habit_logs (habit_id, event_type, event_date) VALUES (?, 'relapse', ?)",
      [habitId, eventDate],
      false,
    );
    const idRow = await database.query("SELECT last_insert_rowid() AS id");
    const relapseId = (idRow.values?.[0] as { id?: number } | undefined)?.id;
    if (!relapseId) throw new Error("Failed to insert relapse");
    await database.run(
      "INSERT INTO habit_logs (habit_id, event_type, event_date) VALUES (?, 'start', ?)",
      [habitId, eventDate],
      false,
    );
    return String(relapseId);
  });
}

type RelapseLogRow = { id: number; event_type: string; event_date: string };

export class RelapseNotDeletableError extends Error {
  constructor(reason: string) {
    super(`deleteHabitRelapse: ${reason}`);
    this.name = "RelapseNotDeletableError";
  }
}

// Deletes a relapse together with the restart recorded with it (same event_date), in one
// transaction, so the streak it interrupted is joined back up. The habit's very first start is
// never deleted: when several starts share the relapse's date (a relapse on the first day), the
// one picked is the nearest start inserted after the relapse, which recordHabitRelapse writes.
// Throws RelapseNotDeletableError (nothing deleted) when the log is not a relapse of this habit
// or has no paired restart.
export function deleteHabitRelapse(
  habitId: string,
  relapseId: string,
  dbConn?: SQLiteDBConnection | null,
): Promise<void> {
  const fn = async (database: SQLiteDBConnection): Promise<void> => {
    const result = await database.query(
      "SELECT id, event_type, event_date FROM habit_logs WHERE habit_id = ?",
      [habitId],
    );
    const rows = (result.values ?? []) as RelapseLogRow[];
    const relapse = rows.find((r) => String(r.id) === relapseId && r.event_type === "relapse");
    if (!relapse) throw new RelapseNotDeletableError("relapse not found");

    const starts = rows.filter((r) => r.event_type === "start");
    const firstStart = starts.reduce<RelapseLogRow | undefined>((first, r) => {
      if (!first) return r;
      const diff = compareEventDates(r.event_date, first.event_date);
      return diff < 0 || (diff === 0 && r.id < first.id) ? r : first;
    }, undefined);
    const candidates = starts
      .filter((r) => r.event_date === relapse.event_date && r !== firstStart)
      .sort((a, b) => {
        // inserted after the relapse first (nearest id), then the others (latest id first)
        const aAfter = a.id > relapse.id;
        const bAfter = b.id > relapse.id;
        if (aAfter !== bAfter) return aAfter ? -1 : 1;
        return aAfter ? a.id - b.id : b.id - a.id;
      });
    const pairedStart = candidates[0];
    if (!pairedStart) throw new RelapseNotDeletableError("no paired restart");

    await database.run("DELETE FROM relapse_triggers WHERE relapse_id = ?", [relapse.id], false);
    await database.run("DELETE FROM habit_logs WHERE id = ?", [relapse.id], false);
    await database.run("DELETE FROM habit_logs WHERE id = ?", [pairedStart.id], false);
  };
  if (dbConn) return fn(dbConn);
  return runInTransaction((database) => {
    if (!database) throw new Error("DB not initialized");
    return fn(database);
  });
}

export function getAllHabits(): Promise<Habit[]> {
  return withDb(async (db) => {
    const result = await db.query("SELECT * FROM habits ORDER BY sort_index ASC, created_at ASC");
    return ((result.values ?? []) as HabitRow[]).map(rowToHabit);
  }, []);
}

export function updateHabitsSortOrder(orderedIds: string[]): Promise<void> {
  return updateSortOrder("habits", orderedIds);
}

export function updateHabit(id: string, data: { label: string }): Promise<void> {
  return withDbVoid(async (db) => {
    // Belt-and-suspenders: the UI only ever shows the rename control for custom habits,
    // but this guard keeps a preset habit's label immutable even if called from elsewhere.
    const row = await db.query("SELECT is_custom FROM habits WHERE id = ?", [id]);
    const isCustom = (row.values?.[0] as { is_custom?: number } | undefined)?.is_custom !== 0;
    if (!isCustom) throw new Error("updateHabit: cannot rename a non-custom habit");
    await db.run("UPDATE habits SET label = ? WHERE id = ?", [data.label, id], false);
  });
}

export function deleteHabit(id: string): Promise<void> {
  return runInTransaction(async (database) => {
    if (!database) return;
    // Explicit delete is the canonical path; ON DELETE CASCADE is a safety net.
    await database.run(
      "DELETE FROM relapse_triggers WHERE relapse_id IN (SELECT id FROM habit_logs WHERE habit_id = ?)",
      [id],
      false,
    );
    await database.run("DELETE FROM habit_notes WHERE habit_id = ?", [id], false);
    await database.run("DELETE FROM habit_logs WHERE habit_id = ?", [id], false);
    await database.run("DELETE FROM habits WHERE id = ?", [id], false);
  });
}
