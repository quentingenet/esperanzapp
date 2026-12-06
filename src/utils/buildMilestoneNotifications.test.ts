import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { checkAndNotifyPositiveMilestone } from "./buildMilestoneNotifications";
import { NOTIF_DOMAIN_OFFSET, REMINDER_CHANNEL_ID } from "@/hooks/useNotifications";
import { hasNotifiedMilestone, markMilestoneNotified } from "@/db";
import type { PositiveHabit } from "@/types";

vi.mock("@/db", () => ({
  hasNotifiedMilestone: vi.fn(),
  markMilestoneNotified: vi.fn(),
}));

const positiveHabit: PositiveHabit = {
  id: "5",
  label: "Course à pied",
  icon: "M...",
  color: "#2e7d32",
  bgColor: "#e8f5e9",
  frequency: "daily",
  reminderTime: "07:00",
  reminderEnabled: true,
  reminderDay: null,
  createdAt: "2024-01-01T00:00:00.000Z",
};

function reached(longest: number) {
  return { longest, legacyUnlockedThreshold: 0 };
}

describe("checkAndNotifyPositiveMilestone", () => {
  beforeEach(() => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(Capacitor.getPlatform).mockReturnValue("android");
    vi.mocked(LocalNotifications.checkPermissions).mockResolvedValue({ display: "granted" });
    vi.mocked(LocalNotifications.schedule).mockResolvedValue({} as never);
    vi.mocked(hasNotifiedMilestone).mockResolvedValue(false);
    vi.mocked(markMilestoneNotified).mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    vi.mocked(Capacitor.getPlatform).mockReturnValue("web");
    vi.mocked(LocalNotifications.schedule).mockClear();
    vi.mocked(LocalNotifications.checkPermissions).mockClear();
    vi.mocked(hasNotifiedMilestone).mockClear();
    vi.mocked(markMilestoneNotified).mockClear();
  });

  it("does nothing on non-native platform", async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(1));
    expect(LocalNotifications.schedule).not.toHaveBeenCalled();
  });

  it("fires a notification when the record streak reaches a POSITIVE_GRADES threshold", async () => {
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(1));
    expect(LocalNotifications.schedule).toHaveBeenCalledTimes(1);
    const call = vi.mocked(LocalNotifications.schedule).mock.calls[0]![0];
    expect(call.notifications[0]?.title).toContain("🌱");
  });

  it("does nothing when the only reached threshold was already notified", async () => {
    vi.mocked(hasNotifiedMilestone).mockImplementation((_id, threshold) =>
      Promise.resolve(threshold === 1),
    );
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(2));
    expect(LocalNotifications.schedule).not.toHaveBeenCalled();
  });

  it("announces only the highest threshold when a filled gap jumps several at once", async () => {
    // Runs of 3 and 3 joined by a back-filled day: record jumps 3 → 7 (1 and 3 already done).
    vi.mocked(hasNotifiedMilestone).mockImplementation((_id, threshold) =>
      Promise.resolve(threshold <= 3),
    );
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(7));
    expect(LocalNotifications.schedule).toHaveBeenCalledTimes(1);
    const call = vi.mocked(LocalNotifications.schedule).mock.calls[0]![0];
    expect(call.notifications[0]?.title).toContain("🌳");
    expect(markMilestoneNotified).toHaveBeenCalledWith(positiveHabit.id, 7);
  });

  it("marks every jumped-over threshold as notified along with the announced one", async () => {
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(3));
    expect(LocalNotifications.schedule).toHaveBeenCalledTimes(1);
    expect(markMilestoneNotified).toHaveBeenCalledWith(positiveHabit.id, 1);
    expect(markMilestoneNotified).toHaveBeenCalledWith(positiveHabit.id, 3);
  });

  it("never re-announces badges grandfathered from the cumulative rules", async () => {
    await checkAndNotifyPositiveMilestone(positiveHabit, {
      longest: 7,
      legacyUnlockedThreshold: 25,
    });
    expect(LocalNotifications.schedule).not.toHaveBeenCalled();
  });

  it("announces a threshold beyond the grandfathered level once the record beats it", async () => {
    await checkAndNotifyPositiveMilestone(positiveHabit, {
      longest: 50,
      legacyUnlockedThreshold: 25,
    });
    expect(LocalNotifications.schedule).toHaveBeenCalledTimes(1);
    const call = vi.mocked(LocalNotifications.schedule).mock.calls[0]![0];
    expect(call.notifications[0]?.title).toContain("🌸");
    expect(markMilestoneNotified).toHaveBeenCalledTimes(1);
    expect(markMilestoneNotified).toHaveBeenCalledWith(positiveHabit.id, 50);
  });

  it("does nothing when notification permission is not granted", async () => {
    vi.mocked(LocalNotifications.checkPermissions).mockResolvedValue({ display: "denied" });
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(1));
    expect(LocalNotifications.schedule).not.toHaveBeenCalled();
  });

  it("uses a notification ID within the buildMilestones domain", async () => {
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(1));
    const call = vi.mocked(LocalNotifications.schedule).mock.calls[0]![0];
    const id = call.notifications[0]?.id ?? 0;
    expect(id).toBeGreaterThanOrEqual(NOTIF_DOMAIN_OFFSET.buildMilestones);
    expect(id).toBeLessThan(NOTIF_DOMAIN_OFFSET.buildMilestones + 1_000_000);
  });

  it("carries a 'positiveHabit' deep-link extra pointing at the positive habit ID", async () => {
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(1));
    const call = vi.mocked(LocalNotifications.schedule).mock.calls[0]![0];
    expect(call.notifications[0]?.extra).toEqual({ kind: "positiveHabit", entityId: "5" });
  });

  it("marks the threshold as notified after firing", async () => {
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(1));
    expect(markMilestoneNotified).toHaveBeenCalledWith(positiveHabit.id, 1);
  });

  it("schedules on the dedicated reminder channel", async () => {
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(1));
    expect(LocalNotifications.createChannel).toHaveBeenCalledWith(
      expect.objectContaining({ id: REMINDER_CHANNEL_ID }),
    );
    const call = vi.mocked(LocalNotifications.schedule).mock.calls[0]![0];
    expect(call.notifications[0]?.channelId).toBe(REMINDER_CHANNEL_ID);
  });

  it("does not re-fire when the threshold was already notified (streak broken and rebuilt)", async () => {
    vi.mocked(hasNotifiedMilestone).mockResolvedValue(true);
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(1));
    expect(LocalNotifications.schedule).not.toHaveBeenCalled();
    expect(markMilestoneNotified).not.toHaveBeenCalled();
  });

  it("does not mark the threshold as notified when LocalNotifications.schedule fails", async () => {
    // A failed schedule() call (plugin error, exact-alarm restriction, timeout) must not be
    // treated as "notified" - this is a one-shot reactive notification with no retry-at-boot
    // path (unlike scheduleMilestoneNotifications), so marking it here would silently and
    // permanently lose that milestone notification for the user.
    vi.mocked(LocalNotifications.schedule).mockRejectedValue(new Error("plugin error"));
    await checkAndNotifyPositiveMilestone(positiveHabit, reached(1));
    expect(markMilestoneNotified).not.toHaveBeenCalled();
  });
});
