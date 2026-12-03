// Regression: a long habit label used to widen its card past the screen, pushing the edit
// button / grade badge / chevron out of view. The label must ellipsize instead: no wrap,
// ellipsis, and every flex ancestor allowed to shrink (min-width: 0). jsdom has no layout
// engine, so this asserts the CSS contract that makes truncation work.
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HabitCard } from "@/components/habits/HabitCard";
import { PositiveHabitCard } from "@/components/positiveHabits/PositiveHabitCard";
import { ReduceMilestonesTab } from "@/components/home/ReduceMilestonesTab";
import { BuildMilestonesTab } from "@/components/home/BuildMilestonesTab";
import { GRADES } from "@/utils/grades";
import type { Habit, HabitStats, PositiveHabit } from "@/types";

const LONG_NO_SPACE = "Arrêterdemangerdeschipsdevantlatélévisiontouslessoirsaprèsletravail".repeat(
  2,
);
const LONG_SPACES =
  "Arrêter de manger des chips devant la télévision tous les soirs après le travail";

const mocks = vi.hoisted(() => ({ habits: [] as unknown[], positiveHabits: [] as unknown[] }));

vi.mock("@/hooks", () => ({
  useDateLocale: () => undefined,
  useHabits: () => ({ habits: mocks.habits, loadHabits: vi.fn(), loading: false }),
  useHabitLogs: () => ({
    getStatsBatch: vi.fn().mockResolvedValue({}),
  }),
  usePositiveHabits: () => ({
    positiveHabits: mocks.positiveHabits,
    loadPositiveHabits: vi.fn(),
    loading: false,
  }),
  usePositiveHabitLogs: () => ({
    getTakenCount: vi.fn().mockResolvedValue(0),
  }),
}));

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  return { ...actual, useTranslation: () => ({ t: (k: string) => k }) };
});

const habit = (label: string): Habit => ({
  id: "1",
  label,
  icon: "M12 2z",
  color: "#e53935",
  bgColor: "#ffebee",
  startDate: "2020-01-01",
  createdAt: "2020-01-01T00:00:00.000Z",
  isCustom: true,
});
const positive = (label: string): PositiveHabit => ({
  id: "1",
  label,
  icon: "M12 2z",
  color: "#43a047",
  bgColor: "#e8f5e9",
  frequency: "daily",
  reminderTime: "09:00",
  reminderEnabled: false,
  reminderDay: null,
  createdAt: "2020-01-01T00:00:00.000Z",
  isCustom: true,
});
const stats: HabitStats = {
  currentStreak: 42,
  longestStreak: 42,
  totalRelapses: 0,
  averageStreak: 42,
  startDate: "2020-01-01",
  lastRelapseDate: null,
  currentStreakStart: "2020-01-01",
};

function expectEllipsized(label: HTMLElement, stopAt: HTMLElement) {
  const cs = getComputedStyle(label);
  expect(cs.whiteSpace).toBe("nowrap");
  expect(cs.textOverflow).toBe("ellipsis");
  expect(cs.overflow).toBe("hidden");
  expect(label).toHaveAttribute("title", label.textContent);
  // every flex item between the label and the card must be allowed to shrink
  for (let el = label; el !== stopAt && el.parentElement; el = el.parentElement) {
    const parent = el.parentElement;
    if (getComputedStyle(parent).display.includes("flex")) {
      expect(["0", "0px"], `min-width of <${el.tagName} class="${el.className}">`).toContain(
        getComputedStyle(el).minWidth,
      );
    }
  }
}

describe.each([
  ["long word", LONG_NO_SPACE],
  ["long sentence", LONG_SPACES],
])("long habit label (%s)", (_name, label) => {
  it("HabitCard ellipsizes the label and keeps badge, counter and edit button", () => {
    const { container } = render(
      <HabitCard
        habit={habit(label)}
        stats={stats}
        grade={GRADES[0]}
        nextGrade={null}
        onClick={vi.fn()}
        onDelete={vi.fn()}
        onEdit={vi.fn()}
      />,
    );
    const card = container.firstElementChild as HTMLElement;
    const title = within(card).getAllByText(label)[0]!;
    expectEllipsized(title, card);
    expect(screen.getByRole("button", { name: "common.edit" })).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText(GRADES[0].labelKey, { exact: false })).toBeInTheDocument();
  });

  it("PositiveHabitCard ellipsizes the label and keeps chip and action buttons", () => {
    const { container } = render(
      <PositiveHabitCard
        positiveHabit={positive(label)}
        todayLog={null}
        onLog={vi.fn()}
        onDelete={vi.fn()}
        onEdit={vi.fn()}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    const card = container.firstElementChild as HTMLElement;
    expectEllipsized(screen.getByText(label), card);
    const edit = screen.getByRole("button", { name: "common.edit" });
    expect(getComputedStyle(edit).flexShrink).toBe("0");
    expect(screen.getByRole("button", { name: "common.delete" })).toBeInTheDocument();
    expect(screen.getByText("treatments.form.frequencies.daily")).toBeInTheDocument();
  });

  it("milestone accordions (reduce + build) ellipsize the label and keep the badge", () => {
    mocks.habits = [habit(label)];
    mocks.positiveHabits = [positive(label)];
    for (const Tab of [ReduceMilestonesTab, BuildMilestonesTab]) {
      const { container, unmount } = render(<Tab />);
      const summary = container.querySelector(".MuiAccordionSummary-content") as HTMLElement;
      expect(["0", "0px"]).toContain(getComputedStyle(summary).minWidth);
      expectEllipsized(within(summary).getByText(label), summary);
      // row = [icon, label, GradeBadge]
      const badge = summary.firstElementChild!.lastElementChild as HTMLElement;
      expect(badge.textContent).toMatch(/[gG]rades\./);
      expect(getComputedStyle(badge).flexShrink).toBe("0");
      expect(getComputedStyle(badge).whiteSpace).toBe("nowrap");
      unmount();
    }
  });
});
