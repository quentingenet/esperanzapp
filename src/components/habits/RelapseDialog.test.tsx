import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { format } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isEventTimestamp, toEventTimestamp, toInstant } from "@/utils/dates";
import { RelapseDialog } from "./RelapseDialog";
import type { Habit, HabitStats } from "@/types";

const tMap: Record<string, string> = {
  "relapse.messages.before7days":
    "{{name}}, ces {{days}} jours comptent. Tu recommences aujourd'hui.",
  "relapse.messages.between7and30days":
    "{{name}}, tu as tenu {{days}} jours. Ce n'est pas une défaite.",
  "relapse.messages.after30days": "{{name}}, tu as tenu {{days}} jours. C'est immense.",
  "relapse.messages.day0": "{{name}}, l'important c'est d'essayer.",
};

vi.mock("@/hooks", () => ({
  useDateLocale: () => undefined,
}));

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, opts?: Record<string, unknown>) => {
        const template = tMap[key] ?? key;
        if (!opts) return template;
        return template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
          const val = opts[k];
          return typeof val === "string" || typeof val === "number" ? String(val) : "";
        });
      },
    }),
  };
});

const habit: Habit = {
  id: "h1",
  label: "No alcohol",
  icon: "bottle",
  color: "#e53935",
  bgColor: "#ffebee",
  startDate: "2020-01-01",
  createdAt: "2020-01-01T00:00:00.000Z",
};

const stats: HabitStats = {
  currentStreak: 10,
  longestStreak: 30,
  totalRelapses: 2,
  averageStreak: 15,
  startDate: "2020-01-01",
  lastRelapseDate: "2025-06-20",
  currentStreakStart: "2025-06-21",
};

function renderDialog(
  open: boolean,
  overrides: { onConfirm?: (d: string) => void; onCancel?: () => void } = {},
) {
  return render(
    <RelapseDialog
      open={open}
      habit={habit}
      stats={stats}
      userName="Quentin"
      onConfirm={overrides.onConfirm ?? vi.fn()}
      onCancel={overrides.onCancel ?? vi.fn()}
    />,
  );
}

describe("RelapseDialog", () => {
  it("does not render when closed", () => {
    renderDialog(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("renders title and action buttons when open", () => {
    renderDialog(true);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("relapse.confirmTitle")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "relapse.cancelButton" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "relapse.confirmButton" })).toBeInTheDocument();
  });

  it("calls onCancel when the cancel button is clicked", async () => {
    const onCancel = vi.fn();
    const user = userEvent.setup();
    renderDialog(true, { onCancel });
    await user.click(screen.getByRole("button", { name: "relapse.cancelButton" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  // v1.3.0: a relapse today is recorded at the exact current instant (24h streak days),
  // no longer as a bare yyyy-MM-dd date.
  it("calls onConfirm with the current instant (timestamp) by default", async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    renderDialog(true, { onConfirm });
    const before = Date.now();
    await user.click(screen.getByRole("button", { name: "relapse.confirmButton" }));
    const sent = onConfirm.mock.calls[0]![0] as string;
    expect(isEventTimestamp(sent)).toBe(true);
    expect(sent.slice(0, 10)).toBe(format(new Date(), "yyyy-MM-dd"));
    const sentMs = toInstant(sent).getTime();
    // second precision
    expect(sentMs).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000);
    expect(sentMs).toBeLessThanOrEqual(Date.now());
  });

  describe("time of the relapse", () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2025, 5, 25, 14, 0));
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
    const confirm = () => screen.getByRole("button", { name: "relapse.confirmButton" });
    const sentInstant = (fn: ReturnType<typeof vi.fn>) =>
      toInstant(fn.mock.calls[0]![0] as string).getTime();
    async function shiftHours(user: ReturnType<typeof setup>, key: string, times: number) {
      await user.click(screen.getByRole("spinbutton", { name: "Hours" }));
      await user.keyboard(key.repeat(times));
    }
    function renderWith(
      onConfirm: () => void,
      extra: Partial<React.ComponentProps<typeof RelapseDialog>> = {},
    ) {
      return render(
        <RelapseDialog
          open
          habit={habit}
          stats={stats}
          userName="Quentin"
          onConfirm={onConfirm}
          onCancel={vi.fn()}
          {...extra}
        />,
      );
    }

    it("shows the time field for today too", () => {
      renderWith(vi.fn());
      expect(screen.getAllByLabelText("relapse.timeLabel").length).toBeGreaterThan(0);
    });

    it("today at an earlier hour records that time", async () => {
      const onConfirm = vi.fn();
      const user = setup();
      renderWith(onConfirm);
      await shiftHours(user, "{ArrowDown}", 1);
      await user.click(confirm());
      expect(sentInstant(onConfirm)).toBe(new Date(2025, 5, 25, 13, 0).getTime());
    });

    it("today at a later hour (future) cannot be confirmed", async () => {
      const user = setup();
      renderWith(vi.fn());
      await shiftHours(user, "{ArrowUp}", 1);
      expect(confirm()).toBeDisabled();
    });

    it("a past day records the chosen day at the selected time", async () => {
      const onConfirm = vi.fn();
      const user = setup();
      renderWith(onConfirm);
      await user.click(screen.getByRole("gridcell", { name: "20" }));
      await user.click(confirm());
      const sent = onConfirm.mock.calls[0]![0] as string;
      expect(isEventTimestamp(sent)).toBe(true);
      expect(sentInstant(onConfirm)).toBe(new Date(2025, 5, 20, 14, 0).getTime());
    });

    it("can be placed before a more recent relapse (same day and earlier days)", async () => {
      const onConfirm = vi.fn();
      const user = setup();
      // latest relapse/restart: today at 13:30
      renderWith(onConfirm, {
        stats: { ...stats, currentStreakStart: toEventTimestamp(new Date(2025, 5, 25, 13, 30)) },
      });
      await shiftHours(user, "{ArrowDown}", 1); // today 13:00, before 13:30
      expect(confirm()).toBeEnabled();
      await user.click(screen.getByRole("gridcell", { name: "18" })); // a week before
      expect(confirm()).toBeEnabled();
      await user.click(confirm());
      expect(sentInstant(onConfirm)).toBe(new Date(2025, 5, 18, 13, 0).getTime());
    });

    it("a cleared time field blocks confirmation instead of falling back to now", async () => {
      const user = setup();
      renderWith(vi.fn());
      await user.click(screen.getByRole("spinbutton", { name: "Hours" }));
      await user.keyboard("{Backspace}");
      expect(confirm()).toBeDisabled();
    });

    it("reopening after cancel starts again from the current time", async () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();
      const user = setup();
      const props = { habit, stats, userName: "Quentin", onConfirm, onCancel };
      const { rerender } = render(<RelapseDialog open {...props} />);
      await shiftHours(user, "{ArrowDown}", 1); // 13:00
      await user.click(screen.getByRole("button", { name: "relapse.cancelButton" }));
      expect(onCancel).toHaveBeenCalledOnce();
      rerender(<RelapseDialog open={false} {...props} />);
      vi.setSystemTime(new Date(2025, 5, 25, 15, 30));
      rerender(<RelapseDialog open {...props} />);
      await user.click(confirm());
      // untouched again -> exact current instant, not the 13:00 picked before cancelling
      expect(sentInstant(onConfirm)).toBeGreaterThanOrEqual(
        new Date(2025, 5, 25, 15, 30).getTime(),
      );
    });

    it("cannot precede the habit's very first start", async () => {
      const user = setup();
      renderWith(vi.fn(), {
        habit: { ...habit, startDate: "2025-06-20" },
        firstStartAt: toEventTimestamp(new Date(2025, 5, 20, 16, 0)),
      });
      expect(screen.getByRole("gridcell", { name: "19" })).toBeDisabled();
      await user.click(screen.getByRole("gridcell", { name: "20" }));
      // 14:00 < first start 16:00
      expect(confirm()).toBeDisabled();
      await user.click(screen.getByRole("gridcell", { name: "21" }));
      expect(confirm()).toBeEnabled();
    });

    it("on a legacy first day, 00:00 (the start itself) is refused but 00:01 is allowed", async () => {
      const user = setup();
      renderWith(vi.fn(), { habit: { ...habit, startDate: "2025-06-20" } });
      await user.click(screen.getByRole("gridcell", { name: "20" }));
      // 12h test format: 2 PM -> 12 PM, then PM -> AM = 00:00, the legacy start instant
      await shiftHours(user, "{ArrowDown}", 2);
      await user.click(screen.getByRole("spinbutton", { name: "Meridiem" }));
      await user.keyboard("{ArrowDown}");
      expect(confirm()).toBeDisabled();
      await user.click(screen.getByRole("spinbutton", { name: "Minutes" }));
      await user.keyboard("{ArrowUp}");
      expect(confirm()).toBeEnabled();
    });

    it("picking the current minute is accepted even if the dialog clock has not refreshed", async () => {
      vi.setSystemTime(new Date(2025, 5, 25, 14, 0, 50));
      const onConfirm = vi.fn();
      const user = setup();
      renderWith(onConfirm);
      // 12s later it is 14:01:02, before the dialog's 15s refresh
      act(() => {
        vi.advanceTimersByTime(12_000);
      });
      await user.click(screen.getByRole("spinbutton", { name: "Minutes" }));
      await user.keyboard("{ArrowUp}"); // 14:01, the current minute
      expect(confirm()).toBeEnabled();
      await user.click(confirm());
      expect(sentInstant(onConfirm)).toBe(new Date(2025, 5, 25, 14, 1).getTime());
    });
  });
});
