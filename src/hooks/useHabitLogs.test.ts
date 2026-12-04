import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useHabitLogs } from "./useHabitLogs";
import {
  deleteHabitRelapse,
  getHabitLogsByHabitId,
  getAllHabitLogs,
  recordHabitRelapse,
} from "@/db";
import { toEventTimestamp } from "@/utils/dates";
import type { HabitLog, HabitStats } from "@/types";

vi.mock("@/db", () => ({
  deleteHabitRelapse: vi.fn().mockResolvedValue(undefined),
  getHabitLogsByHabitId: vi.fn(),
  getAllHabitLogs: vi.fn().mockResolvedValue([]),
  recordHabitRelapse: vi.fn(),
}));

const startLog = (date: string): HabitLog => ({
  id: date,
  habitId: "1",
  eventType: "start",
  eventDate: date,
});

const relapseLog = (date: string): HabitLog => ({
  id: date + "-r",
  habitId: "1",
  eventType: "relapse",
  eventDate: date,
});

describe("useHabitLogs", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2024-01-15T12:00:00.000Z"));
    vi.mocked(getAllHabitLogs).mockResolvedValue([]);
    vi.mocked(getAllHabitLogs).mockResolvedValue([]);
    vi.mocked(recordHabitRelapse).mockResolvedValue("7");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("getLogsByHabit returns DB results", async () => {
    vi.mocked(getHabitLogsByHabitId).mockResolvedValueOnce([startLog("2024-01-01")]);
    const { result } = renderHook(() => useHabitLogs());
    let logs: HabitLog[] | undefined;
    await act(async () => {
      logs = await result.current.getLogsByHabit("1");
    });
    expect(logs).toHaveLength(1);
  });

  it("recordRelapse delegates the atomic relapse operation", async () => {
    const { result } = renderHook(() => useHabitLogs());
    await act(async () => {
      await result.current.recordRelapse("1", "2024-01-15");
    });
    expect(recordHabitRelapse).toHaveBeenCalledWith("1", "2024-01-15");
  });

  it("recordRelapse resolves to the relapse id and deleteRelapse delegates to the DB", async () => {
    const { result } = renderHook(() => useHabitLogs());
    let id: string | null = null;
    await act(async () => {
      id = await result.current.recordRelapse("1", "2024-01-15");
      await result.current.deleteRelapse("1", "7");
    });
    expect(id).toBe("7");
    expect(deleteHabitRelapse).toHaveBeenCalledWith("1", "7");
  });

  describe("computeStats (via getStatsBatch)", () => {
    it("returns zeros for no logs", async () => {
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      expect(stats).toEqual({
        currentStreak: 0,
        longestStreak: 0,
        totalRelapses: 0,
        averageStreak: 0,
        startDate: "",
        lastRelapseDate: null,
        currentStreakStart: null,
      });
    });

    it("single start: currentStreak = days since start", async () => {
      vi.mocked(getAllHabitLogs).mockResolvedValue([startLog("2024-01-01")]);
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      expect(stats).toMatchObject({
        currentStreak: 14,
        longestStreak: 14,
        totalRelapses: 0,
        startDate: "2024-01-01",
      });
    });

    it("start + relapse: totalRelapses=1, currentStreak=0", async () => {
      vi.mocked(getAllHabitLogs).mockResolvedValue([
        startLog("2024-01-01"),
        relapseLog("2024-01-05"),
      ]);
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      expect(stats).toMatchObject({
        currentStreak: 0,
        longestStreak: 4,
        totalRelapses: 1,
        averageStreak: 4,
      });
    });

    it("multiple cycles: correct currentStreak and averageStreak", async () => {
      vi.mocked(getAllHabitLogs).mockResolvedValue([
        startLog("2024-01-01"),
        relapseLog("2024-01-05"),
        startLog("2024-01-06"),
      ]);
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      expect(stats).toMatchObject({
        currentStreak: 9,
        longestStreak: 9,
        totalRelapses: 1,
        averageStreak: 7,
        startDate: "2024-01-01",
      });
    });

    it("ignores relapse with no prior start", async () => {
      vi.mocked(getAllHabitLogs).mockResolvedValue([relapseLog("2024-01-05")]);
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      expect(stats).toMatchObject({ currentStreak: 0, totalRelapses: 0, startDate: "" });
    });

    it("ignores multiple relapses before any start", async () => {
      vi.mocked(getAllHabitLogs).mockResolvedValue([
        relapseLog("2024-01-03"),
        relapseLog("2024-01-05"),
        startLog("2024-01-10"),
      ]);
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      expect(stats).toMatchObject({ currentStreak: 5, totalRelapses: 0, startDate: "2024-01-10" });
    });

    it("consecutive starts without relapse keep the first start date for the streak", async () => {
      vi.mocked(getAllHabitLogs).mockResolvedValue([
        startLog("2024-01-01"),
        startLog("2024-01-05"),
        relapseLog("2024-01-10"),
      ]);
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      // streak from Jan 1 to Jan 10 = 9 days, not 5 (from Jan 5)
      expect(stats).toMatchObject({ currentStreak: 0, longestStreak: 9, totalRelapses: 1 });
    });

    it("consecutive starts after restart keep the post-relapse start", async () => {
      vi.mocked(getAllHabitLogs).mockResolvedValue([
        startLog("2024-01-01"),
        relapseLog("2024-01-05"),
        startLog("2024-01-06"),
        startLog("2024-01-08"),
      ]);
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      // active streak from Jan 6 (not Jan 8), today=Jan 15 → 9 days
      expect(stats).toMatchObject({ currentStreak: 9, longestStreak: 9, totalRelapses: 1 });
    });

    it("relapse same day as start: currentStreak = 0", async () => {
      vi.mocked(getAllHabitLogs).mockResolvedValue([
        startLog("2024-01-01"),
        relapseLog("2024-01-15"),
        startLog("2024-01-15"),
      ]);
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      expect(stats).toMatchObject({ currentStreak: 0, totalRelapses: 1 });
    });

    it("relapse same day as new start: streak = 1 the next day", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2024-01-16T12:00:00.000Z"));
      vi.mocked(getAllHabitLogs).mockResolvedValue([
        startLog("2024-01-01"),
        relapseLog("2024-01-15"),
        startLog("2024-01-15"),
      ]);
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      expect(stats).toMatchObject({ currentStreak: 1, totalRelapses: 1 });
      vi.useRealTimers();
    });

    it("currentStreak is never negative", async () => {
      vi.mocked(getAllHabitLogs).mockResolvedValue([startLog("2024-01-01")]);
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2023-12-01T12:00:00.000Z"));
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      expect((stats as unknown as { currentStreak: number }).currentStreak).toBeGreaterThanOrEqual(
        0,
      );
      vi.useRealTimers();
    });

    it("multiple relapses: correct streak after last one", async () => {
      vi.mocked(getAllHabitLogs).mockResolvedValue([
        startLog("2024-01-01"),
        relapseLog("2024-01-05"),
        startLog("2024-01-06"),
        relapseLog("2024-01-10"),
        startLog("2024-01-10"),
      ]);
      const { result } = renderHook(() => useHabitLogs());
      let stats;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      expect(stats).toMatchObject({ currentStreak: 5, totalRelapses: 2 });
    });
  });

  describe("24h streaks with timestamped logs", () => {
    async function statsAt(now: Date, logs: HabitLog[]): Promise<HabitStats> {
      vi.setSystemTime(now);
      vi.mocked(getAllHabitLogs).mockResolvedValue(logs);
      const { result } = renderHook(() => useHabitLogs());
      let stats: HabitStats | undefined;
      await act(async () => {
        stats = (await result.current.getStatsBatch(["1"]))["1"];
      });
      return stats!;
    }
    const ts = (y: number, m: number, d: number, h: number, min = 0) =>
      toEventTimestamp(new Date(y, m, d, h, min));

    it("a relapse at 23:00 only counts as 1 day at 23:00 the next day", async () => {
      const r = ts(2024, 0, 15, 23);
      const logs = [startLog("2024-01-01"), relapseLog(r), { ...startLog(r), id: "s2" }];
      expect((await statsAt(new Date(2024, 0, 16, 0, 30), logs)).currentStreak).toBe(0);
      expect((await statsAt(new Date(2024, 0, 16, 22, 59), logs)).currentStreak).toBe(0);
      expect((await statsAt(new Date(2024, 0, 16, 23, 0), logs)).currentStreak).toBe(1);
      expect((await statsAt(new Date(2024, 0, 17, 23, 0), logs)).currentStreak).toBe(2);
    });

    it("two days after a relapse shows 2, not more (Play Store review scenario)", async () => {
      const r = ts(2024, 0, 15, 23);
      const logs = [startLog("2024-01-01"), relapseLog(r), { ...startLog(r), id: "s2" }];
      expect((await statsAt(new Date(2024, 0, 17, 23, 30), logs)).currentStreak).toBe(2);
    });

    it("mixed legacy start + timestamped relapse: closed streak measured to the relapse time", async () => {
      const r = ts(2024, 0, 10, 8);
      const stats = await statsAt(new Date(2024, 0, 15, 12), [
        startLog("2024-01-01"),
        relapseLog(r),
        { ...startLog(r), id: "s2" },
      ]);
      // Jan 1 00:00 -> Jan 10 08:00 = 9 full days; Jan 10 08:00 -> Jan 15 12:00 = 5 days
      expect(stats).toMatchObject({
        currentStreak: 5,
        longestStreak: 9,
        averageStreak: 7,
        totalRelapses: 1,
        startDate: "2024-01-01",
        lastRelapseDate: "2024-01-10",
        currentStreakStart: r,
      });
    });

    it("a relapse back-filled before a more recent one splits the older streak only", async () => {
      const recent = ts(2024, 0, 10, 20, 41);
      const backfilled = ts(2024, 0, 5, 9);
      const stats = await statsAt(new Date(2024, 0, 12, 21), [
        startLog("2024-01-01"),
        relapseLog(recent),
        { ...startLog(recent), id: "s2" },
        // recorded afterwards, dated earlier
        { ...relapseLog(backfilled), id: "r3" },
        { ...startLog(backfilled), id: "s3" },
      ]);
      // Jan 1 -> Jan 5 09:00 = 4, Jan 5 09:00 -> Jan 10 20:41 = 5, Jan 10 20:41 -> now = 2
      expect(stats).toMatchObject({
        currentStreak: 2,
        longestStreak: 5,
        averageStreak: 4,
        totalRelapses: 2,
        lastRelapseDate: "2024-01-10",
        currentStreakStart: recent,
      });
    });

    it("orders same-day events by time, not by string shape", async () => {
      // legacy start on Jan 10 (midnight), relapse later that day at 18:00
      const r = ts(2024, 0, 10, 18);
      const stats = await statsAt(new Date(2024, 0, 12, 19), [
        relapseLog(r),
        { ...startLog(r), id: "s2" },
        startLog("2024-01-05"),
      ]);
      expect(stats).toMatchObject({ currentStreak: 2, longestStreak: 5, totalRelapses: 1 });
    });

    it("orders by instant when the string order differs (events recorded in other time zones)", async () => {
      // tests run in Europe/Paris (vite.config.ts)
      // 2024-01-10 22:30Z: lexically AFTER b, but earlier in time
      const a = "2024-01-10T23:30:00+01:00";
      // 2024-01-11 04:00Z = 05:00 in Paris: the most recent relapse
      const b = "2024-01-10T23:00:00-05:00";
      const stats = await statsAt(new Date(2024, 0, 12, 12), [
        startLog("2024-01-01"),
        relapseLog(a),
        { ...startLog(a), id: "s2" },
        { ...relapseLog(b), id: "r3" },
        { ...startLog(b), id: "s3" },
      ]);
      expect(stats).toMatchObject({
        currentStreak: 1,
        longestStreak: 9,
        totalRelapses: 2,
        currentStreakStart: b,
        // the device's calendar day of that instant, not the date written in the string
        lastRelapseDate: "2024-01-11",
      });
    });
  });
});
