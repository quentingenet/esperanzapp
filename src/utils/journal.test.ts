import { describe, expect, it } from "vitest";
import type { CustomTag } from "@/types";
import {
  CUSTOM_TAG_MAX_LENGTH,
  isPresetCode,
  isValidNote,
  isValidTagLabel,
  NOTE_MAX_LENGTH,
  normalizeTagLabel,
  pickerCustomTags,
  relapseJournalTarget,
  tagLabelKey,
  toggleTag,
  topTags,
  type TagSelection,
} from "./journal";

const preset = (code: string): TagSelection => ({ kind: "preset", code });
const custom = (id: string): TagSelection => ({ kind: "custom", customTagId: id });

describe("custom word labels", () => {
  it("trims and collapses inner whitespace", () => {
    expect(normalizeTagLabel("  mal   de \t tête ")).toBe("mal de tête");
  });

  it("ignores case and accents for duplicate detection", () => {
    expect(tagLabelKey(" Énervé ")).toBe(tagLabelKey("enerve"));
    expect(tagLabelKey("TÊTE  lourde")).toBe(tagLabelKey("tete lourde"));
    expect(tagLabelKey("tête")).not.toBe(tagLabelKey("tete2"));
  });

  it("accepts 1 to 30 normalized characters only", () => {
    expect(isValidTagLabel("")).toBe(false);
    expect(isValidTagLabel("a".repeat(CUSTOM_TAG_MAX_LENGTH))).toBe(true);
    expect(isValidTagLabel("a".repeat(CUSTOM_TAG_MAX_LENGTH + 1))).toBe(false);
    expect(isValidTagLabel(" padded")).toBe(false);
    expect(isValidTagLabel("bell\u0007")).toBe(false);
  });
});

describe("notes", () => {
  it("accepts up to 500 characters with line breaks, rejects control characters", () => {
    expect(isValidNote("")).toBe(true);
    expect(isValidNote("line 1\nline 2\ttab")).toBe(true);
    expect(isValidNote("a".repeat(NOTE_MAX_LENGTH))).toBe(true);
    expect(isValidNote("a".repeat(NOTE_MAX_LENGTH + 1))).toBe(false);
    expect(isValidNote("null\u0000byte")).toBe(false);
    expect(isValidNote(" untrimmed ")).toBe(false);
  });
});

describe("preset codes", () => {
  it("are checked per kind", () => {
    expect(isPresetCode("trigger", "boredom")).toBe(true);
    expect(isPresetCode("motivation", "boredom")).toBe(false);
    expect(isPresetCode("motivation", "pride")).toBe(true);
    expect(isPresetCode("trigger", "ennui")).toBe(false);
  });
});

describe("toggleTag", () => {
  it("adds and removes tags, presets and custom words alike", () => {
    const one = toggleTag([], preset("stress"));
    const two = toggleTag(one, custom("4"));
    expect(two).toEqual([preset("stress"), custom("4")]);
    expect(toggleTag(two, preset("stress"))).toEqual([custom("4")]);
  });

  it("never selects more than three tags", () => {
    const full = [preset("stress"), preset("fatigue"), custom("1")];
    expect(toggleTag(full, preset("anger"))).toEqual(full);
    expect(toggleTag(full, custom("1"))).toEqual([preset("stress"), preset("fatigue")]);
  });
});

describe("pickerCustomTags", () => {
  const tag = (id: string, archived: boolean): CustomTag => ({
    id,
    kind: "trigger",
    label: `w${id}`,
    archived,
    createdAt: "2026-01-01T00:00:00.000Z",
  });

  it("offers active words in their order, and archived ones only while selected", () => {
    const all = [tag("2", false), tag("1", false), tag("3", true), tag("4", true)];
    expect(pickerCustomTags(all, [custom("4")]).map((t) => t.id)).toEqual(["2", "1", "4"]);
  });
});

describe("topTags", () => {
  it("keeps the words that come back, most used first, at most three", () => {
    const byRelapse = {
      "1": [preset("boredom"), custom("7")],
      "2": [preset("isolation"), preset("boredom")],
      "3": [custom("7"), preset("boredom"), preset("isolation")],
      "4": [preset("stress"), preset("loneliness")],
      "5": [preset("loneliness"), preset("anger")],
    };
    expect(topTags(byRelapse)).toEqual([
      { tag: preset("boredom"), count: 3 },
      { tag: custom("7"), count: 2 },
      { tag: preset("isolation"), count: 2 },
    ]);
  });

  it("ignores a word used only once", () => {
    expect(topTags({ "1": [preset("stress")], "2": [preset("fatigue")] })).toEqual([]);
  });
});

describe("relapseJournalTarget", () => {
  it("uses the relapse's local calendar day for the note", () => {
    expect(relapseJournalTarget("1", "9", "2026-12-04T23:30:00+01:00")).toEqual({
      owner: "habit",
      ownerId: "1",
      date: "2026-12-04",
      entry: { kind: "trigger", id: "9" },
    });
  });
});
