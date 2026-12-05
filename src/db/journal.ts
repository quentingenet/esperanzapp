import type { SQLiteDBConnection } from "@capacitor-community/sqlite";
import type { DayNote, EntryTag, JournalData, JournalDraft, JournalTarget } from "@/types";
import {
  groupEntryTags,
  hasDuplicateTags,
  isPresetCode,
  MAX_TAGS_PER_ENTRY,
  TAG_KIND_OWNER,
  tagLabelKey,
  type NoteOwner,
  type TagKind,
  type TagSelection,
} from "@/utils/journal";
import { runInTransaction, withDb } from "./client";
import { writeDayNote } from "./dayNotes";
import {
  JournalInputError,
  NOTE_TABLES,
  rowToTagSelection,
  TAG_LINK_TABLES,
  tagLinkValues,
  type TagLinkRow,
} from "./journalTables";

type EntryTagRow = TagLinkRow & { entry_id: number };

function selectEntryTags(kind: TagKind): string {
  const { table, entryColumn, entryTable } = TAG_LINK_TABLES[kind];
  return `SELECT l.${entryColumn} AS entry_id, l.preset_code, l.custom_tag_id
          FROM ${table} l JOIN ${entryTable} e ON e.id = l.${entryColumn}`;
}

function rowToEntryTag(row: EntryTagRow): EntryTag {
  return { entryId: String(row.entry_id), tag: rowToTagSelection(row) };
}

// Tags of every entry of one owner (habit or positive habit), grouped by entry id.
export function getEntryTagsByOwner(
  kind: TagKind,
  ownerId: string,
): Promise<Record<string, TagSelection[]>> {
  return withDb(async (db) => {
    const result = await db.query(
      `${selectEntryTags(kind)} WHERE e.${TAG_LINK_TABLES[kind].ownerColumn} = ? ORDER BY l.id ASC`,
      [ownerId],
    );
    return groupEntryTags(((result.values ?? []) as EntryTagRow[]).map(rowToEntryTag));
  }, {});
}

export function getAllEntryTags(kind: TagKind): Promise<EntryTag[]> {
  return withDb(async (db) => {
    const result = await db.query(`${selectEntryTags(kind)} ORDER BY l.id ASC`);
    return ((result.values ?? []) as EntryTagRow[]).map(rowToEntryTag);
  }, []);
}

async function assertTagsAllowed(
  db: SQLiteDBConnection,
  kind: TagKind,
  tags: readonly TagSelection[],
): Promise<void> {
  if (tags.length > MAX_TAGS_PER_ENTRY || hasDuplicateTags(tags)) throw new JournalInputError();
  for (const tag of tags) {
    if (tag.kind === "preset") {
      if (!isPresetCode(kind, tag.code)) throw new JournalInputError();
      continue;
    }
    const found = await db.query("SELECT 1 FROM custom_tags WHERE id = ? AND kind = ?", [
      tag.customTagId,
      kind,
    ]);
    if ((found.values ?? []).length === 0) throw new JournalInputError();
  }
}

async function replaceEntryTags(
  db: SQLiteDBConnection,
  kind: TagKind,
  ownerId: string,
  entryId: string,
  tags: readonly TagSelection[],
): Promise<void> {
  const { table, entryColumn, entryTable, ownerColumn, entryFilter } = TAG_LINK_TABLES[kind];
  const entry = await db.query(
    `SELECT 1 FROM ${entryTable} WHERE id = ? AND ${ownerColumn} = ? AND ${entryFilter}`,
    [entryId, ownerId],
  );
  if ((entry.values ?? []).length === 0) throw new JournalInputError();
  await assertTagsAllowed(db, kind, tags);
  await db.run(`DELETE FROM ${table} WHERE ${entryColumn} = ?`, [entryId], false);
  for (const tag of tags) {
    await db.run(
      `INSERT INTO ${table} (${entryColumn}, preset_code, custom_tag_id) VALUES (?, ?, ?)`,
      [entryId, ...tagLinkValues(tag)],
      false,
    );
  }
}

// Saves a journal sheet in one transaction: the entry's tags (when it has an entry) and the
// owner's note for the day. Resolves to the stored note, or null when the note was emptied.
export function saveJournalEntry(
  target: JournalTarget,
  draft: JournalDraft,
): Promise<DayNote | null> {
  return runInTransaction(async (db) => {
    if (!db) throw new Error("DB not initialized");
    if (target.entry) {
      if (TAG_KIND_OWNER[target.entry.kind] !== target.owner) throw new JournalInputError();
      await replaceEntryTags(db, target.entry.kind, target.ownerId, target.entry.id, draft.tags);
    }
    return writeDayNote(db, target.owner, target.ownerId, target.date, draft.note);
  });
}

// Inserts already validated journal data with its original ids, inside the import transaction.
export async function insertJournalData(db: SQLiteDBConnection, data: JournalData): Promise<void> {
  const notes: [NoteOwner, DayNote[]][] = [
    ["habit", data.habitNotes],
    ["positiveHabit", data.positiveHabitNotes],
  ];
  for (const [owner, list] of notes) {
    const { table, ownerColumn } = NOTE_TABLES[owner];
    for (const n of list) {
      await db.run(
        `INSERT INTO ${table} (id, ${ownerColumn}, date, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
        [n.id, n.ownerId, n.date, n.text, n.createdAt, n.updatedAt],
        false,
      );
    }
  }
  for (const t of data.customTags) {
    await db.run(
      "INSERT INTO custom_tags (id, kind, label, label_key, archived, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      [t.id, t.kind, t.label, tagLabelKey(t.label), t.archived ? 1 : 0, t.createdAt],
      false,
    );
  }
  const links: [TagKind, EntryTag[]][] = [
    ["trigger", data.relapseTriggers],
    ["motivation", data.positiveHabitMotivations],
    ["obstacle", data.positiveHabitObstacles],
  ];
  for (const [kind, list] of links) {
    const { table, entryColumn } = TAG_LINK_TABLES[kind];
    for (const { entryId, tag } of list) {
      await db.run(
        `INSERT INTO ${table} (${entryColumn}, preset_code, custom_tag_id) VALUES (?, ?, ?)`,
        [entryId, ...tagLinkValues(tag)],
        false,
      );
    }
  }
}
