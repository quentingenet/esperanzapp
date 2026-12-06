import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { usePositiveHabitLogs } from "./usePositiveHabitLogs";
import {
  upsertPositiveHabitLogForDate,
  getPositiveHabitLogsByDate,
  getPositiveHabitLogsByPositiveHabitId,
} from "@/db";
import type { PositiveHabit, PositiveHabitLog } from "@/types";

vi.mock("@/db", () => ({
  upsertPositiveHabitLogForDate: vi.fn(),
  getPositiveHabitLogsByDate: vi.fn(),
  getPositiveHabitLogsByPositiveHabitId: vi.fn(),
}));

const log: PositiveHabitLog = {
  id: "1",
  positiveHabitId: "1",
  scheduledAt: "2024-01-15",
  status: "taken",
};

describe("usePositiveHabitLogs", () => {
  beforeEach(() => {
    vi.mocked(upsertPositiveHabitLogForDate).mockResolvedValue(log);
  });

  it("logStatusForDate upserts to DB and returns the created log", async () => {
    const { result } = renderHook(() => usePositiveHabitLogs());
    let created: PositiveHabitLog | undefined;
    await act(async () => {
      created = await result.current.logStatusForDate("1", "2024-01-15", "taken");
    });
    expect(upsertPositiveHabitLogForDate).toHaveBeenCalledWith("1", "2024-01-15", "taken");
    expect(created).toEqual(log);
  });

  it("logStatusForDate status 'missed' is stored correctly", async () => {
    const missedLog: PositiveHabitLog = { ...log, id: "2", status: "missed" };
    vi.mocked(upsertPositiveHabitLogForDate).mockResolvedValueOnce(missedLog);
    const { result } = renderHook(() => usePositiveHabitLogs());
    let created: PositiveHabitLog | undefined;
    await act(async () => {
      created = await result.current.logStatusForDate("1", "2024-01-15", "missed");
    });
    expect(created?.status).toBe("missed");
  });

  it("getLogsByDate fetches logs for the given date", async () => {
    vi.mocked(getPositiveHabitLogsByDate).mockResolvedValueOnce([log]);
    const { result } = renderHook(() => usePositiveHabitLogs());
    let logs: PositiveHabitLog[] | undefined;
    await act(async () => {
      logs = await result.current.getLogsByDate("2024-01-15");
    });
    expect(getPositiveHabitLogsByDate).toHaveBeenCalledWith("2024-01-15");
    expect(logs).toEqual([log]);
  });

  it("getLogsByDate returns empty array when no logs for date", async () => {
    vi.mocked(getPositiveHabitLogsByDate).mockResolvedValueOnce([]);
    const { result } = renderHook(() => usePositiveHabitLogs());
    let logs: PositiveHabitLog[] | undefined;
    await act(async () => {
      logs = await result.current.getLogsByDate("2024-01-15");
    });
    expect(logs).toEqual([]);
  });

  it("getStreakStats computes consecutive successes from the habit's logs", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2024, 0, 5, 12, 0));
    const habit: PositiveHabit = {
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
      legacyUnlockedThreshold: 3,
    };
    const log = (id: string, day: string, status: PositiveHabitLog["status"]) => ({
      id,
      positiveHabitId: "1",
      scheduledAt: day,
      status,
    });
    vi.mocked(getPositiveHabitLogsByPositiveHabitId).mockResolvedValueOnce([
      log("1", "2024-01-01", "taken"),
      log("2", "2024-01-02", "missed"),
      log("3", "2024-01-03", "taken"),
      log("4", "2024-01-04", "taken"),
    ]);
    const { result } = renderHook(() => usePositiveHabitLogs());
    let stats: Awaited<ReturnType<typeof result.current.getStreakStats>> | undefined;
    await act(async () => {
      stats = await result.current.getStreakStats(habit);
    });
    vi.useRealTimers();
    expect(getPositiveHabitLogsByPositiveHabitId).toHaveBeenCalledWith("1");
    // Today (Jan 5) is still open: it doesn't break the 2-day run.
    expect(stats).toEqual({ current: 2, longest: 2, legacyUnlockedThreshold: 3, unlockedValue: 3 });
  });
});
