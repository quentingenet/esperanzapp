import { create } from "zustand";
import type { CustomTag } from "@/types";
import type { NoteOwner, TagKind, TagSelection } from "@/utils/journal";

type OwnerJournal = {
  // date → note text
  notes: Record<string, string>;
  // entry id → tags
  entryTags: Record<string, TagSelection[]>;
};

type JournalState = {
  customTags: Record<TagKind, CustomTag[]>;
  owners: Record<string, OwnerJournal>;
};

type JournalActions = {
  setCustomTags: (kind: TagKind, tags: CustomTag[]) => void;
  setOwnerJournal: (key: string, journal: OwnerJournal) => void;
  setDayNote: (key: string, date: string, text: string | null) => void;
  setEntryTags: (key: string, entryId: string, tags: TagSelection[]) => void;
};

export function journalOwnerKey(owner: NoteOwner, ownerId: string): string {
  return `${owner}:${ownerId}`;
}

const EMPTY_OWNER: OwnerJournal = { notes: {}, entryTags: {} };

export const useJournalStore = create<JournalState & JournalActions>((set) => ({
  customTags: { trigger: [], motivation: [], obstacle: [] },
  owners: {},
  setCustomTags: (kind, tags) => set((s) => ({ customTags: { ...s.customTags, [kind]: tags } })),
  setOwnerJournal: (key, journal) => set((s) => ({ owners: { ...s.owners, [key]: journal } })),
  setDayNote: (key, date, text) =>
    set((s) => {
      const current = s.owners[key] ?? EMPTY_OWNER;
      const notes = Object.fromEntries(
        Object.entries({ ...current.notes, [date]: text }).filter(
          (entry): entry is [string, string] => entry[1] !== null,
        ),
      );
      return { owners: { ...s.owners, [key]: { ...current, notes } } };
    }),
  setEntryTags: (key, entryId, tags) =>
    set((s) => {
      const current = s.owners[key] ?? EMPTY_OWNER;
      const entryTags = { ...current.entryTags, [entryId]: tags };
      return { owners: { ...s.owners, [key]: { ...current, entryTags } } };
    }),
}));
