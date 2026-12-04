// deleteHabitRelapse against a real in-memory SQLite database (sql.js): the relapse and its
// paired restart go together, the habit's first start never does, and refusals delete nothing.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { SQLiteDBConnection } from "@capacitor-community/sqlite";
import {
  createInitializedSqliteConnection,
  type RealSqliteConn,
} from "@/test/realSqliteConnection";
import { createHabit, createHabitLog } from "@/test/testHelpers";
import { deleteHabitRelapse, RelapseNotDeletableError } from "./habits";

const HABIT_DATA = {
  label: "No-smoke",
  icon: "x",
  color: "#e53e3e",
  bgColor: "#fff5f5",
  startDate: "2024-01-01",
  createdAt: "2024-01-01T08:00:00Z",
};

describe("deleteHabitRelapse (real SQLite)", () => {
  let conn: RealSqliteConn;
  const db = () => conn as unknown as SQLiteDBConnection;
  const log = (habitId: string, eventType: "start" | "relapse", eventDate: string) =>
    createHabitLog({ habitId, eventType, eventDate }, db());
  const remaining = async () =>
    (await conn.query("SELECT id, event_type, event_date FROM habit_logs ORDER BY id")).values;

  beforeEach(async () => {
    conn = await createInitializedSqliteConnection();
  });
  afterEach(async () => {
    await conn.close();
  });

  it("removes the relapse and its paired restart, nothing else", async () => {
    const habit = await createHabit(HABIT_DATA, db());
    const first = await log(habit.id, "start", "2024-01-01");
    const r1 = await log(habit.id, "relapse", "2024-01-10T20:41:00+01:00");
    await log(habit.id, "start", "2024-01-10T20:41:00+01:00");
    const r2 = await log(habit.id, "relapse", "2024-01-20");
    const s2 = await log(habit.id, "start", "2024-01-20");

    await deleteHabitRelapse(habit.id, r1.id, db());

    expect((await remaining()).map((r) => String(r.id))).toEqual([first.id, r2.id, s2.id]);
  });

  it("a relapse on the habit's first day keeps the first start", async () => {
    const habit = await createHabit(HABIT_DATA, db());
    const first = await log(habit.id, "start", "2024-01-01");
    const r = await log(habit.id, "relapse", "2024-01-01");
    await log(habit.id, "start", "2024-01-01");

    await deleteHabitRelapse(habit.id, r.id, db());

    expect(await remaining()).toEqual([
      { id: Number(first.id), event_type: "start", event_date: "2024-01-01" },
    ]);
  });

  it("refuses (and deletes nothing) for an unknown id, a start, another habit or a lone relapse", async () => {
    const habit = await createHabit(HABIT_DATA, db());
    const other = await createHabit({ ...HABIT_DATA, label: "Other" }, db());
    const first = await log(habit.id, "start", "2024-01-01");
    const r = await log(habit.id, "relapse", "2024-01-05");
    await log(habit.id, "start", "2024-01-05");
    // corrupt import: relapse without its restart
    const lone = await log(habit.id, "relapse", "2024-01-08");
    const before = await remaining();

    for (const [habitId, id] of [
      [habit.id, "9999"],
      [habit.id, first.id],
      [other.id, r.id],
      [habit.id, lone.id],
    ] as const) {
      await expect(deleteHabitRelapse(habitId, id, db())).rejects.toBeInstanceOf(
        RelapseNotDeletableError,
      );
    }
    expect(await remaining()).toEqual(before);
  });
});
