// ReduceHabitsTab wiring: undo toast after a relapse, refresh after a deletion from the history,
// and the streak clock reloading stats when a 24h boundary passes.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fr } from "date-fns/locale/fr";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { InAppReview } from "@capacitor-community/in-app-review";
import { ReduceHabitsTab } from "./ReduceHabitsTab";
import { useToastStore } from "@/store/toastStore";
import { toEventTimestamp } from "@/utils/dates";
import {
  cancelMilestoneNotifications,
  scheduleMilestoneNotifications,
} from "@/utils/milestoneNotifications";
import type { Habit, HabitStats } from "@/types";

const habit: Habit = {
  id: "1",
  label: "Tabac",
  icon: "M1 1",
  color: "#e53935",
  bgColor: "#ffebee",
  startDate: "2025-06-01",
  createdAt: "2025-06-01T08:00:00.000Z",
};

const mocks = vi.hoisted(() => ({
  getStatsBatch: vi.fn(),
  recordRelapse: vi.fn(),
  deleteRelapse: vi.fn(),
  getLogsByHabit: vi.fn(),
  loadHabits: vi.fn(),
  habits: [] as unknown[],
}));

vi.mock("@/hooks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks")>();
  return {
    ...actual,
    useDateLocale: () => fr,
    useHabits: () => ({
      habits: mocks.habits,
      loading: false,
      error: null,
      loadHabits: mocks.loadHabits,
      addHabitWithInitialLog: vi.fn(),
      editHabit: vi.fn(),
      deleteHabit: vi.fn(),
      reorderHabits: vi.fn(),
      saveHabitsOrder: vi.fn(),
    }),
    useHabitLogs: () => ({
      getStatsBatch: mocks.getStatsBatch,
      recordRelapse: mocks.recordRelapse,
      deleteRelapse: mocks.deleteRelapse,
      getLogsByHabit: mocks.getLogsByHabit,
    }),
    useNotifications: () => ({
      getPermissionStatus: vi.fn().mockResolvedValue(true),
      requestPermission: vi.fn(),
      getExactAlarmStatus: vi.fn(),
      openExactAlarmSettings: vi.fn(),
    }),
  };
});
vi.mock("@/utils/milestoneNotifications", () => ({
  cancelMilestoneNotifications: vi.fn().mockResolvedValue(undefined),
  scheduleMilestoneNotifications: vi.fn().mockResolvedValue(undefined),
  rescheduleAllMilestoneNotifications: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  const t = (key: string) => (key === "history.timeFormat" ? "HH:mm" : key);
  return { ...actual, useTranslation: () => ({ t, i18n: { language: "fr" } }) };
});

const statsFrom = (currentStreakStart: string, currentStreak: number): HabitStats => ({
  currentStreak,
  longestStreak: Math.max(currentStreak, 20),
  totalRelapses: 1,
  averageStreak: 10,
  startDate: "2025-06-01",
  lastRelapseDate: null,
  currentStreakStart,
});

describe("ReduceHabitsTab", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2025, 5, 25, 14, 0));
    mocks.habits = [habit];
    mocks.loadHabits.mockReset().mockResolvedValue(undefined);
    mocks.getLogsByHabit
      .mockReset()
      .mockResolvedValue([{ id: "1", habitId: "1", eventType: "start", eventDate: "2025-06-01" }]);
    mocks.getStatsBatch.mockReset().mockResolvedValue({ "1": statsFrom("2025-06-01", 24) });
    mocks.recordRelapse.mockReset().mockResolvedValue("41");
    mocks.deleteRelapse.mockReset().mockResolvedValue(undefined);
    vi.mocked(cancelMilestoneNotifications).mockClear();
    vi.mocked(scheduleMilestoneNotifications).mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    act(() => {
      useToastStore.setState({ open: false, holds: 0, pending: null });
    });
  });

  async function recordRelapseFromDetail() {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    render(<ReduceHabitsTab />);
    await user.click(await screen.findByText("Tabac"));
    const relapseButton = screen.getByRole("button", { name: "habitDetail.relapse" });
    await waitFor(() => {
      expect(relapseButton).toBeEnabled();
    });
    await user.click(relapseButton);
    await user.click(screen.getByRole("button", { name: "relapse.confirmButton" }));
    // the triggers sheet opens with the confirmation and its undo at the top
    expect(await screen.findByRole("status")).toHaveTextContent("relapse.recorded");
    return user;
  }

  it("confirms the relapse in the triggers sheet, without a toast covering it", async () => {
    await recordRelapseFromDetail();
    expect(mocks.recordRelapse).toHaveBeenCalledWith("1", expect.any(String));
    expect(screen.getByText("journal.trigger.title")).toBeInTheDocument();
    expect(useToastStore.getState().open).toBe(false);
  });

  it("undoing from the sheet deletes exactly that relapse, then confirms it once the sheet is closed", async () => {
    const user = await recordRelapseFromDetail();
    mocks.getStatsBatch.mockClear();
    vi.mocked(cancelMilestoneNotifications).mockClear();
    vi.mocked(scheduleMilestoneNotifications).mockClear();

    await user.click(
      within(screen.getByRole("status")).getByRole("button", { name: "relapse.undo" }),
    );

    expect(mocks.deleteRelapse).toHaveBeenCalledWith("1", "41");
    await waitFor(() => {
      expect(screen.queryByText("journal.trigger.title")).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(useToastStore.getState()).toMatchObject({ open: true, message: "relapse.undone" });
    });
    // milestones rescheduled from the restored streak start
    await waitFor(() => {
      expect(scheduleMilestoneNotifications).toHaveBeenCalledWith("1", "2025-06-01");
    });
    expect(cancelMilestoneNotifications).toHaveBeenCalledWith("1");
  });

  it("no sheet and no undo when the relapse could not be stored with an id", async () => {
    mocks.recordRelapse.mockResolvedValue(null);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    render(<ReduceHabitsTab />);
    await user.click(await screen.findByText("Tabac"));
    const relapseButton = screen.getByRole("button", { name: "habitDetail.relapse" });
    await waitFor(() => {
      expect(relapseButton).toBeEnabled();
    });
    await user.click(relapseButton);
    await user.click(screen.getByRole("button", { name: "relapse.confirmButton" }));
    await waitFor(() => {
      expect(mocks.recordRelapse).toHaveBeenCalled();
    });
    expect(useToastStore.getState().action).toBeNull();
    expect(screen.queryByText("journal.trigger.title")).not.toBeInTheDocument();
  });

  it("a failed undo reports an error", async () => {
    mocks.deleteRelapse.mockRejectedValue(new Error("boom"));
    const user = await recordRelapseFromDetail();
    await user.click(
      within(screen.getByRole("status")).getByRole("button", { name: "relapse.undo" }),
    );
    await waitFor(() => {
      expect(useToastStore.getState()).toMatchObject({ open: true, severity: "error" });
    });
  });

  it("reloads the stats when the next 24h boundary passes", async () => {
    // streak started yesterday at 15:00 -> gains its next day today at 15:00
    const start = toEventTimestamp(new Date(2025, 5, 24, 15, 0));
    mocks.getStatsBatch.mockResolvedValue({ "1": statsFrom(start, 0) });
    render(<ReduceHabitsTab />);
    await screen.findByText("Tabac");
    // let the first stats load resolve: the clock arms its timer from those stats
    await act(async () => {
      await Promise.resolve();
    });
    const calls = mocks.getStatsBatch.mock.calls.length;
    act(() => {
      vi.advanceTimersByTime(60 * 60 * 1000 - 5_000); // 14:59:55
    });
    expect(mocks.getStatsBatch.mock.calls.length).toBe(calls);
    act(() => {
      vi.advanceTimersByTime(6_100); // just after 15:00
    });
    await waitFor(() => {
      expect(mocks.getStatsBatch.mock.calls.length).toBe(calls + 1);
    });
  });

  it("offers a Play Store rating shortly after a newly unlocked milestone appears", async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(App.addListener).mockResolvedValue({
      remove: vi.fn().mockResolvedValue(undefined),
    });
    vi.mocked(InAppReview.requestReview).mockClear();
    localStorage.setItem(
      "review_prompt_state",
      JSON.stringify({
        firstSeenAt: new Date(2025, 5, 1).toISOString(),
        seenThresholds: { "1": 3 },
        promptCount: 0,
        lastPromptVersion: null,
      }),
    );
    mocks.getStatsBatch.mockResolvedValue({ "1": statsFrom("2025-06-18", 7) });
    try {
      render(<ReduceHabitsTab />);
      await screen.findByText("Tabac");
      await act(async () => {
        await Promise.resolve();
      });
      expect(InAppReview.requestReview).not.toHaveBeenCalled();
      act(() => {
        vi.advanceTimersByTime(2_000);
      });
      await waitFor(() => {
        expect(InAppReview.requestReview).toHaveBeenCalledOnce();
      });
    } finally {
      vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
      localStorage.removeItem("review_prompt_state");
    }
  });
});
