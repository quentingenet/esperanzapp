import type { CustomTag } from "@/types";
import {
  isTagKind,
  isValidTagLabel,
  MAX_CUSTOM_TAGS,
  normalizeTagLabel,
  tagLabelKey,
  type TagKind,
} from "@/utils/journal";
import { runInTransaction, withDb, withDbVoid } from "./client";
import { JournalInputError, TAG_LINK_TABLES } from "./journalTables";

type CustomTagRow = {
  id: number;
  kind: string;
  label: string;
  archived: number;
  created_at: string;
};

function rowToCustomTag(row: CustomTagRow): CustomTag {
  if (!isTagKind(row.kind)) throw new Error("Invalid custom tag kind in DB");
  return {
    id: String(row.id),
    kind: row.kind,
    label: row.label,
    archived: row.archived === 1,
    createdAt: row.created_at,
  };
}

export class CustomTagLimitError extends Error {
  constructor() {
    super("Custom tag limit reached");
    this.name = "CustomTagLimitError";
  }
}

// Active words first, the most used on top; archived words follow (still needed to display
// the entries that use them).
export function getCustomTags(kind: TagKind): Promise<CustomTag[]> {
  const { table } = TAG_LINK_TABLES[kind];
  return withDb(async (db) => {
    const result = await db.query(
      `SELECT ct.id, ct.kind, ct.label, ct.archived, ct.created_at,
              (SELECT COUNT(*) FROM ${table} l WHERE l.custom_tag_id = ct.id) AS usage
       FROM custom_tags ct
       WHERE ct.kind = ?
       ORDER BY ct.archived ASC, usage DESC, ct.created_at ASC, ct.id ASC`,
      [kind],
    );
    return ((result.values ?? []) as CustomTagRow[]).map(rowToCustomTag);
  }, []);
}

export function getAllCustomTags(): Promise<CustomTag[]> {
  return withDb(async (db) => {
    const result = await db.query(
      "SELECT id, kind, label, archived, created_at FROM custom_tags ORDER BY id ASC",
    );
    return ((result.values ?? []) as CustomTagRow[]).map(rowToCustomTag);
  }, []);
}

// Adds a word to the personal list, or returns the existing one (case and accents ignored).
// An archived duplicate is restored. Throws CustomTagLimitError past MAX_CUSTOM_TAGS active words.
export function addCustomTag(kind: TagKind, rawLabel: string): Promise<CustomTag> {
  const label = normalizeTagLabel(rawLabel);
  if (!isValidTagLabel(label)) return Promise.reject(new JournalInputError());
  const key = tagLabelKey(label);
  return runInTransaction(async (db) => {
    if (!db) throw new Error("DB not initialized");
    const found = await db.query(
      "SELECT id, kind, label, archived, created_at FROM custom_tags WHERE kind = ? AND label_key = ?",
      [kind, key],
    );
    const existingRow = (found.values ?? [])[0] as CustomTagRow | undefined;
    const existing = existingRow ? rowToCustomTag(existingRow) : null;
    if (existing && !existing.archived) return existing;

    const countResult = await db.query(
      "SELECT COUNT(*) AS n FROM custom_tags WHERE kind = ? AND archived = 0",
      [kind],
    );
    const activeCount = (countResult.values?.[0] as { n?: number } | undefined)?.n ?? 0;
    if (activeCount >= MAX_CUSTOM_TAGS) throw new CustomTagLimitError();

    if (existing) {
      await db.run("UPDATE custom_tags SET archived = 0 WHERE id = ?", [existing.id], false);
      return { ...existing, archived: false };
    }
    const createdAt = new Date().toISOString();
    await db.run(
      "INSERT INTO custom_tags (kind, label, label_key, archived, created_at) VALUES (?, ?, ?, 0, ?)",
      [kind, label, key, createdAt],
      false,
    );
    const idRow = await db.query("SELECT last_insert_rowid() AS id");
    const id = (idRow.values?.[0] as { id?: number } | undefined)?.id;
    if (!id) throw new Error("Failed to insert custom tag");
    return { id: String(id), kind, label, archived: false, createdAt };
  });
}

// Soft delete: the word leaves the suggestions but stays on the entries that use it.
export function archiveCustomTag(id: string): Promise<void> {
  return withDbVoid(async (db) => {
    await db.run("UPDATE custom_tags SET archived = 1 WHERE id = ?", [id], false);
  });
}
