// The main history screens show, discreetly, the words attached to relapses and done days.
import { render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { i18n as I18n } from "i18next";
import { I18nextProvider } from "react-i18next";
import { BuildHistoryTab } from "@/components/home/BuildHistoryTab";
import { ReduceHistoryTab } from "@/components/home/ReduceHistoryTab";
import {
  addCustomTag,
  archiveCustomTag,
  createHabitWithInitialLog,
  createPositiveHabit,
  recordHabitRelapse,
  saveJournalEntry,
  upsertPositiveHabitLogForDate,
} from "@/db";
import { relapseJournalTarget } from "@/utils/journal";
import { bootRealDatabase, shutdownRealDatabase } from "./realDatabase";
import { createTestI18n } from "./testI18n";

let i18n: I18n;
const renderWithI18n = (ui: React.ReactNode) =>
  render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);

beforeAll(async () => {
  i18n = await createTestI18n();
});
beforeEach(async () => {
  await bootRealDatabase();
});
afterEach(async () => {
  await shutdownRealDatabase();
});

describe("main history", () => {
  it("lists a relapse's triggers under it, archived words included", async () => {
    const habit = await createHabitWithInitialLog(
      {
        label: "Tabac",
        icon: "M1 1",
        color: "#5b9ec9",
        bgColor: "#e4f0f8",
        startDate: "2026-11-01",
        createdAt: "2026-11-01T08:00:00.000Z",
      },
      "2026-11-01",
    );
    const at = "2026-11-20T21:15:00+01:00";
    const relapseId = (await recordHabitRelapse(habit.id, at))!;
    const rain = await addCustomTag("trigger", "pluie");
    await saveJournalEntry(relapseJournalTarget(habit.id, relapseId, at), {
      tags: [
        { kind: "preset", code: "stress" },
        { kind: "custom", customTagId: rain.id },
      ],
      note: "",
    });
    await archiveCustomTag(rain.id);

    renderWithI18n(<ReduceHistoryTab />);

    expect(await screen.findByText("stress - pluie")).toBeInTheDocument();
  });

  it("lists a done day's motivations and a missed day's obstacles under them", async () => {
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
    const missed = await upsertPositiveHabitLogForDate(positive.id, "2026-11-11", "missed");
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
          { kind: "preset", code: "energy" },
        ],
        note: "",
      },
    );

    await saveJournalEntry(
      {
        owner: "positiveHabit",
        ownerId: positive.id,
        date: "2026-11-11",
        entry: { kind: "obstacle", id: missed.id },
      },
      { tags: [{ kind: "preset", code: "lack_of_time" }], note: "" },
    );

    renderWithI18n(<BuildHistoryTab />);

    const line = await screen.findByText("fierté - énergie");
    expect(line.tagName).not.toBe("H6");
    expect(screen.getByText("manque de temps")).toBeInTheDocument();
  });
});
