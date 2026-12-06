import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import i18n from "@/i18n";
import {
  REMINDER_CHANNEL_ID,
  ensureReminderChannel,
  getNotificationId,
} from "@/hooks/useNotifications";
import { hasNotifiedMilestone, markMilestoneNotified } from "@/db";
import { POSITIVE_GRADES } from "./positiveGrades";
import { toNotificationExtra } from "./notificationDeepLink";
import type { Grade, PositiveHabit } from "@/types";
import type { PositiveStreakStats } from "./positiveStreak";

// Reactive, not pre-scheduled: unlike GRADES (streak days, predictable calendar dates ahead
// of time), a positive-habit milestone ("7 times in a row") depends on actual check-ins and
// can't be scheduled in advance. Fired immediately when a log pushes the record streak past a
// POSITIVE_GRADES threshold. This intentionally does not reuse the pre-scheduling machinery
// in milestoneNotifications.ts (orphan purge, 12-month renewal) — there is nothing pending to
// purge or renew for a one-shot fired at the moment it happens.
export async function checkAndNotifyPositiveMilestone(
  positiveHabit: PositiveHabit,
  stats: Pick<PositiveStreakStats, "longest" | "legacyUnlockedThreshold">,
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  // Grandfathered badges (legacy cumulative rules) were already earned: never re-announce
  // them. Filling a past gap can merge two runs and jump over several thresholds at once
  // (3 → 7), so every reached threshold is considered, not only an exact match.
  const candidates: { grade: Grade; index: number }[] = [];
  for (const [index, grade] of POSITIVE_GRADES.entries()) {
    if (grade.threshold > stats.longest || grade.threshold <= stats.legacyUnlockedThreshold)
      continue;
    // A streak can be broken and rebuilt past the same threshold: only notify the first time.
    if (await hasNotifiedMilestone(positiveHabit.id, grade.threshold)) continue;
    candidates.push({ grade, index });
  }
  const highest = candidates[candidates.length - 1];
  if (!highest) return;
  const { grade, index: gradeIndex } = highest;

  const { display } = await LocalNotifications.checkPermissions().catch(() => ({
    display: "denied" as const,
  }));
  if (display !== "granted") return;
  await ensureReminderChannel();

  const label = i18n.t(grade.labelKey);
  const message = i18n.t(grade.messageKey);

  try {
    await LocalNotifications.schedule({
      notifications: [
        {
          id: getNotificationId("buildMilestones", `${positiveHabit.id}~${String(gradeIndex)}`),
          title: `${grade.emoji} ${label}`,
          body: message,
          group: "buildMilestones",
          extra: toNotificationExtra({ kind: "positiveHabit", entityId: positiveHabit.id }),
          channelId: REMINDER_CHANNEL_ID,
          schedule: { at: new Date(Date.now() + 500), allowWhileIdle: true },
        },
      ],
    });
  } catch {
    // Do not mark as notified: unlike scheduleMilestoneNotifications (re-run in full on every
    // app start via rescheduleAllMilestoneNotifications), this one-shot reactive notification
    // has no retry path. If it fails to schedule, the next threshold-crossing toggle should
    // still get a chance to fire it.
    return;
  }
  // Lower thresholds jumped over in the same step are covered by this one celebration.
  for (const candidate of candidates) {
    await markMilestoneNotified(positiveHabit.id, candidate.grade.threshold);
  }
}
