import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { fr } from "date-fns/locale/fr";
import { HabitHistoryTab } from "./HabitHistoryTab";
import type { HistoryEntry } from "./HabitDetailModal";

vi.mock("@/hooks", () => ({ useDateLocale: () => fr }));
vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>();
  const t = (key: string) => (key === "history.timeFormat" ? "HH:mm" : key);
  return { ...actual, useTranslation: () => ({ t, i18n: { language: "fr" } }) };
});

const entries: HistoryEntry[] = [
  {
    id: "4",
    habitId: "1",
    eventType: "relapse",
    eventDate: "2026-11-25",
    displayKey: "history.relapseRestart",
  },
  // corrupt import: relapse without its restart (not deletable)
  { id: "3", habitId: "1", eventType: "relapse", eventDate: "2026-11-22" },
  { id: "1", habitId: "1", eventType: "start", eventDate: "2026-11-20" },
];

describe("HabitHistoryTab relapse deletion", () => {
  it("offers deletion only on relapses recorded with their restart", async () => {
    const onDelete = vi.fn();
    render(<HabitHistoryTab logs={entries} onDeleteRelapse={onDelete} />);
    const buttons = screen.getAllByRole("button", { name: "history.deleteRelapse" });
    expect(buttons).toHaveLength(1);
    await userEvent.click(buttons[0]!);
    expect(onDelete).toHaveBeenCalledWith(entries[0]);
  });

  it("stays read-only without a delete handler", () => {
    render(<HabitHistoryTab logs={entries} />);
    expect(screen.queryByRole("button", { name: "history.deleteRelapse" })).not.toBeInTheDocument();
  });
});

describe("HabitHistoryTab journal", () => {
  const journal = (overrides = {}) => ({
    startDate: "2026-11-20",
    notedDates: new Set<string>(),
    relapseTags: { "4": [{ kind: "preset" as const, code: "stress" }] },
    onOpenDay: vi.fn(),
    onEditRelapse: vi.fn(),
    ...overrides,
  });

  it("shows each relapse's triggers by their translated label and lets them be edited", async () => {
    const props = journal();
    render(<HabitHistoryTab logs={entries} journal={props} />);
    expect(screen.getByText("journal.trigger.presets.stress")).toBeInTheDocument();
    const edit = screen.getAllByRole("button", { name: "journal.editTriggers" });
    expect(edit).toHaveLength(2);
    await userEvent.click(edit[0]!);
    expect(props.onEditRelapse).toHaveBeenCalledWith(entries[0]);
  });

  it("opens the note of the day tapped in the calendar", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 28, 12, 0));
    const props = journal({ notedDates: new Set(["2026-11-25"]) });
    render(<HabitHistoryTab logs={entries} journal={props} />);

    expect(screen.getByRole("gridcell", { name: /, journal\.noteMarker$/ })).toHaveTextContent(
      "25",
    );
    // relapse days stand out so the calendar matches the events listed below it
    const relapseDays = screen.getAllByRole("gridcell", { name: /, history\.relapse/ });
    expect(relapseDays.map((d) => d.textContent)).toEqual(["22", "25"]);
    expect(relapseDays[0]).toHaveStyle({ fontWeight: "700" });
    expect(screen.getByRole("gridcell", { name: /^26 nov/ })).not.toHaveStyle({
      fontWeight: "700",
    });
    await userEvent.click(screen.getByRole("gridcell", { name: /^26 nov/ }));
    expect(props.onOpenDay).toHaveBeenCalledWith("2026-11-26");
    vi.useRealTimers();
  });

  it("opens a past relapse's triggers when its day is tapped in the calendar", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 28, 12, 0));
    const props = journal();
    render(<HabitHistoryTab logs={entries} journal={props} />);

    await userEvent.click(screen.getByRole("gridcell", { name: /^22 nov/ }));
    expect(props.onEditRelapse).toHaveBeenCalledWith(entries[1]);
    expect(props.onOpenDay).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
