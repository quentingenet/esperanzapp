import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import type { i18n as I18n } from "i18next";
import { I18nextProvider } from "react-i18next";
import { useJournalStore } from "@/store/journalStore";
import { createTestI18n } from "@/test/testI18n";
import type { TagSelection } from "@/utils/journal";
import { TopTriggers } from "./TopTriggers";

let i18n: I18n;
beforeAll(async () => {
  i18n = await createTestI18n();
});
afterEach(() => {
  useJournalStore.getState().setCustomTags("trigger", []);
});

const preset = (code: string): TagSelection => ({ kind: "preset", code });

function renderTopTriggers(relapseTags: Record<string, TagSelection[]>, totalRelapses: number) {
  return render(
    <I18nextProvider i18n={i18n}>
      <TopTriggers relapseTags={relapseTags} totalRelapses={totalRelapses} />
    </I18nextProvider>,
  );
}

describe("TopTriggers", () => {
  it("lists the recurring triggers with their share of the relapses", () => {
    useJournalStore.getState().setCustomTags("trigger", [
      {
        id: "9",
        kind: "trigger",
        label: "pluie",
        archived: true,
        createdAt: "2026-11-01T08:00:00.000Z",
      },
    ]);
    renderTopTriggers(
      {
        "1": [preset("boredom"), { kind: "custom", customTagId: "9" }],
        "2": [preset("boredom"), preset("isolation")],
        "3": [preset("boredom"), { kind: "custom", customTagId: "9" }],
        "4": [preset("stress")],
      },
      5,
    );

    const section = screen.getByRole("region", { name: "Déclencheurs principaux" });
    const rows = within(section).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "ennui3 rechutes sur 5",
      "pluie2 rechutes sur 5",
    ]);
  });

  it("words the share with the right plural", () => {
    expect(i18n.t("stats.triggerShare", { count: 1, total: 12 })).toBe("1 rechute sur 12");
    expect(i18n.t("stats.triggerShare", { count: 12, total: 12 })).toBe("12 rechutes sur 12");
  });

  it("shows nothing while no trigger comes back", () => {
    const { container } = renderTopTriggers({ "1": [preset("stress")] }, 3);
    expect(container).toBeEmptyDOMElement();
  });
});
