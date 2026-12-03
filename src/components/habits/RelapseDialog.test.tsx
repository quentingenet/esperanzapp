import { render, screen } from "@testing-library/react";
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

  it("does not show the time field for today", () => {
    renderDialog(true);
    expect(screen.queryByLabelText("relapse.timeLabel")).not.toBeInTheDocument();
  });

  describe("past day", () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2025, 5, 25, 14, 0));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("shows the time field and records the chosen day at the selected time", async () => {
      const onConfirm = vi.fn();
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
      renderDialog(true, { onConfirm });
      await user.click(screen.getByRole("gridcell", { name: "20" }));
      expect(screen.getAllByLabelText("relapse.timeLabel").length).toBeGreaterThan(0);
      await user.click(screen.getByRole("button", { name: "relapse.confirmButton" }));
      const sent = onConfirm.mock.calls[0]![0] as string;
      expect(isEventTimestamp(sent)).toBe(true);
      expect(toInstant(sent).getTime()).toBe(new Date(2025, 5, 20, 14, 0).getTime());
    });

    it("refuses a time before the running streak started that same day", async () => {
      const onConfirm = vi.fn();
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime.bind(vi) });
      render(
        <RelapseDialog
          open
          habit={habit}
          stats={{
            ...stats,
            currentStreakStart: toEventTimestamp(new Date(2025, 5, 20, 16, 0)),
          }}
          userName="Quentin"
          onConfirm={onConfirm}
          onCancel={vi.fn()}
        />,
      );
      await user.click(screen.getByRole("gridcell", { name: "20" }));
      // default time 14:00 < streak start 16:00
      expect(screen.getByRole("button", { name: "relapse.confirmButton" })).toBeDisabled();
      await user.click(screen.getByRole("gridcell", { name: "21" }));
      expect(screen.getByRole("button", { name: "relapse.confirmButton" })).toBeEnabled();
    });
  });

  it("shows the date label above the calendar", () => {
    renderDialog(true);
    expect(screen.getByText("relapse.dateLabel")).toBeInTheDocument();
  });

  it("shows the motivational message with name when userName is set", () => {
    renderDialog(true);
    expect(screen.getByText(/Quentin, tu as tenu 10 jours/)).toBeInTheDocument();
  });

  it("removes leading comma and capitalizes when userName is empty", () => {
    render(
      <RelapseDialog
        open={true}
        habit={habit}
        stats={stats}
        userName=""
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const msg = screen.getByText((content) => content.includes("tenu 10 jours"));
    expect(msg.textContent).not.toMatch(/^,/);
    expect(msg.textContent).toMatch(/^[A-Z]/);
  });

  it("does not show a comma when userName is empty (day0 case)", () => {
    render(
      <RelapseDialog
        open={true}
        habit={habit}
        stats={{ ...stats, currentStreak: 0 }}
        userName=""
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    const msg = screen.getByText((content) => content.includes("important"));
    expect(msg.textContent).not.toMatch(/^,/);
  });
});
