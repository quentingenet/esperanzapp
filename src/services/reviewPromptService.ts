import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { InAppReview } from "@capacitor-community/in-app-review";
import {
  INITIAL_REVIEW_PROMPT_STATE,
  evaluateReviewPrompt,
  type ReviewPromptState,
} from "@/utils/reviewPrompt";
import { logError, safeLocalStorageSet } from "@/utils/logger";
import type { HabitStats } from "@/types";

// Device-local UI state only (never exported, never leaves the device).
const STORAGE_KEY = "review_prompt_state";

function readState(): ReviewPromptState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_REVIEW_PROMPT_STATE;
    const parsed = JSON.parse(raw) as Partial<ReviewPromptState>;
    return {
      firstSeenAt: typeof parsed.firstSeenAt === "string" ? parsed.firstSeenAt : null,
      seenThresholds:
        parsed.seenThresholds && typeof parsed.seenThresholds === "object"
          ? parsed.seenThresholds
          : {},
      promptCount: typeof parsed.promptCount === "number" ? parsed.promptCount : 0,
      lastPromptVersion:
        typeof parsed.lastPromptVersion === "string" ? parsed.lastPromptVersion : null,
    };
  } catch {
    return INITIAL_REVIEW_PROMPT_STATE;
  }
}

// Called with the full stats map each time the habit cards are refreshed. Best-effort: a
// failure here must never disturb the main screen.
export async function maybeRequestReview(
  statsMap: Partial<Record<string, HabitStats>>,
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { version } = await App.getInfo();
    const { prompt, next } = evaluateReviewPrompt(readState(), statsMap, new Date(), version);
    // Saved before asking, so a crash or a failed request never leads to asking again.
    safeLocalStorageSet(STORAGE_KEY, JSON.stringify(next));
    if (prompt) await InAppReview.requestReview();
  } catch (e: unknown) {
    logError("maybeRequestReview", e);
  }
}
