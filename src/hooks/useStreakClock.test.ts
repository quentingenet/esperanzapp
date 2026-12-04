import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { nextStreakBoundary, useStreakClock } from "./useStreakClock";
import { toEventTimestamp } from "@/utils/dates";
import type { HabitStats } from "@/types";

const stats = (currentStreakStart: string | null, currentStreak: number): HabitStats => ({
  currentStreak,
  longestStreak: currentStreak,
  totalRelapses: 0,
  averageStreak: currentStreak,
  startDate: "2024-01-01",
  lastRelapseDate: null,
  currentStreakStart,
});

describe("nextStreakBoundary", () => {
  it("returns null without running streaks", () => {
    expect(nextStreakBoundary(null)).toBeNull();
    expect(nextStreakBoundary({ a: stats(null, 0) })).toBeNull();
  });

  it("legacy start -> next local midnight; timestamp -> next same wall-clock time", () => {
    expect(nextStreakBoundary({ a: stats("2024-01-01", 14) })).toBe(
      new Date(2024, 0, 16).getTime(),
    );
    const ts = toEventTimestamp(new Date(2024, 0, 14, 23, 0));
    expect(nextStreakBoundary({ a: stats(ts, 1) })).toBe(new Date(2024, 0, 16, 23, 0).getTime());
  });

  it("picks the earliest boundary across habits", () => {
    const ts = toEventTimestamp(new Date(2024, 0, 14, 9, 0));
    expect(nextStreakBoundary({ a: stats("2024-01-01", 14), b: stats(ts, 1) })).toBe(
      new Date(2024, 0, 16, 0, 0).getTime(),
    );
  });
});

describe("useStreakClock", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2024, 0, 15, 22, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
  });

  it("ticks right after the next boundary", () => {
    const ts = toEventTimestamp(new Date(2024, 0, 14, 23, 0));
    const map = { a: stats(ts, 0) };
    const { result } = renderHook(() => useStreakClock(map));
    expect(result.current).toBe(0);
    act(() => {
      vi.advanceTimersByTime(60 * 60 * 1000 - 1);
    });
    expect(result.current).toBe(0);
    act(() => {
      vi.advanceTimersByTime(1001);
    });
    expect(result.current).toBe(1);
  });

  it("fires only once the boundary is strictly behind us", () => {
    const ts = toEventTimestamp(new Date(2024, 0, 14, 23, 0));
    const { result } = renderHook(() => useStreakClock({ a: stats(ts, 0) }));
    act(() => {
      vi.advanceTimersByTime(60 * 60 * 1000 + 999);
    });
    expect(result.current).toBe(0);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(1);
  });

  it("retries every minute, not every second, while the boundary stays in the past", () => {
    // stats not reloaded (or the repeated DST hour): the boundary is already 2h behind
    const ts = toEventTimestamp(new Date(2024, 0, 14, 20, 0));
    const map = { a: stats(ts, 0) };
    const { result } = renderHook(() => useStreakClock(map));
    act(() => {
      vi.advanceTimersByTime(59_999);
    });
    expect(result.current).toBe(0);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(1);
    act(() => {
      vi.advanceTimersByTime(59_999);
    });
    expect(result.current).toBe(1);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(2);
  });

  it("does not schedule anything without a running streak", () => {
    const { result } = renderHook(() => useStreakClock({ a: stats(null, 0) }));
    act(() => {
      vi.advanceTimersByTime(3 * 24 * 60 * 60 * 1000);
    });
    expect(result.current).toBe(0);
  });

  it("ticks when the native app returns to the foreground", async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    let listener: ((s: { isActive: boolean }) => void) | undefined;
    vi.mocked(App.addListener).mockImplementation(((
      _e: string,
      cb: (s: { isActive: boolean }) => void,
    ) => {
      listener = cb;
      return Promise.resolve({ remove: vi.fn().mockResolvedValue(undefined) });
    }) as never);
    const { result } = renderHook(() => useStreakClock(null));
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      listener?.({ isActive: false });
    });
    expect(result.current).toBe(0);
    act(() => {
      listener?.({ isActive: true });
    });
    expect(result.current).toBe(1);
  });
});
