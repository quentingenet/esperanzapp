// Upgrading an existing v1.5.0 install: the journal tables are added on startup, existing data
// is untouched, and running the schema again changes nothing.
import { afterEach, describe, expect, it } from "vitest";
import type { SQLiteDBConnection } from "@capacitor-community/sqlite";
import { runSchema } from "@/db/schema";
import { getAllHabits, getAllHabitLogs, saveJournalEntry } from "@/db";
import { bootRealDatabase, shutdownRealDatabase } from "@/test/realDatabase";
import { createRealSqliteConnection, type RealSqliteConn } from "@/test/realSqliteConnection";
import { MIGRATIONS_V1_5_0, SCHEMA_V1_5_0 } from "./fixtures/schema.v1_5_0";

const JOURNAL_TABLES = [
  "custom_tags",
  "habit_notes",
  "positive_habit_motivations",
  "positive_habit_notes",
  "relapse_triggers",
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
    INSERT INTO habits (id, label, icon, color, bg_color, start_date, created_at, sort_index, is_custom)
      VALUES (1, 'Tabac', 'M1 1', '#5b9ec9', '#e4f0f8', '2026-10-01', '2026-10-01T08:00:00.000Z', 0, 0);
    INSERT INTO habit_logs (id, habit_id, event_type, event_date) VALUES
      (1, 1, 'start', '2026-10-01'),
      (2, 1, 'relapse', '2026-10-20T21:00:00+02:00'),
      (3, 1, 'start', '2026-10-20T21:00:00+02:00');
  `);
  return conn;
}

const tableNames = async (conn: RealSqliteConn) =>
  (
    await conn.query("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
  ).values.map((r) => r["name"] as string);

afterEach(async () => {
  await shutdownRealDatabase();
});

describe("migration from the v1.5.0 schema", () => {
  it("adds the journal tables and keeps the existing data", async () => {
    const conn = await v150Install();
    expect(await tableNames(conn)).not.toContain("habit_notes");

    await bootRealDatabase(conn);

    expect(await tableNames(conn)).toEqual(expect.arrayContaining(JOURNAL_TABLES));
    expect((await getAllHabits()).map((h) => h.label)).toEqual(["Tabac"]);
    expect((await getAllHabitLogs()).map((l) => l.id)).toEqual(["1", "2", "3"]);
  });

  it("the upgraded database accepts journal data on an existing relapse", async () => {
    const conn = await v150Install();
    await bootRealDatabase(conn);

    await saveJournalEntry(
      { owner: "habit", ownerId: "1", date: "2026-10-20", entry: { kind: "trigger", id: "2" } },
      { tags: [{ kind: "preset", code: "stress" }], note: "old relapse, new note" },
    );

    expect(
      (await conn.query("SELECT relapse_id, preset_code FROM relapse_triggers")).values,
    ).toEqual([{ relapse_id: 2, preset_code: "stress" }]);
  });

  it("running the schema again on every startup is a no-op", async () => {
    const conn = await v150Install();
    await bootRealDatabase(conn);
    const before = (await conn.query("SELECT type, name, sql FROM sqlite_master ORDER BY name"))
      .values;

    await runSchema(conn as unknown as SQLiteDBConnection);

    expect(
      (await conn.query("SELECT type, name, sql FROM sqlite_master ORDER BY name")).values,
    ).toEqual(before);
  });
});
