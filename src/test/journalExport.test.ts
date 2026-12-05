// Journal export/import through the real export service and database: a full round trip is
// identical, exports made before the journal still import, and invalid journal data is
// refused without touching the current data.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Capacitor } from "@capacitor/core";
import { Filesystem } from "@capacitor/filesystem";
import {
  addCustomTag,
  archiveCustomTag,
  createHabitWithInitialLog,
  createPositiveHabit,
  getAllHabits,
  getDayNotes,
  recordHabitRelapse,
  saveDayNote,
  saveJournalEntry,
  upsertPositiveHabitLogForDate,
} from "@/db";
import {
  importFromCSV,
  importFromJSON,
  InconsistentImportDataError,
  InvalidImportFileError,
  saveCSVToFolder,
  saveJSONToFolder,
} from "@/services/exportService";
import {
  decryptPayload,
  parseExportPayload,
  type ExportPayload,
} from "@/utils/exportSerialization";
import { relapseJournalTarget } from "@/utils/journal";
import { bootRealDatabase, shutdownRealDatabase } from "@/test/realDatabase";
import type { RealSqliteConn } from "@/test/realSqliteConnection";

const PASSWORD = "correct horse battery";
let conn: RealSqliteConn;

const lastWrittenFile = (): string => {
  const calls = vi.mocked(Filesystem.writeFile).mock.calls;
  return (calls[calls.length - 1]![0] as { data: string }).data;
};

// file: the encrypted file as written; wire: its decrypted JSON, as stored in the file.
async function exportJSON(): Promise<{
  file: string;
  wire: Record<string, unknown[]>;
  payload: ExportPayload;
}> {
  await saveJSONToFolder(PASSWORD);
  const file = lastWrittenFile();
  const { content } = await decryptPayload(file, PASSWORD);
  return {
    file,
    wire: JSON.parse(content) as Record<string, unknown[]>,
    payload: parseExportPayload(content),
  };
}

const withoutDate = (p: ExportPayload) => ({ ...p, exportedAt: null });
const asFile = (content: string) => new File([content], "export.json");

async function seed() {
  const habit = await createHabitWithInitialLog(
    {
      label: "Tabac",
      icon: "M1 1",
      color: "#5b9ec9",
      bgColor: "#e4f0f8",
      startDate: "2026-11-01",
      createdAt: "2026-11-01T08:00:00.000Z",
      isCustom: false,
    },
    "2026-11-01",
  );
  const relapseAt = "2026-11-20T21:15:00+01:00";
  const relapseId = (await recordHabitRelapse(habit.id, relapseAt))!;
  const rain = await addCustomTag("trigger", "pluie");
  const old = await addCustomTag("trigger", "ancien mot");
  await saveJournalEntry(relapseJournalTarget(habit.id, relapseId, relapseAt), {
    tags: [
      { kind: "preset", code: "stress" },
      { kind: "custom", customTagId: rain.id },
      { kind: "custom", customTagId: old.id },
    ],
    note: 'soirée "difficile",\nmais je note',
  });
  await archiveCustomTag(old.id);
  await saveDayNote("habit", habit.id, "2026-11-05", "bonne journée");

  const positive = await createPositiveHabit({
    label: "Course",
    icon: "M1 1",
    color: "#5aaa7e",
    bgColor: "#e3f3ea",
    frequency: "daily",
    reminderTime: "08:00",
    reminderEnabled: false,
    reminderDay: null,
    createdAt: "2026-11-01T08:00:00.000Z",
  });
  const done = await upsertPositiveHabitLogForDate(positive.id, "2026-11-10", "taken");
  const friend = await addCustomTag("motivation", "un ami");
  await saveJournalEntry(
    {
      owner: "positiveHabit",
      ownerId: positive.id,
      date: "2026-11-10",
      entry: { kind: "motivation", id: done.id },
    },
    {
      tags: [
        { kind: "preset", code: "pride" },
        { kind: "custom", customTagId: friend.id },
      ],
      note: "10 km",
    },
  );
  const missed = await upsertPositiveHabitLogForDate(positive.id, "2026-11-11", "missed");
  const job = await addCustomTag("obstacle", "boulot");
  await saveJournalEntry(
    {
      owner: "positiveHabit",
      ownerId: positive.id,
      date: "2026-11-11",
      entry: { kind: "obstacle", id: missed.id },
    },
    {
      tags: [
        { kind: "preset", code: "weather" },
        { kind: "custom", customTagId: job.id },
      ],
      note: "",
    },
  );
  return { habit };
}

beforeEach(async () => {
  conn = await bootRealDatabase();
  vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
  vi.mocked(Filesystem.writeFile).mockClear();
});
afterEach(async () => {
  vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
  await shutdownRealDatabase();
});

describe("journal round trip", () => {
  it("encrypted JSON export then import gives back exactly the same data", async () => {
    await seed();
    const first = await exportJSON();
    expect(first.payload.version).toBe("2");
    expect(first.payload.habitNotes).toHaveLength(2);
    expect(first.payload.customTags).toHaveLength(4);
    expect(first.payload.relapseTriggers).toHaveLength(3);
    expect(first.payload.positiveHabitNotes).toHaveLength(1);
    expect(first.payload.positiveHabitMotivations).toHaveLength(2);
    expect(first.payload.positiveHabitObstacles).toHaveLength(2);

    await conn.execute("DELETE FROM habit_notes");
    await importFromJSON(asFile(first.file), PASSWORD);

    const second = await exportJSON();
    expect(withoutDate(second.payload)).toEqual(withoutDate(first.payload));
  });

  it("CSV export then import gives back exactly the same data", async () => {
    await seed();
    const reference = (await exportJSON()).payload;
    await saveCSVToFolder();
    const csv = lastWrittenFile();

    await importFromCSV(new File([csv], "export.csv"));

    expect(withoutDate((await exportJSON()).payload)).toEqual(withoutDate(reference));
  });

  it("an export made before the journal (version 1) imports without error", async () => {
    await seed();
    const { wire } = await exportJSON();
    const {
      habitNotes: _n,
      positiveHabitNotes: _p,
      customTags: _c,
      relapseTriggers: _r,
      positiveHabitMotivations: _m,
      positiveHabitObstacles: _o,
      ...legacy
    } = wire;

    await importFromJSON(asFile(JSON.stringify({ ...legacy, version: "1" })));

    expect((await getAllHabits()).map((h) => h.label)).toEqual(["Tabac"]);
    for (const table of [
      "habit_notes",
      "custom_tags",
      "relapse_triggers",
      "positive_habit_motivations",
      "positive_habit_obstacles",
    ]) {
      expect((await conn.query(`SELECT COUNT(*) AS n FROM ${table}`)).values[0]).toEqual({ n: 0 });
    }
  });
});

describe("journal import validation", () => {
  type Mutation = (p: Record<string, unknown[]>) => void;
  const relapseId = (p: Record<string, unknown[]>) =>
    (
      p["habitLogs"]!.find((l) => (l as { eventType: string }).eventType === "relapse") as {
        id: string;
      }
    ).id;
  const startId = (p: Record<string, unknown[]>) =>
    (
      p["habitLogs"]!.find((l) => (l as { eventType: string }).eventType === "start") as {
        id: string;
      }
    ).id;
  const words = (n: number, from = 100) =>
    Array.from({ length: n }, (_, i) => ({
      id: String(from + i),
      kind: "trigger",
      label: `mot ${String(i)}`,
      archived: false,
      createdAt: "2026-11-01T00:00:00.000Z",
    }));

  const invalid: [string, Mutation, ErrorConstructor | typeof InvalidImportFileError][] = [
    [
      "unknown preset code",
      (p) => {
        p["relapseTriggers"]!.push({
          entryId: relapseId(p),
          tag: { kind: "preset", code: "ennui" },
        });
      },
      InvalidImportFileError,
    ],
    [
      "word over 30 characters",
      (p) => {
        p["customTags"]!.push({ ...words(1)[0]!, label: "a".repeat(31) });
      },
      InvalidImportFileError,
    ],
    [
      "note over 500 characters",
      (p) => {
        p["habitNotes"]!.push({
          id: "90",
          ownerId: "1",
          date: "2026-11-06",
          text: "a".repeat(501),
          createdAt: "2026-11-06T00:00:00.000Z",
          updatedAt: "2026-11-06T00:00:00.000Z",
        });
      },
      InvalidImportFileError,
    ],
    [
      "more than 10 active words",
      (p) => {
        p["customTags"]!.push(...words(10));
      },
      InconsistentImportDataError,
    ],
    [
      "more than 3 triggers on a relapse",
      (p) => {
        p["relapseTriggers"]!.push({
          entryId: relapseId(p),
          tag: { kind: "preset", code: "anger" },
        });
      },
      InconsistentImportDataError,
    ],
    [
      "a trigger on a start log",
      (p) => {
        p["relapseTriggers"]!.push({ entryId: startId(p), tag: { kind: "preset", code: "anger" } });
      },
      InconsistentImportDataError,
    ],
    [
      "two notes for the same day",
      (p) => {
        p["habitNotes"]!.push({ ...(p["habitNotes"]![0] as object), id: "91" });
      },
      InconsistentImportDataError,
    ],
    [
      "a link to an unknown word",
      (p) => {
        p["positiveHabitMotivations"]!.push({
          entryId: (p["positiveHabitMotivations"]![0] as { entryId: string }).entryId,
          tag: { kind: "custom", customTagId: "999" },
        });
      },
      InconsistentImportDataError,
    ],
  ];

  it.each(invalid)("refuses %s and keeps the current data", async (_case, mutate, errorType) => {
    const { habit } = await seed();
    const { wire, payload } = await exportJSON();
    mutate(wire);

    await expect(importFromJSON(asFile(JSON.stringify(wire)))).rejects.toThrow(errorType);

    expect(withoutDate((await exportJSON()).payload)).toEqual(withoutDate(payload));
    expect(await getDayNotes("habit", habit.id)).toHaveLength(2);
  });

  it("stores SQL-looking text literally", async () => {
    await seed();
    const { wire } = await exportJSON();
    const hostile = "'); DROP TABLE habits;--";
    wire["customTags"]!.push({ ...words(1)[0]!, label: hostile });

    await importFromJSON(asFile(JSON.stringify(wire)));

    expect((await conn.query("SELECT label FROM custom_tags WHERE id = '100'")).values).toEqual([
      { label: hostile },
    ]);
    expect(await getAllHabits()).toHaveLength(1);
  });
});
