import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Drawer from "@mui/material/Drawer";
import Typography from "@mui/material/Typography";
import { format, parseISO } from "date-fns";
import { useTranslation } from "react-i18next";
import { useBackButtonClose } from "@/hooks/useBackButtonClose";
import { useDateLocale } from "@/hooks/useDateLocale";
import { useJournal } from "@/hooks/useJournal";
import { toast, useToastStore, type ToastAction } from "@/store/toastStore";
import { COLORS } from "@/theme/tokens";
import { NOTE_MAX_LENGTH } from "@/utils/journal";
import { logError } from "@/utils/logger";
import type { JournalDraft, JournalTarget } from "@/types";
import { CountedTextField } from "./CountedTextField";
import { TagPicker } from "./TagPicker";

interface JournalSheetProps {
  // null = closed
  target: JournalTarget | null;
  onClose: () => void;
  // Shown at the top of the sheet: toasts wait until the sheet is closed.
  notice?: { message: string; action: ToastAction };
}

// Bottom sheet editing a day note and, for a relapse or a "done" day, its tags.
// Never blocking: closing it (secondary action, swipe, backdrop) saves nothing.
export function JournalSheet({ target, onClose, notice }: JournalSheetProps) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const { loadDraft, saveEntry } = useJournal();
  const [draft, setDraft] = useState<JournalDraft | null>(null);
  const [savedNote, setSavedNote] = useState("");
  const [saving, setSaving] = useState(false);

  const isOpen = target !== null;
  useBackButtonClose(isOpen, onClose);
  useEffect(() => {
    if (!isOpen) return;
    const { hold, release } = useToastStore.getState();
    hold();
    return release;
  }, [isOpen]);

  useEffect(() => {
    if (!target) return;
    const guard = { cancelled: false };
    void loadDraft(target)
      .then((loaded) => {
        if (guard.cancelled) return;
        setDraft(loaded);
        setSavedNote(loaded.note);
      })
      .catch((e: unknown) => {
        logError("JournalSheet.loadDraft", e);
        if (!guard.cancelled) setDraft({ tags: [], note: "" });
      });
    return () => {
      guard.cancelled = true;
      setDraft(null);
    };
  }, [target, loadDraft]);

  const save = (toSave: JournalDraft) => {
    if (!target || saving) return;
    setSaving(true);
    void saveEntry(target, toSave)
      .then(() => {
        toast.success(t("common.saved"));
        onClose();
      })
      .catch((e: unknown) => {
        logError("JournalSheet.save", e);
        toast.error(t("common.error"));
      })
      .finally(() => {
        setSaving(false);
      });
  };

  const entryKind = target?.entry?.kind;
  const title = entryKind
    ? t(`journal.${entryKind}.title`)
    : target
      ? t("journal.dayNoteTitle", {
          date: format(parseISO(target.date), "PP", { locale: dateLocale }),
        })
      : "";

  return (
    <Drawer
      anchor="bottom"
      open={isOpen}
      onClose={onClose}
      // Drawers sit below dialogs by default: at the modal level, the sheet opened from the
      // habit detail dialog shows above it, and its own confirmation dialog above the sheet.
      sx={{ zIndex: (theme) => theme.zIndex.modal }}
      slotProps={{ paper: { sx: { borderRadius: "16px 16px 0 0", maxHeight: "90dvh" } } }}
    >
      <Box sx={{ px: 2, pt: 2, pb: "calc(24px + env(safe-area-inset-bottom))" }}>
        {notice && (
          <Box
            role="status"
            sx={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 1,
              mb: 1.5,
              pl: 1.5,
              borderRadius: 2,
              bgcolor: COLORS.pastelBlueBg,
            }}
          >
            <Typography variant="body2">{notice.message}</Typography>
            <Button onClick={notice.action.onAction} sx={{ minHeight: 44, fontWeight: 700 }}>
              {notice.action.label}
            </Button>
          </Box>
        )}
        <Typography variant="h6" component="h2" sx={{ fontWeight: 700, mb: 2 }}>
          {title}
        </Typography>
        {draft && (
          <>
            {entryKind && (
              <Box sx={{ mb: 2 }}>
                <TagPicker
                  kind={entryKind}
                  selected={draft.tags}
                  onChange={(tags) => {
                    setDraft({ ...draft, tags });
                  }}
                />
              </Box>
            )}
            <CountedTextField
              label={t(entryKind ? "journal.noteLabel" : "journal.dayNoteLabel")}
              value={draft.note}
              maxLength={NOTE_MAX_LENGTH}
              multiline
              onChange={(note) => {
                setDraft({ ...draft, note });
              }}
            />
            <Box sx={{ display: "flex", flexDirection: "column", gap: 1, mt: 2 }}>
              <Button
                fullWidth
                variant="contained"
                disabled={saving}
                onClick={() => {
                  save(draft);
                }}
                sx={{ minHeight: 48, borderRadius: 2 }}
              >
                {t("common.save")}
              </Button>
              {!entryKind && savedNote !== "" && (
                <Button
                  fullWidth
                  color="inherit"
                  disabled={saving}
                  onClick={() => {
                    save({ ...draft, note: "" });
                  }}
                  sx={{ minHeight: 44, color: "text.secondary" }}
                >
                  {t("journal.deleteNote")}
                </Button>
              )}
              <Button
                fullWidth
                color="inherit"
                onClick={onClose}
                sx={{ minHeight: 44, color: "text.secondary" }}
              >
                {entryKind === "trigger" ? t("journal.skip") : t("common.cancel")}
              </Button>
            </Box>
          </>
        )}
      </Box>
    </Drawer>
  );
}
