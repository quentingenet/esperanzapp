import type { SQLiteDBConnection } from "@capacitor-community/sqlite";
import type { DayNote } from "@/types";
import { isValidNote, normalizeNote, type NoteOwner } from "@/utils/journal";
import { isDate } from "@/utils/validators";
import { runInTransaction, withDb } from "./client";
import { JournalInputError, NOTE_TABLES } from "./journalTables";

type DayNoteRow = {
  id: number;
  owner_id: number;
  date: string;
  text: string;
  created_at: string;
  updated_at: string;
};

function rowToDayNote(row: DayNoteRow): DayNote {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    date: row.date,
    text: row.text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function selectNotes(owner: NoteOwner): string {
  const { table, ownerColumn } = NOTE_TABLES[owner];
  return `SELECT id, ${ownerColumn} AS owner_id, date, text, created_at, updated_at FROM ${table}`;
}

export function getDayNotes(owner: NoteOwner, ownerId: string): Promise<DayNote[]> {
  return withDb(async (db) => {
    const result = await db.query(
      `${selectNotes(owner)} WHERE ${NOTE_TABLES[owner].ownerColumn} = ? ORDER BY date ASC`,
      [ownerId],
    );
    return ((result.values ?? []) as DayNoteRow[]).map(rowToDayNote);
  }, []);
}

export function getAllDayNotes(owner: NoteOwner): Promise<DayNote[]> {
  return withDb(async (db) => {
    const result = await db.query(`${selectNotes(owner)} ORDER BY id ASC`);
    return ((result.values ?? []) as DayNoteRow[]).map(rowToDayNote);
  }, []);
}

// Writes the owner's note for a day; an empty note deletes it. Resolves to the stored note,
// or null once deleted. Must run inside the caller's transaction.
export async function writeDayNote(
  db: SQLiteDBConnection,
  owner: NoteOwner,
  ownerId: string,
  date: string,
  rawText: string,
): Promise<DayNote | null> {
  const text = normalizeNote(rawText);
  if (!isDate(date) || !isValidNote(text)) throw new JournalInputError();
  const { table, ownerColumn } = NOTE_TABLES[owner];
  if (text === "") {
    await db.run(
      `DELETE FROM ${table} WHERE ${ownerColumn} = ? AND date = ?`,
      [ownerId, date],
      false,
    );
    return null;
  }
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO ${table} (${ownerColumn}, date, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(${ownerColumn}, date) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at
     WHERE text <> excluded.text`,
    [ownerId, date, text, now, now],
    false,
  );
  const result = await db.query(`${selectNotes(owner)} WHERE ${ownerColumn} = ? AND date = ?`, [
    ownerId,
    date,
  ]);
  const row = (result.values ?? [])[0] as DayNoteRow | undefined;
  if (!row) throw new Error("Failed to save note");
  return rowToDayNote(row);
}

export function saveDayNote(
  owner: NoteOwner,
  ownerId: string,
  date: string,
  text: string,
): Promise<DayNote | null> {
  return runInTransaction((db) => {
    if (!db) throw new Error("DB not initialized");
    return writeDayNote(db, owner, ownerId, date, text);
  });
}
