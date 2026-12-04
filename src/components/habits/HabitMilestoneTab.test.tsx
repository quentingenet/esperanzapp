import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fr } from "date-fns/locale/fr";
import { HabitMilestoneTab } from "./HabitMilestoneTab";
import { toEventTimestamp } from "@/utils/dates";
import type { HabitStats } from "@/types";

vi.mock("@/hooks", () => ({ useDateLocale: () => fr }));
vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  const t = (key: string, o?: Record<string, unknown>) =>
    key === "milestones.unlocked" ? `unlocked ${String(o?.["date"])}` : key;
  return { ...actual, useTranslation: () => ({ t, i18n: { language: "fr" } }) };
});

const stats = (currentStreakStart: string, currentStreak: number): HabitStats => ({
  currentStreak,
  longestStreak: currentStreak,
  totalRelapses: 1,
  averageStreak: currentStreak,
  startDate: "2025-01-01",
  lastRelapseDate: null,
  currentStreakStart,
});

describe("HabitMilestoneTab unlock dates", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2025, 0, 20, 22, 0));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("a streak started at 23:00 unlocks N days later (J+N), not on the next calendar day", () => {
    // started Jan 15 at 23:00, now Jan 20 22:00 -> 4 days. 1 day was reached Jan 16 23:00 and
    // 3 days Jan 18 23:00 (counting back from today would give Jan 17 and Jan 19)
    render(
      <HabitMilestoneTab
        stats={stats(toEventTimestamp(new Date(2025, 0, 15, 23)), 4)}
        userName=""
      />,
    );
    expect(screen.getByText(/unlocked 16\/01\/2025$/)).toBeInTheDocument();
    expect(screen.getByText(/unlocked 18\/01\/2025$/)).toBeInTheDocument();
    expect(screen.queryByText(/unlocked 17\/01\/2025$/)).not.toBeInTheDocument();
    expect(screen.queryByText(/unlocked 19\/01\/2025$/)).not.toBeInTheDocument();
  });

  it("a legacy start keeps its calendar unlock dates", () => {
    render(<HabitMilestoneTab stats={stats("2025-01-15", 5)} userName="" />);
    expect(screen.getByText(/unlocked 16\/01\/2025$/)).toBeInTheDocument();
    expect(screen.getByText(/unlocked 18\/01\/2025$/)).toBeInTheDocument();
  });
});
