// Milestone notifications for streaks started at an exact time (v1.3.0+): a milestone is
// never announced before the in-app counter shows it.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { GRADES } from "./grades";
import {
  rescheduleAllMilestoneNotifications,
  scheduleMilestoneNotifications,
} from "./milestoneNotifications";
import { toEventTimestamp } from "./dates";
import { getAllHabits, getAllHabitLogs } from "@/db";
import type { Habit } from "@/types";

vi.mock("@/i18n", () => ({ default: { t: (key: string) => key } }));
vi.mock("@/db", () => ({ getAllHabits: vi.fn(), getAllHabitLogs: vi.fn() }));

const at = (i: number): Date => {
  const call = vi.mocked(LocalNotifications.schedule).mock.calls[0]![0] as {
    notifications: { id: number; schedule: { at: Date } }[];
  };
  return call.notifications[i]!.schedule.at;
};
const idx = (threshold: number) => GRADES.findIndex((g) => g.threshold === threshold);
const slot = (i: number) => 10 * 60 + i * 10;

describe("scheduleMilestoneNotifications with a timestamped start", () => {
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

  it("start at 08:00: milestone fires at the usual morning slot (already reached)", async () => {
    vi.setSystemTime(new Date(2025, 0, 15, 8, 30));
    await scheduleMilestoneNotifications("1", toEventTimestamp(new Date(2025, 0, 15, 8, 0)));
    const i = idx(7);
    const expected = new Date(2025, 0, 22);
    expected.setMinutes(slot(i));
    expect(at(i)).toEqual(expected);
  });

  it("start at 15:00: milestone fires exactly when reached, not at the morning slot", async () => {
    vi.setSystemTime(new Date(2025, 0, 15, 15, 30));
    await scheduleMilestoneNotifications("1", toEventTimestamp(new Date(2025, 0, 15, 15, 0)));
    expect(at(idx(7))).toEqual(new Date(2025, 0, 22, 15, 0));
  });

  it("relapse at 23:00: the 7-day milestone waits for the next morning (not day 7 at 10:00)", async () => {
    vi.setSystemTime(new Date(2025, 0, 15, 23, 5));
    await scheduleMilestoneNotifications("1", toEventTimestamp(new Date(2025, 0, 15, 23, 0)));
    const i = idx(7);
    const expected = new Date(2025, 0, 23);
    expected.setMinutes(slot(i));
    expect(at(i)).toEqual(expected);
    expect(at(i).getTime()).toBeGreaterThan(new Date(2025, 0, 22, 23, 0).getTime());
  });

  it("never schedules a milestone before it is reached", async () => {
    for (const hour of [0, 6, 9, 10, 12, 18, 21, 22, 23]) {
      vi.mocked(LocalNotifications.schedule).mockClear();
      const start = new Date(2025, 4, 10, hour, 30);
      vi.setSystemTime(start);
      await scheduleMilestoneNotifications("1", toEventTimestamp(start));
      GRADES.forEach((g, i) => {
        const reached = new Date(start);
        reached.setDate(reached.getDate() + g.threshold);
        expect(at(i).getTime()).toBeGreaterThanOrEqual(reached.getTime());
      });
    }
  });

  it("rescheduleAll uses the latest start instant, including its time", async () => {
    vi.setSystemTime(new Date(2025, 0, 15, 23, 5));
    const habit: Habit = {
      id: "1",
      label: "A",
      icon: "x",
      color: "#000000",
      bgColor: "#ffffff",
      startDate: "2025-01-01",
      createdAt: "2025-01-01T00:00:00.000Z",
    };
    const r = toEventTimestamp(new Date(2025, 0, 15, 23, 0));
    vi.mocked(getAllHabits).mockResolvedValue([habit]);
    vi.mocked(getAllHabitLogs).mockResolvedValue([
      { id: "1", habitId: "1", eventType: "start", eventDate: "2025-01-01" },
      { id: "2", habitId: "1", eventType: "relapse", eventDate: r },
      { id: "3", habitId: "1", eventType: "start", eventDate: r },
    ]);
    vi.mocked(LocalNotifications.getPending).mockResolvedValue({ notifications: [] });
    await rescheduleAllMilestoneNotifications();
    // grade 1 day: reached Jan 16 23:00 -> quiet hours -> Jan 17 at its slot
    const expected = new Date(2025, 0, 17);
    expected.setMinutes(slot(0));
    expect(at(0)).toEqual(expected);
  });

  it("quiet hours start exactly at 22:00 (21:59 is announced on the spot)", async () => {
    const i = idx(7);
    vi.setSystemTime(new Date(2025, 0, 15, 21, 59));
    await scheduleMilestoneNotifications("1", toEventTimestamp(new Date(2025, 0, 15, 21, 59)));
    expect(at(i)).toEqual(new Date(2025, 0, 22, 21, 59));

    vi.mocked(LocalNotifications.schedule).mockClear();
    vi.setSystemTime(new Date(2025, 0, 15, 22, 0));
    await scheduleMilestoneNotifications("1", toEventTimestamp(new Date(2025, 0, 15, 22, 0)));
    const nextMorning = new Date(2025, 0, 23);
    nextMorning.setMinutes(slot(i));
    expect(at(i)).toEqual(nextMorning);
  });

  it("rescheduleAll picks the later of two starts on the same day (legacy midnight vs 14:00)", async () => {
    vi.setSystemTime(new Date(2025, 0, 15, 14, 5));
    const habit: Habit = {
      id: "1",
      label: "A",
      icon: "x",
      color: "#000000",
      bgColor: "#ffffff",
      startDate: "2025-01-15",
      createdAt: "2025-01-15T00:00:00.000Z",
    };
    const r = toEventTimestamp(new Date(2025, 0, 15, 14, 0));
    vi.mocked(getAllHabits).mockResolvedValue([habit]);
    // the timestamped start comes first in DB order: selection must not depend on it
    vi.mocked(getAllHabitLogs).mockResolvedValue([
      { id: "3", habitId: "1", eventType: "start", eventDate: r },
      { id: "2", habitId: "1", eventType: "relapse", eventDate: r },
      { id: "1", habitId: "1", eventType: "start", eventDate: "2025-01-15" },
    ]);
    vi.mocked(LocalNotifications.getPending).mockResolvedValue({ notifications: [] });
    await rescheduleAllMilestoneNotifications();
    // 1-day grade: reached Jan 16 14:00 (after its 10:00 slot) -> fires at 14:00, not at 10:00
    expect(at(0)).toEqual(new Date(2025, 0, 16, 14, 0));
  });
});
