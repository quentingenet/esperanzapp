// History screens show the time of timestamped events ("02/12/2026 à 20h41") and only the
// date for legacy date-only events; the habit detail passes the first start to the relapse
// dialog so a relapse cannot be placed before it.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fr } from "date-fns/locale/fr";
import { HabitHistoryTab } from "@/components/habits/HabitHistoryTab";
import { HabitDetailModal } from "@/components/habits/HabitDetailModal";
import { ReduceHistoryTab } from "@/components/home/ReduceHistoryTab";
import { getAllHabitLogs } from "@/db";
import { toEventTimestamp } from "@/utils/dates";
import type { Habit, HabitLog, HabitStats } from "@/types";

const mocks = vi.hoisted(() => ({
  habits: [] as unknown[],
  logs: [] as unknown[],
}));

vi.mock("@/hooks", () => ({
  useDateLocale: () => fr,
  useHabits: () => ({ habits: mocks.habits, loadHabits: vi.fn(), loading: false }),
  useHabitLogs: () => ({ getLogsByHabit: vi.fn().mockResolvedValue(mocks.logs) }),
}));
vi.mock("@/db", () => ({ getAllHabitLogs: vi.fn() }));

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  const t = (key: string, o?: Record<string, unknown>) => {
    if (key === "history.timeFormat") return "HH'h'mm";
    if (key === "history.dateAtTime") return `${String(o?.["date"])} à ${String(o?.["time"])}`;
    return key;
  };
  return { ...actual, useTranslation: () => ({ t, i18n: { language: "fr" } }) };
});

const habit: Habit = {
  id: "1",
  label: "Tabac",
  icon: "M1 1",
  color: "#e53935",
  bgColor: "#ffebee",
  startDate: "2026-11-20",
  createdAt: "2026-11-20T08:00:00.000Z",
};
const relapseAt = toEventTimestamp(new Date(2026, 11, 2, 20, 41, 37));
const logs: HabitLog[] = [
  { id: "1", habitId: "1", eventType: "start", eventDate: "2026-11-20" },
  { id: "2", habitId: "1", eventType: "relapse", eventDate: relapseAt },
  { id: "3", habitId: "1", eventType: "start", eventDate: relapseAt },
];

describe("history shows hours and minutes", () => {
  it("habit history: timestamped -> date + time, legacy -> date only", () => {
    render(
      <HabitHistoryTab logs={[{ ...logs[1]!, displayKey: "history.relapseRestart" }, logs[0]!]} />,
    );
    expect(screen.getByText("02/12/2026 à 20h41")).toBeInTheDocument();
    expect(screen.getByText("20/11/2026")).toBeInTheDocument();
  });

  it("global history: same format, newest first", async () => {
    mocks.habits = [habit];
    vi.mocked(getAllHabitLogs).mockResolvedValue(logs);
    render(<ReduceHistoryTab />);
    const timed = await screen.findByText("02/12/2026 à 20h41");
    const legacy = screen.getByText("20/11/2026");
    expect(timed.compareDocumentPosition(legacy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("habit detail -> relapse dialog", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2025, 5, 25, 14, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a relapse cannot be placed before the habit's first start time", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    mocks.logs = [
      {
        id: "1",
        habitId: "1",
        eventType: "start",
        eventDate: toEventTimestamp(new Date(2025, 5, 20, 16, 0)),
      },
    ];
    const stats: HabitStats = {
      currentStreak: 4,
      longestStreak: 4,
      totalRelapses: 0,
      averageStreak: 4,
      startDate: "2025-06-20",
      lastRelapseDate: null,
      currentStreakStart: (mocks.logs[0] as HabitLog).eventDate,
    };
    render(
      <HabitDetailModal
        habit={{ ...habit, startDate: "2025-06-20" }}
        stats={stats}
        userName=""
        onClose={vi.fn()}
        onRelapse={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "habitDetail.relapse" }));
    const confirm = () => screen.getByRole("button", { name: "relapse.confirmButton" });
    await user.click(screen.getByRole("gridcell", { name: "20" }));
    // default time 14:00 is before the first start (16:00) once the logs are loaded
    await waitFor(() => {
      expect(confirm()).toBeDisabled();
    });
    await user.click(screen.getByRole("gridcell", { name: "21" }));
    expect(confirm()).toBeEnabled();
  });
});
