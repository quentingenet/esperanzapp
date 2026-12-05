import type {
  CustomTag,
  DayNote,
  EntryTag,
  HabitLog,
  JournalData,
  PositiveHabitLog,
} from "@/types";
import {
  isPresetCode,
  isTagKind,
  isValidNote,
  isValidTagLabel,
  MAX_CUSTOM_TAGS,
  MAX_TAGS_PER_ENTRY,
  normalizeNote,
  normalizeTagLabel,
  TAG_KINDS,
  tagLabelKey,
  tagSelectionKey,
  type TagKind,
  type TagSelection,
} from "./journal";
import { isDate, isISODateTime, isPosIntStr } from "./validators";

// Error messages name fields and ids only: never a note or a word typed by the user.

export function emptyJournal(): JournalData {
  return {
    habitNotes: [],
    positiveHabitNotes: [],
    customTags: [],
    relapseTriggers: [],
    positiveHabitMotivations: [],
    positiveHabitObstacles: [],
  };
}

function asRecord(v: unknown, context: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null) throw new Error(`${context}: must be an object`);
  return v as Record<string, unknown>;
}

function validateDayNote(v: unknown, context: string): DayNote {
  const o = asRecord(v, context);
  const { id, ownerId, date, text, createdAt, updatedAt } = o;
  if (!isPosIntStr(id)) throw new Error(`${context}: id must be a positive integer string`);
  if (!isPosIntStr(ownerId))
    throw new Error(`${context}: ownerId must be a positive integer string`);
  if (!isDate(date)) throw new Error(`${context}: date must be YYYY-MM-DD`);
  if (typeof text !== "string") throw new Error(`${context}: text must be a string`);
  const normalized = normalizeNote(text);
  if (normalized === "" || !isValidNote(normalized))
    throw new Error(`${context}: invalid text for note "${id}"`);
  if (!isISODateTime(createdAt)) throw new Error(`${context}: createdAt must be a date-time`);
  if (!isISODateTime(updatedAt)) throw new Error(`${context}: updatedAt must be a date-time`);
  return { id, ownerId, date, text: normalized, createdAt, updatedAt };
}

function validateCustomTag(v: unknown): CustomTag {
  const o = asRecord(v, "customTags");
  const { id, kind, label, archived, createdAt } = o;
  if (!isPosIntStr(id)) throw new Error("customTags: id must be a positive integer string");
  if (!isTagKind(kind)) throw new Error(`customTags: invalid kind for tag "${id}"`);
  if (typeof label !== "string") throw new Error("customTags: label must be a string");
  const normalized = normalizeTagLabel(label);
  if (!isValidTagLabel(normalized)) throw new Error(`customTags: invalid label for tag "${id}"`);
  if (typeof archived !== "boolean") throw new Error("customTags: archived must be boolean");
  if (!isISODateTime(createdAt)) throw new Error("customTags: createdAt must be a date-time");
  return { id, kind, label: normalized, archived, createdAt };
}

function validateTagSelection(v: unknown, kind: TagKind, context: string): TagSelection {
  const o = asRecord(v, context);
  if (o["kind"] === "preset") {
    if (!isPresetCode(kind, o["code"])) throw new Error(`${context}: unknown preset code`);
    return { kind: "preset", code: o["code"] };
  }
  if (o["kind"] === "custom" && isPosIntStr(o["customTagId"])) {
    return { kind: "custom", customTagId: o["customTagId"] };
  }
  throw new Error(`${context}: invalid tag`);
}

function validateEntryTag(v: unknown, kind: TagKind, context: string): EntryTag {
  const o = asRecord(v, context);
  if (!isPosIntStr(o["entryId"]))
    throw new Error(`${context}: entryId must be a positive integer string`);
  return { entryId: o["entryId"], tag: validateTagSelection(o["tag"], kind, context) };
}

// Absent arrays (exports made before the journal) are read as empty.
function readArray(p: Record<string, unknown>, field: keyof JournalData): unknown[] {
  const v = p[field];
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new Error("Unsupported or invalid export format");
  return v as unknown[];
}

export function parseJournalJSON(p: Record<string, unknown>): JournalData {
  return {
    habitNotes: readArray(p, "habitNotes").map((v) => validateDayNote(v, "habitNotes")),
    positiveHabitNotes: readArray(p, "positiveHabitNotes").map((v) =>
      validateDayNote(v, "positiveHabitNotes"),
    ),
    customTags: readArray(p, "customTags").map(validateCustomTag),
    relapseTriggers: readArray(p, "relapseTriggers").map((v) =>
      validateEntryTag(v, "trigger", "relapseTriggers"),
    ),
    positiveHabitMotivations: readArray(p, "positiveHabitMotivations").map((v) =>
      validateEntryTag(v, "motivation", "positiveHabitMotivations"),
    ),
    positiveHabitObstacles: readArray(p, "positiveHabitObstacles").map((v) =>
      validateEntryTag(v, "obstacle", "positiveHabitObstacles"),
    ),
  };
}

const HABIT_NOTE_COLS = ["id", "habitId", "date", "text", "createdAt", "updatedAt"] as const;
const POSITIVE_HABIT_NOTE_COLS = [
  "id",
  "positiveHabitId",
  "date",
  "text",
  "createdAt",
  "updatedAt",
] as const;
const CUSTOM_TAG_COLS = ["id", "kind", "label", "archived", "createdAt"] as const;
const RELAPSE_TRIGGER_COLS = ["relapseId", "presetCode", "customTagId"] as const;
const POSITIVE_HABIT_LOG_TAG_COLS = ["positiveHabitLogId", "presetCode", "customTagId"] as const;

type Row = (values: string[]) => string;

function noteRows(notes: DayNote[], row: Row): string[] {
  return notes.map((n) => row([n.id, n.ownerId, n.date, n.text, n.createdAt, n.updatedAt]));
}

function entryTagRows(links: EntryTag[], row: Row): string[] {
  return links.map(({ entryId, tag }) =>
    row(tag.kind === "preset" ? [entryId, tag.code, ""] : [entryId, "", tag.customTagId]),
  );
}

// Sections are only written when they hold rows, so exports without journal data keep the
// exact CSV text of previous versions (older app versions also ignore unknown sections).
export function journalCSVSections(journal: JournalData, row: Row): string[] {
  const sections: [string, readonly string[], string[]][] = [
    ["HABIT_NOTES", HABIT_NOTE_COLS, noteRows(journal.habitNotes, row)],
    ["POSITIVE_HABIT_NOTES", POSITIVE_HABIT_NOTE_COLS, noteRows(journal.positiveHabitNotes, row)],
    [
      "CUSTOM_TAGS",
      CUSTOM_TAG_COLS,
      journal.customTags.map((t) =>
        row([t.id, t.kind, t.label, t.archived ? "1" : "0", t.createdAt]),
      ),
    ],
    ["RELAPSE_TRIGGERS", RELAPSE_TRIGGER_COLS, entryTagRows(journal.relapseTriggers, row)],
    [
      "POSITIVE_HABIT_MOTIVATIONS",
      POSITIVE_HABIT_LOG_TAG_COLS,
      entryTagRows(journal.positiveHabitMotivations, row),
    ],
    [
      "POSITIVE_HABIT_OBSTACLES",
      POSITIVE_HABIT_LOG_TAG_COLS,
      entryTagRows(journal.positiveHabitObstacles, row),
    ],
  ];
  return sections.flatMap(([header, cols, rows]) =>
    rows.length > 0 ? ["", header, row([...cols]), ...rows] : [],
  );
}

type SectionReader = (header: string, expectedCols: readonly string[]) => string[][];

function csvNotes(rows: string[][], context: string): DayNote[] {
  return rows.map(([id, ownerId, date, text, createdAt, updatedAt]) =>
    validateDayNote({ id, ownerId, date, text, createdAt, updatedAt }, context),
  );
}

function csvEntryTags(rows: string[][], kind: TagKind, context: string): EntryTag[] {
  return rows.map(([entryId, presetCode, customTagId]) => {
    if (!presetCode === !customTagId) throw new Error(`${context}: invalid tag`);
    const tag = presetCode ? { kind: "preset", code: presetCode } : { kind: "custom", customTagId };
    return validateEntryTag({ entryId, tag }, kind, context);
  });
}

export function parseJournalCSV(readSection: SectionReader): JournalData {
  return {
    habitNotes: csvNotes(readSection("HABIT_NOTES", HABIT_NOTE_COLS), "habitNotes"),
    positiveHabitNotes: csvNotes(
      readSection("POSITIVE_HABIT_NOTES", POSITIVE_HABIT_NOTE_COLS),
      "positiveHabitNotes",
    ),
    customTags: readSection("CUSTOM_TAGS", CUSTOM_TAG_COLS).map(
      ([id, kind, label, archived, createdAt]) => {
        if (archived !== "0" && archived !== "1")
          throw new Error('customTags: archived must be "0" or "1"');
        return validateCustomTag({ id, kind, label, archived: archived === "1", createdAt });
      },
    ),
    relapseTriggers: csvEntryTags(
      readSection("RELAPSE_TRIGGERS", RELAPSE_TRIGGER_COLS),
      "trigger",
      "relapseTriggers",
    ),
    positiveHabitMotivations: csvEntryTags(
      readSection("POSITIVE_HABIT_MOTIVATIONS", POSITIVE_HABIT_LOG_TAG_COLS),
      "motivation",
      "positiveHabitMotivations",
    ),
    positiveHabitObstacles: csvEntryTags(
      readSection("POSITIVE_HABIT_OBSTACLES", POSITIVE_HABIT_LOG_TAG_COLS),
      "obstacle",
      "positiveHabitObstacles",
    ),
  };
}

type JournalImportContext = JournalData & {
  habits: { id: string }[];
  habitLogs: HabitLog[];
  positiveHabits: { id: string }[];
  positiveHabitLogs: PositiveHabitLog[];
};

function findNoteInconsistency(
  notes: DayNote[],
  ownerIds: Set<string>,
  context: string,
): string | null {
  const ids = new Set<string>();
  const days = new Set<string>();
  for (const n of notes) {
    if (ids.has(n.id)) return `${context}: duplicate id "${n.id}"`;
    ids.add(n.id);
    if (!ownerIds.has(n.ownerId)) return `${context}: note "${n.id}" references an unknown owner`;
    const day = `${n.ownerId}:${n.date}`;
    if (days.has(day)) return `${context}: more than one note for owner "${n.ownerId}" on a day`;
    days.add(day);
  }
  return null;
}

function findEntryTagInconsistency(
  links: EntryTag[],
  kind: TagKind,
  entryIds: Set<string>,
  tagKinds: Map<string, TagKind>,
  context: string,
): string | null {
  const perEntry = new Map<string, Set<string>>();
  for (const { entryId, tag } of links) {
    if (!entryIds.has(entryId)) return `${context}: unknown entry "${entryId}"`;
    if (tag.kind === "custom" && tagKinds.get(tag.customTagId) !== kind)
      return `${context}: entry "${entryId}" references an unknown tag "${tag.customTagId}"`;
    const keys = perEntry.get(entryId) ?? new Set<string>();
    const key = tagSelectionKey(tag);
    if (keys.has(key)) return `${context}: duplicate tag on entry "${entryId}"`;
    keys.add(key);
    if (keys.size > MAX_TAGS_PER_ENTRY) return `${context}: too many tags on entry "${entryId}"`;
    perEntry.set(entryId, keys);
  }
  return null;
}

// Cross-checks the journal against the rest of the import (orphans, uniqueness, limits).
// Resolves to a description of the first problem found, or null when consistent.
export function findJournalInconsistency(p: JournalImportContext): string | null {
  const tagKinds = new Map<string, TagKind>();
  const labelKeys = new Set<string>();
  const activeCounts: Record<TagKind, number> = { trigger: 0, motivation: 0, obstacle: 0 };
  for (const t of p.customTags) {
    if (tagKinds.has(t.id)) return `customTags: duplicate id "${t.id}"`;
    tagKinds.set(t.id, t.kind);
    const key = `${t.kind}:${tagLabelKey(t.label)}`;
    if (labelKeys.has(key)) return `customTags: duplicate label for tag "${t.id}"`;
    labelKeys.add(key);
    if (!t.archived) activeCounts[t.kind]++;
  }
  if (TAG_KINDS.some((kind) => activeCounts[kind] > MAX_CUSTOM_TAGS))
    return "customTags: too many active words";

  const relapseIds = new Set(p.habitLogs.filter((l) => l.eventType === "relapse").map((l) => l.id));
  const logIdsWithStatus = (status: PositiveHabitLog["status"]) =>
    new Set(p.positiveHabitLogs.filter((l) => l.status === status).map((l) => l.id));
  return (
    findNoteInconsistency(p.habitNotes, new Set(p.habits.map((h) => h.id)), "habitNotes") ??
    findNoteInconsistency(
      p.positiveHabitNotes,
      new Set(p.positiveHabits.map((h) => h.id)),
      "positiveHabitNotes",
    ) ??
    findEntryTagInconsistency(
      p.relapseTriggers,
      "trigger",
      relapseIds,
      tagKinds,
      "relapseTriggers",
    ) ??
    findEntryTagInconsistency(
      p.positiveHabitMotivations,
      "motivation",
      logIdsWithStatus("taken"),
      tagKinds,
      "positiveHabitMotivations",
    ) ??
    findEntryTagInconsistency(
      p.positiveHabitObstacles,
      "obstacle",
      logIdsWithStatus("missed"),
      tagKinds,
      "positiveHabitObstacles",
    )
  );
}
