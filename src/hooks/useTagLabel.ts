import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useJournalStore } from "@/store/journalStore";
import { presetLabelKey, type TagKind, type TagSelection } from "@/utils/journal";

// Label of a selected word: translated for a preset, as typed for a custom word (archived ones
// included). null when the custom word is not loaded.
export function useTagLabel(kind: TagKind): (tag: TagSelection) => string | null {
  const { t } = useTranslation();
  const customTags = useJournalStore((s) => s.customTags[kind]);
  return useCallback(
    (tag) =>
      tag.kind === "preset"
        ? t(presetLabelKey(kind, tag.code))
        : (customTags.find((c) => c.id === tag.customTagId)?.label ?? null),
    [kind, customTags, t],
  );
}
