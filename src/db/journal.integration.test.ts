// Journal repositories (day notes, custom words, relapse triggers, motivations, obstacles)
// against the app's real database stack on an in-memory SQLite.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bootRealDatabase, shutdownRealDatabase } from "@/test/realDatabase";
import type { RealSqliteConn } from "@/test/realSqliteConnection";
import type { CustomTag, JournalTarget } from "@/types";
import { relapseJournalTarget, type TagSelection } from "@/utils/journal";
import {
  addCustomTag,
  archiveCustomTag,
  createHabitWithInitialLog,
  createPositiveHabit,
  CustomTagLimitError,
  deleteHabit,
  deleteHabitRelapse,
  deletePositiveHabit,
  getCustomTags,
  getDayNotes,
  getEntryTagsByOwner,
  JournalInputError,
  recordHabitRelapse,
  saveDayNote,
  saveJournalEntry,
  upsertPositiveHabitLogForDate,
} from "@/db";

const HABIT = {
  label: "Tabac",
  icon: "M1 1",
  color: "#5b9ec9",
  bgColor: "#e4f0f8",
  startDate: "2026-11-01",
  createdAt: "2026-11-01T08:00:00.000Z",
};
const POSITIVE_HABIT = {
  label: "Course",
  icon: "M1 1",
  color: "#5aaa7e",
  bgColor: "#e3f3ea",
  frequency: "daily" as const,
  reminderTime: "08:00",
  reminderEnabled: false,
  reminderDay: null,
  createdAt: "2026-11-01T08:00:00.000Z",
};
const preset = (code: string): TagSelection => ({ kind: "preset", code });
const custom = (customTagId: string): TagSelection => ({ kind: "custom", customTagId });

let conn: RealSqliteConn;
const count = async (table: string) =>
  ((await conn.query(`SELECT COUNT(*) AS n FROM ${table}`)).values[0] as { n: number }).n;

async function habitWithRelapse() {
  const habit = await createHabitWithInitialLog(HABIT, "2026-11-01");
  const relapseId = await recordHabitRelapse(habit.id, "2026-11-20T21:15:00+01:00");
  if (!relapseId) throw new Error("no relapse id");
  return {
    habit,
    relapseId,
    target: relapseJournalTarget(habit.id, relapseId, "2026-11-20T21:15:00+01:00"),
  };
}

beforeEach(async () => {
  conn = await bootRealDatabase();
});
afterEach(async () => {
  await shutdownRealDatabase();
});

describe("day notes", () => {
  it("keeps a single note per (habit, day): saving again updates it", async () => {
    const habit = await createHabitWithInitialLog(HABIT, "2026-11-01");
    await saveDayNote("habit", habit.id, "2026-11-05", "first");
    await saveDayNote("habit", habit.id, "2026-11-05", "  second  ");
    await saveDayNote("habit", habit.id, "2026-11-06", "other day");

    const notes = await getDayNotes("habit", habit.id);
    expect(notes.map((n) => [n.date, n.text])).toEqual([
      ["2026-11-05", "second"],
      ["2026-11-06", "other day"],
    ]);
  });

  it("the database itself refuses a second note for the same day", async () => {
    const habit = await createHabitWithInitialLog(HABIT, "2026-11-01");
    await saveDayNote("habit", habit.id, "2026-11-05", "first");
    await expect(
      conn.run(
        "INSERT INTO habit_notes (habit_id, date, text, created_at, updated_at) VALUES (?, ?, 'x', 'n', 'n')",
        [habit.id, "2026-11-05"],
      ),
    ).rejects.toThrow(/UNIQUE/);
  });

  it("accepts 500 characters, refuses 501 without writing anything", async () => {
    const habit = await createHabitWithInitialLog(HABIT, "2026-11-01");
    await saveDayNote("habit", habit.id, "2026-11-05", "a".repeat(500));
    await expect(saveDayNote("habit", habit.id, "2026-11-05", "b".repeat(501))).rejects.toThrow(
      JournalInputError,
    );
    expect((await getDayNotes("habit", habit.id))[0]?.text).toBe("a".repeat(500));
  });

  it("an emptied note is deleted", async () => {
    const habit = await createHabitWithInitialLog(HABIT, "2026-11-01");
    await saveDayNote("habit", habit.id, "2026-11-05", "something");
    expect(await saveDayNote("habit", habit.id, "2026-11-05", "   ")).toBeNull();
    expect(await getDayNotes("habit", habit.id)).toEqual([]);
  });

  it("the error raised on invalid input never carries the user's text", async () => {
    const habit = await createHabitWithInitialLog(HABIT, "2026-11-01");
    const secret = `private ${"x".repeat(500)}`;
    const error: unknown = await saveDayNote("habit", habit.id, "2026-11-05", secret).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(JournalInputError);
    expect((error as Error).message).not.toContain("private");
  });
});

describe("custom words", () => {
  it("ignores duplicates regardless of case and accents", async () => {
    const first = await addCustomTag("trigger", "  Énervé   au travail ");
    const again = await addCustomTag("trigger", "enerve AU TRAVAIL");
    expect(again.id).toBe(first.id);
    expect(first.label).toBe("Énervé au travail");
    expect(await count("custom_tags")).toBe(1);
  });

  it("refuses empty and over-30-character words", async () => {
    await expect(addCustomTag("trigger", "   ")).rejects.toThrow(JournalInputError);
    await expect(addCustomTag("trigger", "a".repeat(31))).rejects.toThrow(JournalInputError);
    await expect(addCustomTag("trigger", "a".repeat(30))).resolves.toMatchObject({
      archived: false,
    });
  });

  it("caps the personal list at 10 active words per kind", async () => {
    for (let i = 0; i < 10; i++) await addCustomTag("trigger", `word ${String(i)}`);
    await expect(addCustomTag("trigger", "eleventh")).rejects.toThrow(CustomTagLimitError);
    // the other list is independent
    await expect(addCustomTag("motivation", "eleventh")).resolves.toMatchObject({
      kind: "motivation",
    });
    // an existing word is still returned at the cap
    await expect(addCustomTag("trigger", "WORD 3")).resolves.toMatchObject({ label: "word 3" });
  });

  it("soft delete: an archived word leaves the suggestions, stays on past relapses, and frees a slot", async () => {
    const { habit, target } = await habitWithRelapse();
    const tags: CustomTag[] = [];
    for (let i = 0; i < 10; i++) tags.push(await addCustomTag("trigger", `word ${String(i)}`));
    await saveJournalEntry(target, { tags: [custom(tags[0]!.id)], note: "" });

    await archiveCustomTag(tags[0]!.id);

    const listed = await getCustomTags("trigger");
    expect(listed.filter((t) => !t.archived)).toHaveLength(9);
    expect(listed.find((t) => t.id === tags[0]!.id)?.archived).toBe(true);
    expect(await getEntryTagsByOwner("trigger", habit.id)).toEqual({
      [target.entry!.id]: [custom(tags[0]!.id)],
    });
    await expect(addCustomTag("trigger", "new one")).resolves.toMatchObject({ archived: false });
  });

  it("adding an archived word again restores it", async () => {
    const tag = await addCustomTag("trigger", "Pluie");
    await archiveCustomTag(tag.id);
    const restored = await addCustomTag("trigger", "pluie");
    expect(restored).toMatchObject({ id: tag.id, archived: false });
  });

  it("lists the most used words first", async () => {
    const { habit } = await habitWithRelapse();
    const rare = await addCustomTag("trigger", "rare");
    const often = await addCustomTag("trigger", "often");
    for (const at of ["2026-11-22T10:00:00+01:00", "2026-11-24T10:00:00+01:00"]) {
      const id = await recordHabitRelapse(habit.id, at);
      await saveJournalEntry(relapseJournalTarget(habit.id, id!, at), {
        tags: [custom(often.id)],
        note: "",
      });
    }
    expect((await getCustomTags("trigger")).map((t) => t.label)).toEqual(["often", rare.label]);
  });
});

describe("relapse triggers", () => {
  it("saves up to three triggers and the note of the relapse's day in one go", async () => {
    const { habit, target } = await habitWithRelapse();
    const own = await addCustomTag("trigger", "pluie");
    await saveJournalEntry(target, {
      tags: [preset("stress"), preset("fatigue"), custom(own.id)],
      note: "soirée difficile",
    });

    expect(await getEntryTagsByOwner("trigger", habit.id)).toEqual({
      [target.entry!.id]: [preset("stress"), preset("fatigue"), custom(own.id)],
    });
    expect((await getDayNotes("habit", habit.id)).map((n) => [n.date, n.text])).toEqual([
      ["2026-11-20", "soirée difficile"],
    ]);
  });

  it("stores the stable code, never a translated label", async () => {
    const { target } = await habitWithRelapse();
    await saveJournalEntry(target, { tags: [preset("social_context")], note: "" });
    expect((await conn.query("SELECT preset_code FROM relapse_triggers")).values).toEqual([
      { preset_code: "social_context" },
    ]);
  });

  it("refuses a fourth trigger, unknown codes, duplicates and another kind's words, writing nothing", async () => {
    const { target } = await habitWithRelapse();
    const motivationWord = await addCustomTag("motivation", "fierté");
    const invalid: TagSelection[][] = [
      [preset("stress"), preset("fatigue"), preset("anger"), preset("sadness")],
      [preset("ennui")],
      [preset("pride")],
      [preset("stress"), preset("stress")],
      [custom(motivationWord.id)],
      [custom("999")],
    ];
    for (const tags of invalid) {
      await expect(saveJournalEntry(target, { tags, note: "kept?" })).rejects.toThrow(
        JournalInputError,
      );
    }
    expect(await count("relapse_triggers")).toBe(0);
    expect(await count("habit_notes")).toBe(0);
  });

  it("can only be attached to a relapse of the same habit", async () => {
    const { habit, target } = await habitWithRelapse();
    const startId = String(
      (
        (await conn.query("SELECT id FROM habit_logs WHERE event_type = 'start' LIMIT 1"))
          .values[0] as {
          id: number;
        }
      ).id,
    );
    const other = await createHabitWithInitialLog({ ...HABIT, label: "Sucre" }, "2026-11-01");
    const onStart: JournalTarget = { ...target, entry: { kind: "trigger", id: startId } };
    const otherHabit: JournalTarget = { ...target, ownerId: other.id };
    const wrongKind: JournalTarget = {
      ...target,
      entry: { kind: "motivation", id: target.entry!.id },
    };
    for (const bad of [onStart, otherHabit, wrongKind]) {
      await expect(saveJournalEntry(bad, { tags: [preset("stress")], note: "" })).rejects.toThrow(
        JournalInputError,
      );
    }
    expect(await getEntryTagsByOwner("trigger", habit.id)).toEqual({});
  });

  it("saving again replaces the previous triggers", async () => {
    const { habit, target } = await habitWithRelapse();
    await saveJournalEntry(target, { tags: [preset("stress"), preset("anger")], note: "" });
    await saveJournalEntry(target, { tags: [preset("boredom")], note: "" });
    expect(await getEntryTagsByOwner("trigger", habit.id)).toEqual({
      [target.entry!.id]: [preset("boredom")],
    });
  });

  it("undoing or deleting the relapse removes its triggers, not the day note", async () => {
    const { habit, relapseId, target } = await habitWithRelapse();
    await saveJournalEntry(target, { tags: [preset("stress")], note: "noted" });
    await deleteHabitRelapse(habit.id, relapseId);
    expect(await count("relapse_triggers")).toBe(0);
    expect(await getDayNotes("habit", habit.id)).toHaveLength(1);
  });
});

describe("cascade", () => {
  it("deleting a habit deletes its notes and triggers, keeping the personal words", async () => {
    const { habit, target } = await habitWithRelapse();
    const own = await addCustomTag("trigger", "pluie");
    await saveJournalEntry(target, { tags: [custom(own.id)], note: "noted" });
    const kept = await createHabitWithInitialLog({ ...HABIT, label: "Sucre" }, "2026-11-01");
    await saveDayNote("habit", kept.id, "2026-11-03", "kept");

    await deleteHabit(habit.id);

    expect(await count("relapse_triggers")).toBe(0);
    expect(await getDayNotes("habit", habit.id)).toEqual([]);
    expect(await getDayNotes("habit", kept.id)).toHaveLength(1);
    expect(await count("custom_tags")).toBe(1);
  });

  it("deleting a positive habit deletes its notes and motivations", async () => {
    const positive = await createPositiveHabit(POSITIVE_HABIT);
    const log = await upsertPositiveHabitLogForDate(positive.id, "2026-11-10", "taken");
    await saveJournalEntry(
      {
        owner: "positiveHabit",
        ownerId: positive.id,
        date: "2026-11-10",
        entry: { kind: "motivation", id: log.id },
      },
      { tags: [preset("pride")], note: "great run" },
    );

    await deletePositiveHabit(positive.id);

    expect(await count("positive_habit_motivations")).toBe(0);
    expect(await count("positive_habit_notes")).toBe(0);
  });
});

describe("positive habit motivations", () => {
  it("only attach to a done day and disappear when the day is no longer done", async () => {
    const positive = await createPositiveHabit(POSITIVE_HABIT);
    const missed = await upsertPositiveHabitLogForDate(positive.id, "2026-11-10", "missed");
    const target: JournalTarget = {
      owner: "positiveHabit",
      ownerId: positive.id,
      date: "2026-11-10",
      entry: { kind: "motivation", id: missed.id },
    };
    await expect(saveJournalEntry(target, { tags: [preset("energy")], note: "" })).rejects.toThrow(
      JournalInputError,
    );

    await upsertPositiveHabitLogForDate(positive.id, "2026-11-10", "taken");
    await saveJournalEntry(target, { tags: [preset("energy")], note: "felt good" });
    expect(await getEntryTagsByOwner("motivation", positive.id)).toEqual({
      [missed.id]: [preset("energy")],
    });

    await upsertPositiveHabitLogForDate(positive.id, "2026-11-10", "missed");
    expect(await getEntryTagsByOwner("motivation", positive.id)).toEqual({});
    expect(await getDayNotes("positiveHabit", positive.id)).toHaveLength(1);
  });
});

describe("positive habit obstacles", () => {
  it("only attach to a missed day, with their own words, and go when the day is done", async () => {
    const positive = await createPositiveHabit(POSITIVE_HABIT);
    const log = await upsertPositiveHabitLogForDate(positive.id, "2026-11-12", "taken");
    const target: JournalTarget = {
      owner: "positiveHabit",
      ownerId: positive.id,
      date: "2026-11-12",
      entry: { kind: "obstacle", id: log.id },
    };
    await expect(saveJournalEntry(target, { tags: [preset("weather")], note: "" })).rejects.toThrow(
      JournalInputError,
    );

    await upsertPositiveHabitLogForDate(positive.id, "2026-11-12", "missed");
    const motivationWord = await addCustomTag("motivation", "boulot");
    await expect(
      saveJournalEntry(target, { tags: [custom(motivationWord.id)], note: "" }),
    ).rejects.toThrow(JournalInputError);
    await expect(saveJournalEntry(target, { tags: [preset("pride")], note: "" })).rejects.toThrow(
      JournalInputError,
    );

    const job = await addCustomTag("obstacle", "boulot");
    await saveJournalEntry(target, { tags: [preset("weather"), custom(job.id)], note: "" });
    expect(await getEntryTagsByOwner("obstacle", positive.id)).toEqual({
      [log.id]: [preset("weather"), custom(job.id)],
    });
    expect((await getCustomTags("obstacle")).map((t) => t.label)).toEqual(["boulot"]);

    await upsertPositiveHabitLogForDate(positive.id, "2026-11-12", "taken");
    expect(await getEntryTagsByOwner("obstacle", positive.id)).toEqual({});
  });

  it("are deleted with their positive habit", async () => {
    const positive = await createPositiveHabit(POSITIVE_HABIT);
    const log = await upsertPositiveHabitLogForDate(positive.id, "2026-11-12", "missed");
    await saveJournalEntry(
      {
        owner: "positiveHabit",
        ownerId: positive.id,
        date: "2026-11-12",
        entry: { kind: "obstacle", id: log.id },
      },
      { tags: [preset("illness")], note: "" },
    );

    await deletePositiveHabit(positive.id);

    expect(await count("positive_habit_obstacles")).toBe(0);
  });
});
