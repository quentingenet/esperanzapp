// Characterization tests: freeze the streak statistics produced for data recorded before
// v1.3.0 (habit_logs.event_date stored as a bare YYYY-MM-DD). Real users have such data;
// these numbers must never change, at any hour of the day, including around DST switches.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useHabitLogs } from "@/hooks/useHabitLogs";
import { getAllHabitLogs } from "@/db";
import type { HabitLog, HabitStats } from "@/types";

vi.mock("@/db", () => ({
  getHabitLogsByHabitId: vi.fn(),
  getAllHabitLogs: vi.fn().mockResolvedValue([]),
  recordHabitRelapse: vi.fn(),
}));

let seq = 0;
const log = (habitId: string, eventType: "start" | "relapse", eventDate: string): HabitLog => ({
  id: String(++seq),
  habitId,
  eventType,
  eventDate,
});

// Habit "1": two relapses, still going. Habit "2": started today. Habit "3": relapse on the
// day it started, then going. Habit "4": relapsed today.
const LEGACY_LOGS: HabitLog[] = [
  log("1", "start", "2024-01-01"),
  log("1", "relapse", "2024-01-05"),
  log("1", "start", "2024-01-05"),
  log("1", "relapse", "2024-01-20"),
  log("1", "start", "2024-01-20"),
  log("2", "start", "2024-02-10"),
  log("3", "start", "2024-02-01"),
  log("3", "relapse", "2024-02-01"),
  log("3", "start", "2024-02-01"),
  log("4", "start", "2024-01-10"),
  log("4", "relapse", "2024-02-10"),
  log("4", "start", "2024-02-10"),
];

const EXPECTED: Record<string, HabitStats> = {
  "1": {
    currentStreak: 21,
    longestStreak: 21,
    totalRelapses: 2,
    averageStreak: 13,
    startDate: "2024-01-01",
    lastRelapseDate: "2024-01-20",
    currentStreakStart: "2024-01-20",
  },
  "2": {
    currentStreak: 0,
    longestStreak: 0,
    totalRelapses: 0,
    averageStreak: 0,
    startDate: "2024-02-10",
    lastRelapseDate: null,
    currentStreakStart: "2024-02-10",
  },
  // Known pre-existing quirk, frozen on purpose: a relapse on the very first day of a habit
  // sorts before that day's first "start" (EVENT_ORDER) and is therefore ignored.
  "3": {
    currentStreak: 9,
    longestStreak: 9,
    totalRelapses: 0,
    averageStreak: 9,
    startDate: "2024-02-01",
    lastRelapseDate: null,
    currentStreakStart: "2024-02-01",
  },
  "4": {
    currentStreak: 0,
    longestStreak: 31,
    totalRelapses: 1,
    averageStreak: 16,
    startDate: "2024-01-10",
    lastRelapseDate: "2024-02-10",
    currentStreakStart: "2024-02-10",
  },
};

async function statsAt(now: Date, logs: HabitLog[], ids: string[]) {
  vi.setSystemTime(now);
  vi.mocked(getAllHabitLogs).mockResolvedValue(logs);
  const { result } = renderHook(() => useHabitLogs());
  let stats: Record<string, HabitStats> = {};
  await act(async () => {
    stats = await result.current.getStatsBatch(ids);
  });
  return stats;
}

describe("legacy (date-only) streak statistics are frozen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["00:00:00", 0, 0, 0],
    ["00:01", 0, 1, 0],
    ["12:00", 12, 0, 0],
    ["23:59:59", 23, 59, 59],
  ])("same stats at %s local time", async (_label, h, m, s) => {
    const stats = await statsAt(new Date(2024, 1, 10, h, m, s), LEGACY_LOGS, ["1", "2", "3", "4"]);
    expect(stats).toEqual(EXPECTED);
  });

  // In a DST-observing zone (CI/dev run in Europe/Paris), these hours sit right after the
  // switch: a naive "elapsed ms / 86_400_000" would be off by one here.
  it.each([
    // spring forward (last Sunday of March 2024 = 31st): 31 calendar days
    ["2024-03-01", new Date(2024, 3, 1, 0, 30), 31],
    ["2024-03-01", new Date(2024, 3, 1, 23, 59), 31],
    ["2024-03-30", new Date(2024, 2, 31, 0, 30), 1],
    ["2024-03-30", new Date(2024, 2, 31, 23, 30), 1],
    // fall back (last Sunday of October 2024 = 27th): 31 calendar days
    ["2024-10-01", new Date(2024, 10, 1, 0, 30), 31],
    ["2024-10-01", new Date(2024, 10, 1, 23, 30), 31],
    ["2024-10-26", new Date(2024, 9, 27, 23, 30), 1],
    ["2024-10-26", new Date(2024, 9, 28, 0, 0), 2],
  ])("start %s -> %s = %i days", async (start, now, expected) => {
    const stats = await statsAt(now, [log("9", "start", start)], ["9"]);
    expect(stats["9"]!.currentStreak).toBe(expected);
  });

  it("closed streaks across DST keep their calendar length", async () => {
    const stats = await statsAt(
      new Date(2024, 11, 1, 12, 0),
      [
        log("8", "start", "2024-03-01"),
        log("8", "relapse", "2024-04-01"),
        log("8", "start", "2024-04-01"),
        log("8", "relapse", "2024-11-01"),
        log("8", "start", "2024-11-01"),
      ],
      ["8"],
    );
    // 31 (Mar 1 -> Apr 1), 214 (Apr 1 -> Nov 1), 30 (Nov 1 -> Dec 1)
    expect(stats["8"]).toMatchObject({ longestStreak: 214, averageStreak: 92, currentStreak: 30 });
  });

  it("input order does not matter (DB returns rows sorted by event_date, ties by id)", async () => {
    const shuffled = [...LEGACY_LOGS].reverse();
    const stats = await statsAt(new Date(2024, 1, 10, 12), shuffled, ["1", "2", "3", "4"]);
    expect(stats).toEqual(EXPECTED);
  });
});
