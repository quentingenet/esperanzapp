import { useCallback } from "react";
import {
  addCustomTag as dbAddCustomTag,
  archiveCustomTag as dbArchiveCustomTag,
  getCustomTags,
  getDayNotes,
  getAllEntryTags,
  getEntryTagsByOwner,
  getPositiveHabitLogsByDate,
  saveJournalEntry,
} from "@/db";
import { journalOwnerKey, useJournalStore } from "@/store/journalStore";
import {
  groupEntryTags,
  ownerTagKinds,
  POSITIVE_STATUS_TAG_KIND,
  type NoteOwner,
  type TagKind,
  type TagSelection,
} from "@/utils/journal";
import type { CustomTag, JournalDraft, JournalTarget } from "@/types";

export function useJournal() {
  const loadCustomTags = useCallback(async (kind: TagKind): Promise<void> => {
    useJournalStore.getState().setCustomTags(kind, await getCustomTags(kind));
  }, []);

  // Throws CustomTagLimitError past the personal list limit.
  const addCustomTag = useCallback(
    async (kind: TagKind, label: string): Promise<CustomTag> => {
      const tag = await dbAddCustomTag(kind, label);
      await loadCustomTags(kind);
      return tag;
    },
    [loadCustomTags],
  );

  const archiveCustomTag = useCallback(
    async (kind: TagKind, id: string): Promise<void> => {
      await dbArchiveCustomTag(id);
      await loadCustomTags(kind);
    },
    [loadCustomTags],
  );

  const loadOwnerJournal = useCallback(async (owner: NoteOwner, ownerId: string): Promise<void> => {
    const notes = await getDayNotes(owner, ownerId);
    // Entries are distinct logs whatever their tag kind: one map holds them all.
    const byKind = await Promise.all(
      ownerTagKinds(owner).map((kind) => getEntryTagsByOwner(kind, ownerId)),
    );
    const entryTags = Object.assign({}, ...byKind) as Record<string, TagSelection[]>;
    useJournalStore.getState().setOwnerJournal(journalOwnerKey(owner, ownerId), {
      notes: Object.fromEntries(notes.map((n) => [n.date, n.text])),
      entryTags,
    });
  }, []);

  // Tags of every entry of a kind (all habits), grouped by entry id, with their words loaded.
  const loadTagsByEntry = useCallback(
    async (kind: TagKind): Promise<Record<string, TagSelection[]>> => {
      await loadCustomTags(kind);
      return groupEntryTags(await getAllEntryTags(kind));
    },
    [loadCustomTags],
  );

  // Current note and tags of a target, read fresh from the database.
  const loadDraft = useCallback(
    async (target: JournalTarget): Promise<JournalDraft> => {
      await loadOwnerJournal(target.owner, target.ownerId);
      const journal =
        useJournalStore.getState().owners[journalOwnerKey(target.owner, target.ownerId)];
      return {
        tags: target.entry ? (journal?.entryTags[target.entry.id] ?? []) : [],
        note: journal?.notes[target.date] ?? "",
      };
    },
    [loadOwnerJournal],
  );

  // A positive habit's day: motivations once it was done, obstacles once it was missed, only
  // the note otherwise.
  const positiveHabitDayTarget = useCallback(
    async (positiveHabitId: string, date: string): Promise<JournalTarget> => {
      const logs = await getPositiveHabitLogsByDate(date);
      const log = logs.find((l) => l.positiveHabitId === positiveHabitId);
      const kind = log && POSITIVE_STATUS_TAG_KIND[log.status];
      return {
        owner: "positiveHabit",
        ownerId: positiveHabitId,
        date,
        entry: log && kind ? { kind, id: log.id } : null,
      };
    },
    [],
  );

  const saveEntry = useCallback(
    async (target: JournalTarget, draft: JournalDraft): Promise<void> => {
      const note = await saveJournalEntry(target, draft);
      const store = useJournalStore.getState();
      const key = journalOwnerKey(target.owner, target.ownerId);
      store.setDayNote(key, target.date, note?.text ?? null);
      if (target.entry) store.setEntryTags(key, target.entry.id, draft.tags);
      if (target.entry && draft.tags.some((t) => t.kind === "custom")) {
        await loadCustomTags(target.entry.kind);
      }
    },
    [loadCustomTags],
  );

  return {
    loadCustomTags,
    addCustomTag,
    archiveCustomTag,
    loadOwnerJournal,
    loadDraft,
    loadTagsByEntry,
    positiveHabitDayTarget,
    saveEntry,
  };
}
