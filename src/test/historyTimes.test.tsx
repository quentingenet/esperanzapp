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
  getLogsByHabit: vi.fn(),
  deleteRelapse: vi.fn(),
}));

vi.mock("@/hooks", async () => ({
  useDateLocale: () => fr,
  useHabits: () => ({ habits: mocks.habits, loadHabits: vi.fn(), loading: false }),
  useHabitLogs: () => ({
    getLogsByHabit: mocks.getLogsByHabit,
    deleteRelapse: mocks.deleteRelapse,
  }),
  useJournal: (await vi.importActual<typeof import("@/hooks/useJournal")>("@/hooks/useJournal"))
    .useJournal,
}));
vi.mock("@/db", () => ({
  getAllHabitLogs: vi.fn(),
  getDayNotes: vi.fn().mockResolvedValue([]),
  getEntryTagsByOwner: vi.fn().mockResolvedValue({}),
  getAllEntryTags: vi.fn().mockResolvedValue([]),
  getCustomTags: vi.fn().mockResolvedValue([]),
}));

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
    mocks.getLogsByHabit.mockImplementation(() => Promise.resolve(mocks.logs));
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
    const relapseButton = screen.getByRole("button", { name: "habitDetail.relapse" });
    // the relapse entry point waits for the logs, so firstStartAt is never a stale fallback
    await waitFor(() => {
      expect(relapseButton).toBeEnabled();
    });
    await user.click(relapseButton);
    const confirm = () => screen.getByRole("button", { name: "relapse.confirmButton" });
    await user.click(screen.getByRole("gridcell", { name: "20" }));
    // default time 14:00 is before the first start (16:00) once the logs are loaded
    await waitFor(() => {
      expect(confirm()).toBeDisabled();
    });
    await user.click(screen.getByRole("gridcell", { name: "21" }));
    expect(confirm()).toBeEnabled();
  });

  it("the relapse button stays disabled until the habit's logs are loaded", async () => {
    let resolveLogs: (logs: HabitLog[]) => void = () => {};
    mocks.getLogsByHabit.mockImplementation(
      () =>
        new Promise<HabitLog[]>((resolve) => {
          resolveLogs = resolve;
        }),
    );
    const stats: HabitStats = {
      currentStreak: 4,
      longestStreak: 4,
      totalRelapses: 0,
      averageStreak: 4,
      startDate: "2025-06-20",
      lastRelapseDate: null,
      currentStreakStart: "2025-06-20",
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
    const relapseButton = screen.getByRole("button", { name: "habitDetail.relapse" });
    expect(relapseButton).toBeDisabled();
    resolveLogs([{ id: "1", habitId: "1", eventType: "start", eventDate: "2025-06-20" }]);
    await waitFor(() => {
      expect(relapseButton).toBeEnabled();
    });
  });

  it("validates against the earliest start, whatever the DB order of the logs", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    const first = toEventTimestamp(new Date(2025, 5, 20, 16, 0));
    const restart = toEventTimestamp(new Date(2025, 5, 23, 10, 0));
    mocks.logs = [
      { id: "3", habitId: "1", eventType: "start", eventDate: restart },
      { id: "2", habitId: "1", eventType: "relapse", eventDate: restart },
      { id: "1", habitId: "1", eventType: "start", eventDate: first },
    ];
    const stats: HabitStats = {
      currentStreak: 2,
      longestStreak: 2,
      totalRelapses: 1,
      averageStreak: 2,
      startDate: "2025-06-20",
      lastRelapseDate: "2025-06-23",
      currentStreakStart: restart,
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
    const relapseButton = screen.getByRole("button", { name: "habitDetail.relapse" });
    await waitFor(() => {
      expect(relapseButton).toBeEnabled();
    });
    await user.click(relapseButton);
    const confirm = () => screen.getByRole("button", { name: "relapse.confirmButton" });
    // June 21 at 14:00: after the first start (June 20 16:00), before the restart
    await user.click(screen.getByRole("gridcell", { name: "21" }));
    expect(confirm()).toBeEnabled();
    await user.click(screen.getByRole("gridcell", { name: "20" }));
    expect(confirm()).toBeDisabled();
  });
});

describe("habit detail -> delete a relapse from the history", () => {
  const stats: HabitStats = {
    currentStreak: 0,
    longestStreak: 12,
    totalRelapses: 1,
    averageStreak: 6,
    startDate: "2026-11-20",
    lastRelapseDate: "2026-12-02",
    currentStreakStart: relapseAt,
  };
  const renderModal = (onRelapseDeleted = vi.fn()) =>
    render(
      <HabitDetailModal
        habit={habit}
        stats={stats}
        userName=""
        onClose={vi.fn()}
        onRelapse={vi.fn()}
        onRelapseDeleted={onRelapseDeleted}
      />,
    );

  beforeEach(() => {
    let current: HabitLog[] = logs;
    mocks.getLogsByHabit.mockReset().mockImplementation(() => Promise.resolve(current));
    mocks.deleteRelapse.mockReset().mockImplementation(() => {
      current = [logs[0]!];
      return Promise.resolve();
    });
  });

  it("asks for confirmation, deletes the pair, reloads the history and notifies the parent", async () => {
    const user = userEvent.setup();
    const onRelapseDeleted = vi.fn();
    renderModal(onRelapseDeleted);
    await user.click(screen.getByRole("tab", { name: "habitDetail.history" }));
    await user.click(await screen.findByRole("button", { name: "history.deleteRelapse" }));
    expect(screen.getByText("history.deleteRelapseConfirmBody")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "common.delete" }));
    expect(mocks.deleteRelapse).toHaveBeenCalledWith("1", "2");
    await waitFor(() => {
      expect(screen.queryByText("02/12/2026 à 20h41")).not.toBeInTheDocument();
    });
    expect(screen.getByText("20/11/2026")).toBeInTheDocument();
    expect(onRelapseDeleted).toHaveBeenCalledOnce();
  });

  it("cancelling the confirmation deletes nothing", async () => {
    const user = userEvent.setup();
    const onRelapseDeleted = vi.fn();
    renderModal(onRelapseDeleted);
    await user.click(screen.getByRole("tab", { name: "habitDetail.history" }));
    await user.click(await screen.findByRole("button", { name: "history.deleteRelapse" }));
    await user.click(screen.getByRole("button", { name: "common.cancel" }));
    expect(mocks.deleteRelapse).not.toHaveBeenCalled();
    expect(onRelapseDeleted).not.toHaveBeenCalled();
    expect(screen.getByText("02/12/2026 à 20h41")).toBeInTheDocument();
  });

  it("a refused deletion keeps the history and does not notify the parent", async () => {
    mocks.deleteRelapse.mockReset().mockRejectedValue(new Error("no paired restart"));
    const user = userEvent.setup();
    const onRelapseDeleted = vi.fn();
    renderModal(onRelapseDeleted);
    await user.click(screen.getByRole("tab", { name: "habitDetail.history" }));
    await user.click(await screen.findByRole("button", { name: "history.deleteRelapse" }));
    await user.click(screen.getByRole("button", { name: "common.delete" }));
    await waitFor(() => {
      expect(screen.queryByText("history.deleteRelapseConfirmBody")).not.toBeInTheDocument();
    });
    expect(onRelapseDeleted).not.toHaveBeenCalled();
    expect(screen.getByText("02/12/2026 à 20h41")).toBeInTheDocument();
  });
});
