import { describe, expect, it } from "vitest";
import {
  INITIAL_REVIEW_PROMPT_STATE,
  MAX_PROMPTS,
  evaluateReviewPrompt,
  type ReviewPromptState,
} from "./reviewPrompt";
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
const NOW = new Date(2025, 5, 20, 12);
const WEEK_AGO = new Date(2025, 5, 13, 12).toISOString();
// used for a week, habit "1" last seen at the 3-day milestone
const seasoned: ReviewPromptState = {
  ...INITIAL_REVIEW_PROMPT_STATE,
  firstSeenAt: WEEK_AGO,
  seenThresholds: { "1": 3 },
};

describe("evaluateReviewPrompt", () => {
  it("asks right after a newly unlocked milestone of 7 days or more", () => {
    const { prompt, next } = evaluateReviewPrompt(seasoned, { "1": stats(7) }, NOW, "1.4.0");
    expect(prompt).toBe(true);
    expect(next).toMatchObject({ promptCount: 1, lastPromptVersion: "1.4.0" });
    expect(next.seenThresholds["1"]).toBe(7);
  });

  it("does not ask for milestones below 7 days", () => {
    const state = { ...seasoned, seenThresholds: { "1": 1 } };
    expect(evaluateReviewPrompt(state, { "1": stats(3) }, NOW, "1.4.0").prompt).toBe(false);
  });

  it("does not ask when the milestone was already seen (same grade, days passing)", () => {
    const state = { ...seasoned, seenThresholds: { "1": 7 } };
    expect(evaluateReviewPrompt(state, { "1": stats(12) }, NOW, "1.4.0").prompt).toBe(false);
  });

  it("first sighting of a habit (or first run after the update) is recorded silently", () => {
    const first = evaluateReviewPrompt(
      INITIAL_REVIEW_PROMPT_STATE,
      { "1": stats(400) },
      NOW,
      "1.4.0",
    );
    expect(first.prompt).toBe(false);
    expect(first.next.firstSeenAt).toBe(NOW.toISOString());
    expect(first.next.seenThresholds["1"]).toBe(365);
    const newHabit = evaluateReviewPrompt(
      seasoned,
      { "1": stats(3), "2": stats(30) },
      NOW,
      "1.4.0",
    );
    expect(newHabit.prompt).toBe(false);
  });

  it("waits until the app has been used for 7 days", () => {
    const fresh = { ...seasoned, firstSeenAt: new Date(2025, 5, 14, 12).toISOString() };
    expect(evaluateReviewPrompt(fresh, { "1": stats(7) }, NOW, "1.4.0").prompt).toBe(false);
  });

  it("asks at most once per app version", () => {
    const state = { ...seasoned, promptCount: 1, lastPromptVersion: "1.4.0" };
    expect(evaluateReviewPrompt(state, { "1": stats(7) }, NOW, "1.4.0").prompt).toBe(false);
    expect(evaluateReviewPrompt(state, { "1": stats(7) }, NOW, "1.5.0").prompt).toBe(true);
  });

  it(`stops for good after ${String(MAX_PROMPTS)} requests`, () => {
    const state = { ...seasoned, promptCount: MAX_PROMPTS, lastPromptVersion: "1.3.0" };
    const { prompt, next } = evaluateReviewPrompt(state, { "1": stats(7) }, NOW, "9.0.0");
    expect(prompt).toBe(false);
    expect(next.promptCount).toBe(MAX_PROMPTS);
  });

  it("a relapse lowers the recorded milestone, so reaching it again counts as new", () => {
    const state = { ...seasoned, seenThresholds: { "1": 7 } };
    const afterRelapse = evaluateReviewPrompt(state, { "1": stats(0) }, NOW, "1.4.0");
    expect(afterRelapse.prompt).toBe(false);
    expect(afterRelapse.next.seenThresholds["1"]).toBe(0);
    expect(evaluateReviewPrompt(afterRelapse.next, { "1": stats(7) }, NOW, "1.4.0").prompt).toBe(
      true,
    );
  });

  it("an empty stats map (habits not loaded yet) keeps what was already seen", () => {
    const { next } = evaluateReviewPrompt(seasoned, {}, NOW, "1.4.0");
    expect(next.seenThresholds).toEqual({ "1": 3 });
    expect(evaluateReviewPrompt(next, { "1": stats(7) }, NOW, "1.4.0").prompt).toBe(true);
  });
});
