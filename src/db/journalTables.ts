import type { NoteOwner, TagKind, TagSelection } from "@/utils/journal";

// Table and column names are fixed constants, never user input: safe to interpolate in SQL.
export const NOTE_TABLES: Record<NoteOwner, { table: string; ownerColumn: string }> = {
  habit: { table: "habit_notes", ownerColumn: "habit_id" },
  positiveHabit: { table: "positive_habit_notes", ownerColumn: "positive_habit_id" },
};

export const TAG_LINK_TABLES: Record<
  TagKind,
  {
    table: string;
    entryColumn: string;
    entryTable: string;
    ownerColumn: string;
    entryFilter: string;
  }
> = {
  trigger: {
    table: "relapse_triggers",
    entryColumn: "relapse_id",
    entryTable: "habit_logs",
    ownerColumn: "habit_id",
    entryFilter: "event_type = 'relapse'",
  },
  motivation: {
    table: "positive_habit_motivations",
    entryColumn: "positive_habit_log_id",
    entryTable: "positive_habit_logs",
    ownerColumn: "positive_habit_id",
    entryFilter: "status = 'taken'",
  },
  obstacle: {
    table: "positive_habit_obstacles",
    entryColumn: "positive_habit_log_id",
    entryTable: "positive_habit_logs",
    ownerColumn: "positive_habit_id",
    entryFilter: "status = 'missed'",
  },
};

export type TagLinkRow = { preset_code: string | null; custom_tag_id: number | null };

export function tagLinkValues(tag: TagSelection): [string | null, string | null] {
  return tag.kind === "preset" ? [tag.code, null] : [null, tag.customTagId];
}

export function rowToTagSelection(row: TagLinkRow): TagSelection {
  if (row.preset_code !== null) return { kind: "preset", code: row.preset_code };
  if (row.custom_tag_id !== null) return { kind: "custom", customTagId: String(row.custom_tag_id) };
  throw new Error("Invalid tag link in DB");
}

// Rejected journal input (length, limit, unknown code, wrong entry). The message is fixed:
// it never carries the user's text.
export class JournalInputError extends Error {
  constructor() {
    super("Invalid journal input");
    this.name = "JournalInputError";
  }
}
