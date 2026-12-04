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
