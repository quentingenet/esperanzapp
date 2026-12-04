import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { InAppReview } from "@capacitor-community/in-app-review";
import { maybeRequestReview } from "./reviewPromptService";
import type { HabitStats } from "@/types";

const stats = (currentStreak: number): HabitStats => ({
  currentStreak,
  longestStreak: currentStreak,
  totalRelapses: 0,
  averageStreak: currentStreak,
  startDate: "2025-01-01",
  lastRelapseDate: null,
  currentStreakStart: "2025-01-01",
});
const KEY = "review_prompt_state";

describe("maybeRequestReview", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2025, 5, 1, 12));
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(App.getInfo).mockResolvedValue({ version: "1.4.0" } as never);
    vi.mocked(InAppReview.requestReview).mockClear().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
  });

  it("asks once a week-old install sees a new milestone, then never again in this version", async () => {
    await maybeRequestReview({ "1": stats(5) }); // first run: records silently
    vi.setSystemTime(new Date(2025, 5, 8, 12));
    await maybeRequestReview({ "1": stats(7) });
    expect(InAppReview.requestReview).toHaveBeenCalledOnce();
    await maybeRequestReview({ "1": stats(14) });
    expect(InAppReview.requestReview).toHaveBeenCalledOnce();
  });

  it("does nothing on the web", async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    await maybeRequestReview({ "1": stats(7) });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("survives corrupt stored state and a failing plugin", async () => {
    localStorage.setItem(KEY, "{not json");
    await expect(maybeRequestReview({ "1": stats(5) })).resolves.toBeUndefined();
    vi.mocked(InAppReview.requestReview).mockRejectedValue(new Error("play unavailable"));
    vi.setSystemTime(new Date(2025, 5, 8, 12));
    await expect(maybeRequestReview({ "1": stats(7) })).resolves.toBeUndefined();
    // counted even though it failed: never retried in a loop
    expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject({ promptCount: 1 });
  });
});
