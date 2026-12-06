import { describe, expect, it } from "vitest";
import type { PositiveHabit, PositiveHabitLog, TreatmentStatus } from "@/types";
import {
  computePositiveStreak,
  getPositiveStreakStats,
  legacyThresholdFromTakenCount,
} from "./positiveStreak";

const daily: PositiveHabit = {
  id: "1",
  label: "Run",
  icon: "M",
  color: "#000000",
  bgColor: "#ffffff",
  frequency: "daily",
  reminderTime: "08:00",
  reminderEnabled: false,
  reminderDay: null,
  createdAt: "2024-01-01T08:00:00.000Z",
};

function logs(entries: Record<string, TreatmentStatus>): PositiveHabitLog[] {
  return Object.entries(entries).map(([day, status], i) => ({
    id: String(i + 1),
    positiveHabitId: "1",
    scheduledAt: day,
    status,
  }));
}

describe("computePositiveStreak — daily", () => {
  it("counts consecutive successes", () => {
    const l = logs({ "2024-01-01": "taken", "2024-01-02": "taken", "2024-01-03": "taken" });
    expect(computePositiveStreak(daily, l, "2024-01-03")).toEqual({ current: 3, longest: 3 });
  });

  it("an explicit miss resets the current streak but keeps the record", () => {
    const l = logs({
      "2024-01-01": "taken",
      "2024-01-02": "taken",
      "2024-01-03": "taken",
      "2024-01-04": "missed",
      "2024-01-05": "taken",
    });
    expect(computePositiveStreak(daily, l, "2024-01-05")).toEqual({ current: 1, longest: 3 });
  });

  it("a past day never checked breaks the streak", () => {
    const l = logs({ "2024-01-01": "taken", "2024-01-03": "taken" });
    expect(computePositiveStreak(daily, l, "2024-01-03")).toEqual({ current: 1, longest: 1 });
  });

  it("a pending past day breaks the streak like an unchecked one", () => {
    const l = logs({ "2024-01-01": "taken", "2024-01-02": "pending", "2024-01-03": "taken" });
    expect(computePositiveStreak(daily, l, "2024-01-03").current).toBe(1);
  });

  it("today not yet checked keeps the streak alive", () => {
    const l = logs({ "2024-01-01": "taken", "2024-01-02": "taken" });
    expect(computePositiveStreak(daily, l, "2024-01-03")).toEqual({ current: 2, longest: 2 });
  });

  it("today explicitly missed breaks the streak", () => {
    const l = logs({ "2024-01-01": "taken", "2024-01-02": "taken", "2024-01-03": "missed" });
    expect(computePositiveStreak(daily, l, "2024-01-03").current).toBe(0);
  });

  it("yesterday not checked breaks it, even with today still open", () => {
    const l = logs({ "2024-01-01": "taken" });
    expect(computePositiveStreak(daily, l, "2024-01-03")).toEqual({ current: 0, longest: 1 });
  });

  it("days logged before the creation date count (back-filled history)", () => {
    const l = logs({ "2023-12-30": "taken", "2023-12-31": "taken", "2024-01-01": "taken" });
    expect(computePositiveStreak(daily, l, "2024-01-01").current).toBe(3);
  });

  it("logs dated after today are ignored", () => {
    const l = logs({ "2024-01-01": "taken", "2024-01-05": "missed" });
    expect(computePositiveStreak(daily, l, "2024-01-01").current).toBe(1);
  });

  it("no logs: zero", () => {
    expect(computePositiveStreak(daily, [], "2024-01-10")).toEqual({ current: 0, longest: 0 });
  });
});

describe("computePositiveStreak — weekly", () => {
  // 2024-01-01 is a Monday (getDay() === 1).
  const weekly: PositiveHabit = { ...daily, frequency: "weekly", reminderDay: 1 };

  it("only scheduled days matter: days in between don't break the streak", () => {
    const l = logs({ "2024-01-01": "taken", "2024-01-08": "taken", "2024-01-15": "taken" });
    expect(computePositiveStreak(weekly, l, "2024-01-17")).toEqual({ current: 3, longest: 3 });
  });

  it("an unchecked scheduled week breaks the streak", () => {
    const l = logs({ "2024-01-01": "taken", "2024-01-15": "taken" });
    expect(computePositiveStreak(weekly, l, "2024-01-17")).toEqual({ current: 1, longest: 1 });
  });

  it("this week's occurrence still open today keeps the streak", () => {
    const l = logs({ "2024-01-01": "taken", "2024-01-08": "taken" });
    expect(computePositiveStreak(weekly, l, "2024-01-15").current).toBe(2);
  });
});

describe("computePositiveStreak — monthly", () => {
  it("handles the last day of the month (reminderDay 0)", () => {
    const monthly: PositiveHabit = { ...daily, frequency: "monthly", reminderDay: 0 };
    const l = logs({ "2024-01-31": "taken", "2024-02-29": "taken", "2024-03-31": "taken" });
    expect(computePositiveStreak(monthly, l, "2024-04-10").current).toBe(3);
  });

  it("an unchecked month breaks the streak", () => {
    const monthly: PositiveHabit = { ...daily, frequency: "monthly", reminderDay: 15 };
    const l = logs({ "2024-01-15": "taken", "2024-03-15": "taken" });
    expect(computePositiveStreak(monthly, l, "2024-03-20")).toEqual({ current: 1, longest: 1 });
  });
});

describe("computePositiveStreak — frequency changed", () => {
  it("old daily logs still count after switching to weekly", () => {
    const weekly: PositiveHabit = { ...daily, frequency: "weekly", reminderDay: 1 };
    // Daily logs Tue–Sun (off-schedule for the new weekly rule), then Monday the 8th.
    const l = logs({
      "2024-01-01": "taken",
      "2024-01-02": "taken",
      "2024-01-03": "taken",
      "2024-01-08": "taken",
    });
    expect(computePositiveStreak(weekly, l, "2024-01-08").current).toBe(4);
  });
});

describe("legacyThresholdFromTakenCount", () => {
  it.each([
    [0, 0],
    [1, 1],
    [2, 1],
    [7, 7],
    [24, 14],
    [25, 25],
  ])("%i completions → level %i", (count, level) => {
    expect(legacyThresholdFromTakenCount(count)).toBe(level);
  });
});

describe("getPositiveStreakStats", () => {
  it("unlocks on the record streak", () => {
    const l = logs({ "2024-01-01": "taken", "2024-01-02": "taken", "2024-01-03": "missed" });
    expect(getPositiveStreakStats(daily, l, "2024-01-03")).toEqual({
      current: 0,
      longest: 2,
      legacyUnlockedThreshold: 0,
      unlockedValue: 2,
    });
  });

  it("grandfathered badges stay unlocked until the record beats them", () => {
    const habit = { ...daily, legacyUnlockedThreshold: 7 };
    const l = logs({ "2024-01-01": "taken", "2024-01-02": "taken" });
    expect(getPositiveStreakStats(habit, l, "2024-01-02").unlockedValue).toBe(7);
  });

  it("the record takes over once it beats the grandfathered level", () => {
    const habit = { ...daily, legacyUnlockedThreshold: 1 };
    const l = logs({ "2024-01-01": "taken", "2024-01-02": "taken", "2024-01-03": "taken" });
    expect(getPositiveStreakStats(habit, l, "2024-01-03").unlockedValue).toBe(3);
  });
});
