// Characterization tests: freeze the milestone notification schedule for a streak that
// started with a legacy date-only log (pre-v1.3.0 data, or a habit back-dated to a past day).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { addDays } from "date-fns";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { GRADES } from "@/utils/grades";
import { scheduleMilestoneNotifications } from "@/utils/milestoneNotifications";

vi.mock("@/i18n", () => ({ default: { t: (key: string) => key } }));
vi.mock("@/db", () => ({ getAllHabits: vi.fn(), getAllHabitLogs: vi.fn() }));

function scheduledTimes(): number[] {
  const call = vi.mocked(LocalNotifications.schedule).mock.calls[0]![0] as {
    notifications: { schedule: { at: Date } }[];
  };
  return call.notifications.map((n) => n.schedule.at.getTime());
}

function legacyExpected(startY: number, startM: number, startD: number, fromIndex = 0): number[] {
  return GRADES.map((g, i) => {
    const d = addDays(new Date(startY, startM, startD), g.threshold);
    const min = 10 * 60 + i * 10;
    d.setHours(Math.floor(min / 60), min % 60, 0, 0);
    return d.getTime();
  }).slice(fromIndex);
}

describe("legacy milestone schedule is frozen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(Capacitor.getPlatform).mockReturnValue("android");
    vi.mocked(LocalNotifications.checkPermissions).mockResolvedValue({ display: "granted" });
    vi.mocked(LocalNotifications.schedule).mockResolvedValue({} as never);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
    vi.mocked(Capacitor.getPlatform).mockReturnValue("web");
    vi.clearAllMocks();
  });

  it("fires each grade on its calendar day at 10:00 + 10 min stagger", async () => {
    vi.setSystemTime(new Date(2025, 0, 15, 7, 0));
    await scheduleMilestoneNotifications("1", "2025-01-15");
    expect(scheduledTimes()).toEqual(legacyExpected(2025, 0, 15));
  });

  it("keeps today's milestone even if its hour passed, drops yesterday's", async () => {
    vi.setSystemTime(new Date(2025, 0, 18, 23, 0));
    // start Jan 15: grade 1 -> Jan 16 (dropped), grade 3 -> Jan 18 (kept, fires immediately)
    await scheduleMilestoneNotifications("1", "2025-01-15");
    expect(scheduledTimes()).toEqual(legacyExpected(2025, 0, 15, 1));
  });

  it("is DST-stable (wall-clock 10:00 on both sides of the switch)", async () => {
    vi.setSystemTime(new Date(2025, 2, 20, 9, 0));
    await scheduleMilestoneNotifications("1", "2025-03-20");
    expect(scheduledTimes()).toEqual(legacyExpected(2025, 2, 20));
  });
});
