import { addDays } from "date-fns";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import i18n from "@/i18n";
import { getAllHabitLogs, getAllHabits } from "@/db";
import {
  NOTIF_DOMAIN_OFFSET,
  REMINDER_CHANNEL_ID,
  ensureReminderChannel,
} from "@/hooks/useNotifications";
import { GRADES } from "./grades";
import { logError } from "@/utils/logger";
import { stableHash31 } from "./stableHash31";
import { toNotificationExtra } from "./notificationDeepLink";
import { compareEventDates, toInstant } from "./dates";
import type { HabitLog } from "@/types";

// Each habit owns a fixed block of MILESTONE_ID_STRIDE ids (one per grade index), so adding
// grades never reshuffles the id scheme again as long as GRADES.length <= the stride.
// History: up to v1.3.1 the stride was GRADES.length (23) with a 43_477 slot cap; ids scheduled
// with that scheme are purged as orphans by rescheduleAllMilestoneNotifications() at startup.
// Slot cap must satisfy slot * STRIDE + (STRIDE - 1) < 1_000_000 so the highest possible id never
// reaches the next domain (NOTIF_DOMAIN_OFFSET.positiveHabits): 31_249 * 32 + 31 = 999_999.
export const MILESTONE_ID_STRIDE = 32;
const MAX_MILESTONE_SLOT = 31_249;
if (GRADES.length > MILESTONE_ID_STRIDE) {
  throw new Error("GRADES.length exceeds MILESTONE_ID_STRIDE: notification ids would overlap");
}

// The stableHash31 fallback below is currently unreachable: Habit.id is always a positive-
// integer string, whether created locally (AUTOINCREMENT) or imported (isPosIntStr in
// exportSerialization.ts rejects anything else). It exists as defense-in-depth only - see the
// equivalent note on getNotificationId in useNotifications.ts.
export function getMilestoneNotificationId(habitId: string, gradeIndex: number): number {
  const numericId = parseInt(habitId, 10);
  const slot =
    Number.isInteger(numericId) &&
    numericId > 0 &&
    numericId <= MAX_MILESTONE_SLOT &&
    String(numericId) === habitId
      ? numericId
      : stableHash31(habitId) % MAX_MILESTONE_SLOT;
  return NOTIF_DOMAIN_OFFSET.milestones + slot * MILESTONE_ID_STRIDE + gradeIndex;
}

export async function cancelMilestoneNotifications(habitId: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const ids = GRADES.map((_, i) => ({ id: getMilestoneNotificationId(habitId, i) }));
  await LocalNotifications.cancel({ notifications: ids }).catch((e: unknown) => {
    logError("cancelMilestoneNotifications", e);
  });
}

export async function scheduleMilestoneNotifications(
  habitId: string,
  // Raw eventDate of the streak's start log: "YYYY-MM-DD" (local midnight) or a timestamp.
  streakStartDate: string,
): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  const { display } = await LocalNotifications.checkPermissions().catch(() => ({
    display: "denied" as const,
  }));
  // Notifications are best-effort: if permission isn't granted, we return silently.
  // Home.tsx shows a persistent banner when notifPermGranted===false so the user
  // can grant permission later; rescheduleAllMilestoneNotifications() is then called.
  if (display !== "granted") return;
  await ensureReminderChannel();

  const start = toInstant(streakStartDate);
  const now = new Date();
  // Allow same-day milestones even if their scheduled hour is already past:
  // rescheduleAllMilestoneNotifications() cancels ALL pending alarms then reschedules,
  // so if the app opens at 10:05 on a milestone day, the 10:00 alarm was cancelled and
  // `target <= now` would drop it entirely. Scheduling a past-time notification with
  // setExactAndAllowWhileIdle fires it immediately, which is far better than silence.
  // Only milestones from previous days are skipped (truly missed).
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  // Each grade fires at a different time of day (10:00, 10:10, 10:20 …) so that multiple
  // habits reaching different milestones on the same day don't all ping simultaneously.
  // Android 7+ also groups notifications with the same `group` key into a collapsible stack.
  const BASE_MINUTES = 10 * 60;
  const STAGGER_MINUTES = 10;

  // A milestone is reached when `threshold` full days have elapsed since the streak start
  // (same wall-clock time, matching the in-app counter). It is announced at the grade's
  // morning slot on that day, or right when it is reached if that happens later in the day.
  // Reached at night (>= QUIET_START_HOUR) -> announced at the next morning slot instead.
  // Legacy starts are at midnight, so they always land on the slot: unchanged schedule.
  const QUIET_START_HOUR = 22;

  const notifications = GRADES.map((grade, i) => {
    const reached = addDays(start, grade.threshold);
    const totalMin = BASE_MINUTES + i * STAGGER_MINUTES;
    let target = new Date(reached);
    target.setHours(Math.floor(totalMin / 60), totalMin % 60, 0, 0);
    if (reached > target) {
      target = reached.getHours() >= QUIET_START_HOUR ? addDays(target, 1) : reached;
    }
    if (target < startOfToday) return null;

    const label = i18n.t(grade.labelKey);
    const message = i18n.t(grade.messageKey);
    const daysLabel = i18n.t("common.day", { count: grade.threshold });

    return {
      id: getMilestoneNotificationId(habitId, i),
      title: `${grade.emoji} ${String(grade.threshold)} ${daysLabel} - ${label}`,
      body: message,
      group: "milestones",
      extra: toNotificationExtra({ kind: "habit", entityId: habitId }),
      channelId: REMINDER_CHANNEL_ID,
      schedule: { at: target, allowWhileIdle: true },
    };
  }).filter((n): n is NonNullable<typeof n> => n !== null);

  if (notifications.length === 0) return;
  // Best-effort: never block the caller on a scheduling failure (e.g. Android's exact-alarm
  // system limit). Unlike scheduleReminder, this isn't a single interactive action with a UI
  // banner to update, so we can't surface it to the user here - but it must not be silent:
  // rescheduleAllMilestoneNotifications' own try/catch never sees this, since the failure
  // is swallowed at this level, so without logging it here it would be invisible everywhere.
  await LocalNotifications.schedule({ notifications }).catch((e: unknown) => {
    logError("scheduleMilestoneNotifications", e);
  });
}

function getStreakStart(logs: HabitLog[]): string | null {
  let latest: string | null = null;
  for (const log of logs) {
    if (log.eventType === "start") {
      if (!latest || compareEventDates(log.eventDate, latest) > 0) latest = log.eventDate;
    }
  }
  return latest;
}

export async function rescheduleAllMilestoneNotifications(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const habits = await getAllHabits();
    const allLogs = await getAllHabitLogs();

    const logsByHabit = new Map<string, HabitLog[]>(habits.map((h) => [h.id, []]));
    for (const log of allLogs) {
      logsByHabit.get(log.habitId)?.push(log);
    }

    // Build expected IDs for all live habits before cancel/schedule so the orphan
    // purge below can identify notifications from since-deleted habits.
    const expectedIds = new Set<number>(
      habits.flatMap((h) => GRADES.map((_, i) => getMilestoneNotificationId(h.id, i))),
    );

    for (const habit of habits) {
      const streakStart = getStreakStart(logsByHabit.get(habit.id) ?? []);
      if (!streakStart) continue;
      await cancelMilestoneNotifications(habit.id);
      await scheduleMilestoneNotifications(habit.id, streakStart);
    }

    // Purge milestone notifications whose habit was deleted. Mirrors rescheduleAll() for treatments.
    const MILESTONES_DOMAIN_END = NOTIF_DOMAIN_OFFSET.milestones + 1_000_000;
    // If getPending() fails (plugin timeout, Android restriction), skip the orphan purge
    // rather than aborting the whole reschedule. Orphans will be caught on the next boot.
    const pending = await LocalNotifications.getPending().catch(() => ({ notifications: [] }));
    const orphans = pending.notifications.filter(
      (n) =>
        n.id >= NOTIF_DOMAIN_OFFSET.milestones &&
        n.id < MILESTONES_DOMAIN_END &&
        !expectedIds.has(n.id),
    );
    if (orphans.length > 0) {
      await LocalNotifications.cancel({ notifications: orphans.map((n) => ({ id: n.id })) }).catch(
        () => {},
      );
    }
  } catch (e) {
    logError("rescheduleAllMilestoneNotifications", e);
  }
}
