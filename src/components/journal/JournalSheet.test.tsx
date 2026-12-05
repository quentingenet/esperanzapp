// Journal sheet and trigger picker with real translations, store, hook and database.
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { i18n as I18n } from "i18next";
import { I18nextProvider } from "react-i18next";
import {
  addCustomTag,
  createHabitWithInitialLog,
  createPositiveHabit,
  getCustomTags,
  getDayNotes,
  getEntryTagsByOwner,
  recordHabitRelapse,
  upsertPositiveHabitLogForDate,
} from "@/db";
import { useJournal } from "@/hooks/useJournal";
import { bootRealDatabase, shutdownRealDatabase } from "@/test/realDatabase";
import { createTestI18n } from "@/test/testI18n";
import type { RealSqliteConn } from "@/test/realSqliteConnection";
import type { JournalTarget } from "@/types";
import { relapseJournalTarget } from "@/utils/journal";
import { useToastStore } from "@/store/toastStore";
import { JournalSheet } from "./JournalSheet";

let i18n: I18n;
let conn: RealSqliteConn;
let target: JournalTarget;

beforeAll(async () => {
  i18n = await createTestI18n();
});

beforeEach(async () => {
  conn = await bootRealDatabase();
  await act(() => i18n.changeLanguage("fr"));
  const habit = await createHabitWithInitialLog(
    {
      label: "Tabac",
      icon: "M1 1",
      color: "#5b9ec9",
      bgColor: "#e4f0f8",
      startDate: "2026-11-01",
      createdAt: "2026-11-01T08:00:00.000Z",
    },
    "2026-11-01",
  );
  const at = "2026-11-20T21:15:00+01:00";
  target = relapseJournalTarget(habit.id, (await recordHabitRelapse(habit.id, at))!, at);
});
afterEach(async () => {
  await shutdownRealDatabase();
});

function renderSheet(onClose = vi.fn()) {
  const utils = render(
    <I18nextProvider i18n={i18n}>
      <JournalSheet target={target} onClose={onClose} />
    </I18nextProvider>,
  );
  return { ...utils, onClose };
}

const chip = (name: string) => screen.getByRole("button", { name });
const storedCodes = async () =>
  (await conn.query("SELECT preset_code FROM relapse_triggers ORDER BY id")).values.map(
    (r) => r["preset_code"],
  );

describe("JournalSheet for a relapse", () => {
  it("shows the neutral title and an accessible group of triggers", async () => {
    renderSheet();
    expect(
      await screen.findByText("Saisir un déclencheur ou l'origine de la rechute"),
    ).toBeInTheDocument();
    const group = await screen.findByRole("group", { name: "Déclencheurs de la rechute" });
    expect(within(group).getByRole("button", { name: "ennui" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("selects several triggers and blocks the others at three", async () => {
    const user = userEvent.setup();
    renderSheet();
    await screen.findByRole("group");

    for (const name of ["ennui", "stress", "fatigue"]) await user.click(chip(name));

    for (const name of ["ennui", "stress", "fatigue"])
      expect(chip(name)).toHaveAttribute("aria-pressed", "true");
    expect(chip("colère")).toHaveAttribute("aria-disabled", "true");
    expect(chip("Autre")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(/3 choix au maximum/)).toBeInTheDocument();

    await user.click(chip("stress"));
    expect(chip("colère")).not.toHaveAttribute("aria-disabled");
  });

  it("adds a personal word through « Autre », with a visible counter", async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.click(await screen.findByRole("button", { name: "Autre" }));

    const input = screen.getByLabelText("Ton mot");
    expect(input).toHaveAttribute("maxlength", "30");
    expect(screen.getByText("0/30")).toBeInTheDocument();
    const add = screen.getByRole("button", { name: "Ajouter" });
    await user.type(input, "   ");
    expect(add).toBeDisabled();

    await user.clear(input);
    await user.type(input, "  Pluie   fine ");
    expect(screen.getByText("15/30")).toBeInTheDocument();
    await user.click(add);

    expect(await screen.findByRole("button", { name: "Pluie fine" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect((await getCustomTags("trigger")).map((t) => t.label)).toEqual(["Pluie fine"]);
  });

  it("explains the personal list limit without blocking the relapse entry", async () => {
    for (let i = 0; i < 10; i++) await addCustomTag("trigger", `mot ${String(i)}`);
    const user = userEvent.setup();
    renderSheet();
    await user.click(await screen.findByRole("button", { name: "Autre" }));
    await user.type(screen.getByLabelText("Ton mot"), "onzième");
    await user.click(screen.getByRole("button", { name: "Ajouter" }));

    expect(await screen.findByText(/déjà 10 mots personnels/)).toBeInTheDocument();
    await user.click(chip("stress"));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(async () => {
      expect(await storedCodes()).toEqual(["stress"]);
    });
  });

  it("saves the triggers and the note of the relapse's day", async () => {
    const user = userEvent.setup();
    const { onClose } = renderSheet();
    await user.click(await screen.findByRole("button", { name: "contexte social" }));
    await user.type(screen.getByLabelText("Note (facultatif)"), "Soirée chez des amis");
    expect(screen.getByText("20/500")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(await storedCodes()).toEqual(["social_context"]);
    expect((await getDayNotes("habit", target.ownerId)).map((n) => [n.date, n.text])).toEqual([
      ["2026-11-20", "Soirée chez des amis"],
    ]);
  });

  it("« Passer » closes without saving anything", async () => {
    const user = userEvent.setup();
    const { onClose } = renderSheet();
    await user.click(await screen.findByRole("button", { name: "ennui" }));
    await user.click(screen.getByRole("button", { name: "Passer" }));

    expect(onClose).toHaveBeenCalled();
    expect(await storedCodes()).toEqual([]);
  });

  it("labels follow the language while the stored codes stay the same", async () => {
    const user = userEvent.setup();
    const first = renderSheet();
    await user.click(await screen.findByRole("button", { name: "ennui" }));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => {
      expect(first.onClose).toHaveBeenCalled();
    });
    first.unmount();

    await act(() => i18n.changeLanguage("es"));
    renderSheet();

    expect(await screen.findByRole("button", { name: "aburrimiento" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByRole("button", { name: "ennui" })).not.toBeInTheDocument();
    expect(await storedCodes()).toEqual(["boredom"]);
  });

  it("sits at the dialog level, so it shows above the habit detail it is opened from", async () => {
    renderSheet();
    await screen.findByRole("group");
    const sheetRoot = document.querySelector(".MuiDrawer-root");
    expect(sheetRoot).not.toBeNull();
    expect(getComputedStyle(sheetRoot!).zIndex).toBe("1300");
  });

  it("toasts raised while it is open only show once it is closed", async () => {
    useToastStore.setState({ open: false, holds: 0, pending: null });
    const user = userEvent.setup();
    const { rerender } = renderSheet();
    await user.click(await screen.findByRole("button", { name: "ennui" }));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));
    await waitFor(async () => {
      expect(await storedCodes()).toEqual(["boredom"]);
    });
    expect(useToastStore.getState().open).toBe(false);

    rerender(
      <I18nextProvider i18n={i18n}>
        <JournalSheet target={null} onClose={vi.fn()} />
      </I18nextProvider>,
    );

    expect(useToastStore.getState()).toMatchObject({
      open: true,
      message: "Modifications enregistrées",
    });
  });
});

describe("JournalSheet for a positive habit day", () => {
  async function dayTarget(status: "taken" | "missed" | null) {
    const positive = await createPositiveHabit({
      label: "Course",
      icon: "M1 1",
      color: "#5aaa7e",
      bgColor: "#e3f3ea",
      frequency: "daily",
      reminderTime: "08:00",
      reminderEnabled: false,
      reminderDay: null,
      createdAt: "2026-11-01T08:00:00.000Z",
    });
    if (status) await upsertPositiveHabitLogForDate(positive.id, "2026-11-11", status);
    const { result } = renderHook(() => useJournal());
    return result.current.positiveHabitDayTarget(positive.id, "2026-11-11");
  }

  it("asks what held me back on a missed day and saves the chosen obstacles", async () => {
    const user = userEvent.setup();
    target = await dayTarget("missed");
    const { onClose } = renderSheet();

    expect(await screen.findByText("Qu'est-ce qui m'a freiné ?")).toBeInTheDocument();
    const group = await screen.findByRole("group", { name: "Ce qui m'a freiné" });
    await user.click(within(group).getByRole("button", { name: "météo" }));
    await user.click(screen.getByRole("button", { name: "Enregistrer" }));

    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(Object.values(await getEntryTagsByOwner("obstacle", target.ownerId))).toEqual([
      [{ kind: "preset", code: "weather" }],
    ]);
  });

  it("offers motivations on a done day and only the note on a day not logged", async () => {
    target = await dayTarget("taken");
    const { unmount } = renderSheet();
    expect(
      await screen.findByText("Qu'est-ce qui m'a motivé et aidé à faire cette habitude ?"),
    ).toBeInTheDocument();
    unmount();

    target = await dayTarget(null);
    renderSheet();
    expect(await screen.findByLabelText("Note")).toBeInTheDocument();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });
});
