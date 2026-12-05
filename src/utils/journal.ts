import type { CustomTag, EntryTag, JournalTarget, TreatmentStatus } from "@/types";

// Single source of truth for the journal rules (day notes, relapse triggers, positive habit
// motivations and obstacles): shared by the UI, the repositories and the import validation.

export const TAG_KINDS = ["trigger", "motivation", "obstacle"] as const;
export type TagKind = (typeof TAG_KINDS)[number];

// Stable codes, stored as-is: the history stays consistent whatever the display language.
export const PRESET_TAG_CODES = {
  trigger: [
    "boredom",
    "loneliness",
    "isolation",
    "anxiety",
    "annoyance",
    "stress",
    "fatigue",
    "sadness",
    "anger",
    "frustration",
    "automatism",
    "social_context",
  ],
  motivation: [
    "energy",
    "pride",
    "routine",
    "support",
    "health",
    "calm",
    "pleasure",
    "discipline",
    "goal",
    "rest",
  ],
  obstacle: [
    "fatigue",
    "lack_of_time",
    "pain",
    "unexpected",
    "weather",
    "low_motivation",
    "stress",
    "forgot",
    "illness",
    "obligations",
  ],
} as const satisfies Record<TagKind, readonly string[]>;

export const MAX_TAGS_PER_ENTRY = 3;
export const MAX_CUSTOM_TAGS = 10;
export const CUSTOM_TAG_MAX_LENGTH = 30;
export const NOTE_MAX_LENGTH = 500;

export type TagSelection =
  { kind: "preset"; code: string } | { kind: "custom"; customTagId: string };

export function isTagKind(v: unknown): v is TagKind {
  return (TAG_KINDS as readonly unknown[]).includes(v);
}

export function isPresetCode(kind: TagKind, code: unknown): code is string {
  return (PRESET_TAG_CODES[kind] as readonly unknown[]).includes(code);
}

export function presetLabelKey(kind: TagKind, code: string): string {
  return `journal.${kind}.presets.${code}`;
}

// Control characters other than line breaks and tabs.
const FORBIDDEN_NOTE_CHARS = /[^\P{Cc}\n\r\t]/u;
const FORBIDDEN_LABEL_CHARS = /\p{Cc}/u;

export function normalizeTagLabel(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

// Case- and accent-insensitive identity of a custom label, used for duplicate detection.
export function tagLabelKey(label: string): string {
  return normalizeTagLabel(label).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function isValidTagLabel(label: string): boolean {
  return (
    label.length > 0 &&
    label.length <= CUSTOM_TAG_MAX_LENGTH &&
    label === normalizeTagLabel(label) &&
    !FORBIDDEN_LABEL_CHARS.test(label)
  );
}

export function normalizeNote(raw: string): string {
  return raw.trim();
}

// An empty note is valid: saving it deletes the day's note.
export function isValidNote(note: string): boolean {
  return (
    note.length <= NOTE_MAX_LENGTH &&
    note === normalizeNote(note) &&
    !FORBIDDEN_NOTE_CHARS.test(note)
  );
}

export function tagSelectionKey(tag: TagSelection): string {
  return tag.kind === "preset" ? `preset:${tag.code}` : `custom:${tag.customTagId}`;
}

export function isTagSelected(selection: readonly TagSelection[], tag: TagSelection): boolean {
  const key = tagSelectionKey(tag);
  return selection.some((s) => tagSelectionKey(s) === key);
}

// Adds or removes a tag; adding beyond MAX_TAGS_PER_ENTRY leaves the selection unchanged.
export function toggleTag(selection: readonly TagSelection[], tag: TagSelection): TagSelection[] {
  const key = tagSelectionKey(tag);
  if (isTagSelected(selection, tag)) return selection.filter((s) => tagSelectionKey(s) !== key);
  if (selection.length >= MAX_TAGS_PER_ENTRY) return [...selection];
  return [...selection, tag];
}

// Custom words offered by a picker: the active ones (kept in their usage order) and the archived
// ones still selected on the edited entry, so they can be unselected.
export function pickerCustomTags(
  all: readonly CustomTag[],
  selected: readonly TagSelection[],
): CustomTag[] {
  return all.filter(
    (t) => !t.archived || isTagSelected(selected, { kind: "custom", customTagId: t.id }),
  );
}

export function groupEntryTags(links: readonly EntryTag[]): Record<string, TagSelection[]> {
  const grouped: Record<string, TagSelection[]> = {};
  for (const { entryId, tag } of links) (grouped[entryId] ??= []).push(tag);
  return grouped;
}

// Words that keep coming back across a habit's entries: used at least twice, most used first
// (ties keep their first-seen order), at most `limit`.
export const TOP_TAGS_LIMIT = 3;
const TOP_TAG_MIN_COUNT = 2;

export function topTags(
  tagsByEntry: Readonly<Record<string, readonly TagSelection[]>>,
  limit = TOP_TAGS_LIMIT,
): { tag: TagSelection; count: number }[] {
  const counts = new Map<string, { tag: TagSelection; count: number }>();
  for (const tags of Object.values(tagsByEntry)) {
    for (const tag of tags) {
      const key = tagSelectionKey(tag);
      const current = counts.get(key);
      if (current) current.count += 1;
      else counts.set(key, { tag, count: 1 });
    }
  }
  return [...counts.values()]
    .filter(({ count }) => count >= TOP_TAG_MIN_COUNT)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export function hasDuplicateTags(tags: readonly TagSelection[]): boolean {
  return new Set(tags.map(tagSelectionKey)).size !== tags.length;
}

// Day notes belong to a habit to reduce or to a positive habit. Tags belong to an entry of the
// owner: triggers to a relapse, motivations to a day the positive habit was done, obstacles to
// a day it was not.
export type NoteOwner = "habit" | "positiveHabit";

export const TAG_KIND_OWNER: Record<TagKind, NoteOwner> = {
  trigger: "habit",
  motivation: "positiveHabit",
  obstacle: "positiveHabit",
};

export function ownerTagKinds(owner: NoteOwner): TagKind[] {
  return TAG_KINDS.filter((kind) => TAG_KIND_OWNER[kind] === owner);
}

// Tag kind of a positive habit log, by its status: a pending day has none.
export const POSITIVE_STATUS_TAG_KIND: Partial<Record<TreatmentStatus, TagKind>> = {
  taken: "motivation",
  missed: "obstacle",
};

// A relapse's triggers are saved with the note of the relapse's local day (the first ten
// characters of an event date are always its local calendar date).
export function relapseJournalTarget(
  habitId: string,
  relapseId: string,
  eventDate: string,
): JournalTarget {
  return {
    owner: "habit",
    ownerId: habitId,
    date: eventDate.slice(0, 10),
    entry: { kind: "trigger", id: relapseId },
  };
}
