import { differenceInDays } from "date-fns";
import { getGrade } from "./grades";
import type { HabitStats } from "@/types";

// When to show Google Play's in-app review sheet: right after the user sees a newly unlocked
// milestone (a moment of pride, never after a relapse), once the app has been used for a week,
// at most once per app version and never more than MAX_PROMPTS times in total.
// Google Play applies its own quota on top of this and may show nothing at all; the API never
// says whether the sheet appeared nor whether the user rated, so every request counts.
export const MIN_MILESTONE_DAYS = 7;
export const MIN_USAGE_DAYS = 7;
export const MAX_PROMPTS = 3;

export interface ReviewPromptState {
  // ISO instant of the first time this feature ran on the device (stands in for install date).
  firstSeenAt: string | null;
  // Highest milestone threshold last seen per habit (0 = no milestone yet).
  seenThresholds: Record<string, number>;
  promptCount: number;
  lastPromptVersion: string | null;
}

export const INITIAL_REVIEW_PROMPT_STATE: ReviewPromptState = {
  firstSeenAt: null,
  seenThresholds: {},
  promptCount: 0,
  lastPromptVersion: null,
};

function reachedThreshold(stats: HabitStats): number {
  const grade = getGrade(stats.currentStreak);
  return stats.currentStreak >= grade.threshold ? grade.threshold : 0;
}

export function evaluateReviewPrompt(
  state: ReviewPromptState,
  statsMap: Partial<Record<string, HabitStats>>,
  now: Date,
  appVersion: string,
): { prompt: boolean; next: ReviewPromptState } {
  const firstSeenAt = state.firstSeenAt ?? now.toISOString();
  // Merged, never pruned: an empty or partial stats map must not erase what was already seen.
  const seenThresholds = { ...state.seenThresholds };
  let newMilestone = false;
  for (const [habitId, stats] of Object.entries(statsMap)) {
    if (!stats) continue;
    const reached = reachedThreshold(stats);
    const previous = seenThresholds[habitId];
    // First sighting of a habit (new habit, or first run after the update): record silently,
    // the milestone was not unlocked in front of the user.
    if (previous !== undefined && reached > previous && reached >= MIN_MILESTONE_DAYS) {
      newMilestone = true;
    }
    // Also lowered after a relapse, so reaching the milestone again counts as new.
    seenThresholds[habitId] = reached;
  }

  const usedLongEnough = differenceInDays(now, new Date(firstSeenAt)) >= MIN_USAGE_DAYS;
  const prompt =
    newMilestone &&
    usedLongEnough &&
    state.promptCount < MAX_PROMPTS &&
    state.lastPromptVersion !== appVersion;

  return {
    prompt,
    next: {
      firstSeenAt,
      seenThresholds,
      promptCount: prompt ? state.promptCount + 1 : state.promptCount,
      lastPromptVersion: prompt ? appVersion : state.lastPromptVersion,
    },
  };
}
