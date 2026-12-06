// v1.5.3 switched positive-habit milestones from cumulative completions to consecutive
// successes. Upgrading an install, or importing a backup made before, must never take a badge
// back: the level reached under the old rules is frozen in legacy_unlocked_threshold.
import { afterEach, describe, expect, it } from "vitest";
import { getAllPositiveHabits, getPositiveHabitLogsByPositiveHabitId } from "@/db";
import { runSchema } from "@/db/schema";
import { importFromCSV, importFromJSON } from "@/services/exportService";
import { buildExportPayload, payloadToCSV } from "@/utils/exportSerialization";
import { getPositiveStreakStats } from "@/utils/positiveStreak";
import { bootRealDatabase, shutdownRealDatabase } from "@/test/realDatabase";
import { createRealSqliteConnection, type RealSqliteConn } from "@/test/realSqliteConnection";
import type { PositiveHabit, PositiveHabitLog } from "@/types";
import { MIGRATIONS_V1_5_0, SCHEMA_V1_5_0 } from "./fixtures/schema.v1_5_0";

// 7 successes, never more than 2 in a row: Roots (7) under the old rules, 2 as a streak.
const SCATTERED_DAYS = [
  "2026-10-01",
  "2026-10-02",
  "2026-10-04",
  "2026-10-05",
  "2026-10-07",
  "2026-10-08",
  "2026-10-10",
];

async function v150Install(): Promise<RealSqliteConn> {
  const conn = await createRealSqliteConnection();
  for (const sql of SCHEMA_V1_5_0) await conn.execute(sql);
  for (const name of MIGRATIONS_V1_5_0) {
    await conn.run("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)", [
      name,
      "2026-11-01T00:00:00.000Z",
    ]);
  }
  await conn.execute(`
    INSERT INTO positive_habits (id, label, icon, color, bg_color, frequency, reminder_time, reminder_enabled, reminder_day, created_at, sort_index, is_custom) VALUES
      (1, 'Course', 'M1 1', '#2e7d32', '#e8f5e9', 'daily', '08:00', 0, NULL, '2026-10-01T08:00:00.000Z', 0, 1),
      (2, 'Lecture', 'M1 1', '#2e7d32', '#e8f5e9', 'daily', '08:00', 0, NULL, '2026-10-01T08:00:00.000Z', 1, 1);
  `);
  for (const [i, day] of SCATTERED_DAYS.entries()) {
    await conn.run(
      "INSERT INTO positive_habit_logs (id, positive_habit_id, scheduled_at, status) VALUES (?, 1, ?, 'taken')",
      [i + 1, day],
    );
  }
  await conn.run(
    "INSERT INTO positive_habit_logs (id, positive_habit_id, scheduled_at, status) VALUES (100, 2, '2026-10-01', 'missed')",
  );
  return conn;
}

const byLabel = async () =>
  Object.fromEntries((await getAllPositiveHabits()).map((h) => [h.label, h]));

afterEach(async () => {
  await shutdownRealDatabase();
});

describe("upgrading a v1.5.0 install", () => {
  it("freezes each habit's badge level from its cumulative count", async () => {
    await bootRealDatabase(await v150Install());
    const habits = await byLabel();
    expect(habits["Course"]?.legacyUnlockedThreshold).toBe(7);
    expect(habits["Lecture"]?.legacyUnlockedThreshold).toBe(0);
  });

  it("keeps the old badges unlocked although the streak itself is shorter", async () => {
    await bootRealDatabase(await v150Install());
    const course = (await byLabel())["Course"]!;
    const logs = await getPositiveHabitLogsByPositiveHabitId(course.id);
    const stats = getPositiveStreakStats(course, logs, "2026-10-10");
    expect(stats.longest).toBe(2);
    expect(stats.unlockedValue).toBe(7);
  });

  it("freezes the level only once: later successes go through the streak, not the count", async () => {
    const conn = await v150Install();
    await bootRealDatabase(conn);
    for (const [i, day] of ["2026-10-11", "2026-10-12", "2026-10-13"].entries()) {
      await conn.run(
        "INSERT INTO positive_habit_logs (id, positive_habit_id, scheduled_at, status) VALUES (?, 1, ?, 'taken')",
        [50 + i, day],
      );
    }
    // 10 cumulative successes now, but the frozen level must not move.
    await runSchema(conn as never);
    expect((await byLabel())["Course"]?.legacyUnlockedThreshold).toBe(7);
  });
});

describe("importing a backup made before v1.5.3", () => {
  const habit: PositiveHabit = {
    id: "1",
    label: "Course",
    icon: "M1 1",
    color: "#2e7d32",
    bgColor: "#e8f5e9",
    frequency: "daily",
    reminderTime: "08:00",
    reminderEnabled: false,
    reminderDay: null,
    createdAt: "2026-10-01T08:00:00.000Z",
    isCustom: true,
  };
  const logs: PositiveHabitLog[] = SCATTERED_DAYS.map((day, i) => ({
    id: String(i + 1),
    positiveHabitId: "1",
    scheduledAt: day,
    status: "taken",
  }));
  // An old app never wrote legacyUnlockedThreshold (habit above has none).
  const oldPayload = buildExportPayload([], [], [], [], null, [habit], logs);

  it("JSON: restores the badges the backup had under the old rules", async () => {
    await bootRealDatabase();
    await importFromJSON(new File([JSON.stringify(oldPayload)], "old.json"));
    expect((await byLabel())["Course"]?.legacyUnlockedThreshold).toBe(7);
  });

  it("CSV: restores the badges the backup had under the old rules", async () => {
    await bootRealDatabase();
    const csv = payloadToCSV(oldPayload).replace(
      /\n\nPOSITIVE_HABIT_LEGACY_GRADES\n[^]*?(?=\n\n|$)/,
      "",
    );
    expect(csv).not.toContain("POSITIVE_HABIT_LEGACY_GRADES");
    await importFromCSV(new File([csv], "old.csv"));
    expect((await byLabel())["Course"]?.legacyUnlockedThreshold).toBe(7);
  });
});
