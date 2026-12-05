import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Stack from "@mui/material/Stack";
import SvgIcon from "@mui/material/SvgIcon";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { CustomTagLimitError } from "@/db";
import { useJournal } from "@/hooks/useJournal";
import { useJournalStore } from "@/store/journalStore";
import { toast } from "@/store/toastStore";
import { COLORS } from "@/theme/tokens";
import {
  CUSTOM_TAG_MAX_LENGTH,
  isTagSelected,
  MAX_CUSTOM_TAGS,
  MAX_TAGS_PER_ENTRY,
  normalizeTagLabel,
  pickerCustomTags,
  PRESET_TAG_CODES,
  presetLabelKey,
  tagSelectionKey,
  toggleTag,
  type TagKind,
  type TagSelection,
} from "@/utils/journal";
import { logError } from "@/utils/logger";
import { CHECK_PATH, CLOSE_PATH, PLUS_PATH } from "@/utils/svgPaths";
import type { CustomTag } from "@/types";
import { CountedTextField } from "./CountedTextField";

const KIND_COLORS: Record<TagKind, { main: string; bg: string }> = {
  trigger: { main: COLORS.streakBlue, bg: COLORS.pastelBlueBg },
  motivation: { main: COLORS.successGreen, bg: COLORS.pastelGreenBg },
  obstacle: { main: COLORS.streakBlue, bg: COLORS.pastelBlueBg },
};

interface TagChipProps {
  label: string;
  kind: TagKind;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
  onRemove?: () => void;
  removeLabel?: string;
}

function TagChip({
  label,
  kind,
  selected,
  disabled,
  onToggle,
  onRemove,
  removeLabel,
}: TagChipProps) {
  const { main, bg } = KIND_COLORS[kind];
  return (
    <Chip
      label={label}
      variant={selected ? "filled" : "outlined"}
      aria-pressed={selected}
      disabled={disabled}
      onClick={onToggle}
      {...(selected
        ? {
            icon: (
              <SvgIcon aria-hidden="true" sx={{ fontSize: 18 }}>
                <path d={CHECK_PATH} />
              </SvgIcon>
            ),
          }
        : {})}
      {...(onRemove
        ? {
            onDelete: onRemove,
            deleteIcon: (
              <SvgIcon aria-label={removeLabel} role="button" sx={{ fontSize: 16 }}>
                <path d={CLOSE_PATH} />
              </SvgIcon>
            ),
          }
        : {})}
      sx={{
        minHeight: 44,
        height: "auto",
        borderRadius: "22px",
        borderColor: main,
        color: "text.primary",
        bgcolor: selected ? bg : "transparent",
        "& .MuiChip-icon": { color: main },
        "&.MuiChip-filled:hover, &.MuiChip-clickable.MuiChip-filled:hover": { bgcolor: bg },
        "& .MuiChip-label": { py: 1 },
      }}
    />
  );
}

interface TagPickerProps {
  kind: TagKind;
  selected: TagSelection[];
  onChange: (next: TagSelection[]) => void;
}

export function TagPicker({ kind, selected, onChange }: TagPickerProps) {
  const { t } = useTranslation();
  const { loadCustomTags, addCustomTag, archiveCustomTag } = useJournal();
  const allCustomTags = useJournalStore((s) => s.customTags[kind]);
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherValue, setOtherValue] = useState("");
  const [limitReached, setLimitReached] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<CustomTag | null>(null);

  useEffect(() => {
    void loadCustomTags(kind).catch((e: unknown) => {
      logError("TagPicker.loadCustomTags", e);
    });
  }, [kind, loadCustomTags]);

  const full = selected.length >= MAX_TAGS_PER_ENTRY;
  const customTags = pickerCustomTags(allCustomTags, selected);
  const chipFor = (tag: TagSelection, label: string, remove?: CustomTag) => {
    const isSelected = isTagSelected(selected, tag);
    return (
      <TagChip
        key={tagSelectionKey(tag)}
        label={label}
        kind={kind}
        selected={isSelected}
        disabled={full && !isSelected}
        onToggle={() => {
          onChange(toggleTag(selected, tag));
        }}
        {...(remove
          ? {
              onRemove: () => {
                setRemoveTarget(remove);
              },
              removeLabel: t("journal.removeWord", { label }),
            }
          : {})}
      />
    );
  };

  const handleAdd = async () => {
    try {
      const tag = await addCustomTag(kind, otherValue);
      const selection: TagSelection = { kind: "custom", customTagId: tag.id };
      if (!isTagSelected(selected, selection)) onChange(toggleTag(selected, selection));
      setOtherValue("");
      setOtherOpen(false);
      setLimitReached(false);
    } catch (e: unknown) {
      if (e instanceof CustomTagLimitError) {
        setLimitReached(true);
        return;
      }
      logError("TagPicker.addCustomTag", e);
      toast.error(t("common.error"));
    }
  };

  const handleRemoveConfirmed = () => {
    if (!removeTarget) return;
    const target = removeTarget;
    setRemoveTarget(null);
    onChange(selected.filter((s) => !(s.kind === "custom" && s.customTagId === target.id)));
    setLimitReached(false);
    void archiveCustomTag(kind, target.id).catch((e: unknown) => {
      logError("TagPicker.archiveCustomTag", e);
      toast.error(t("common.error"));
    });
  };

  return (
    <Box>
      <Stack
        role="group"
        aria-label={t(`journal.${kind}.groupLabel`)}
        direction="row"
        useFlexGap
        spacing={1}
        sx={{ flexWrap: "wrap" }}
      >
        {PRESET_TAG_CODES[kind].map((code) =>
          chipFor({ kind: "preset", code }, t(presetLabelKey(kind, code))),
        )}
        {customTags.map((tag) =>
          chipFor(
            { kind: "custom", customTagId: tag.id },
            tag.label,
            tag.archived ? undefined : tag,
          ),
        )}
        {!otherOpen && (
          <Chip
            label={t("journal.other")}
            variant="outlined"
            disabled={full}
            onClick={() => {
              setOtherOpen(true);
            }}
            icon={
              <SvgIcon aria-hidden="true" sx={{ fontSize: 18 }}>
                <path d={PLUS_PATH} />
              </SvgIcon>
            }
            sx={{
              minHeight: 44,
              height: "auto",
              borderRadius: "22px",
              borderStyle: "dashed",
              borderColor: KIND_COLORS[kind].main,
              "& .MuiChip-label": { py: 1 },
            }}
          />
        )}
      </Stack>
      {full && (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
          {t("journal.maxSelected", { max: MAX_TAGS_PER_ENTRY })}
        </Typography>
      )}
      {otherOpen && !full && (
        <Box sx={{ display: "flex", alignItems: "flex-start", gap: 1, mt: 1.5 }}>
          <CountedTextField
            label={t("journal.otherInputLabel")}
            value={otherValue}
            maxLength={CUSTOM_TAG_MAX_LENGTH}
            size="small"
            autoFocus
            onChange={setOtherValue}
          />
          <Button
            variant="outlined"
            disabled={normalizeTagLabel(otherValue) === ""}
            onClick={() => {
              void handleAdd();
            }}
            sx={{ minHeight: 40, flexShrink: 0 }}
          >
            {t("journal.addWord")}
          </Button>
        </Box>
      )}
      {limitReached && (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 1 }}>
          {t("journal.customLimitReached", { max: MAX_CUSTOM_TAGS })}
        </Typography>
      )}
      <ConfirmDialog
        open={removeTarget !== null}
        title={t("journal.removeWordConfirmTitle")}
        body={t("journal.removeWordConfirmBody")}
        confirmLabel={t("journal.removeWordConfirm")}
        confirmColor="primary"
        onConfirm={handleRemoveConfirmed}
        onCancel={() => {
          setRemoveTarget(null);
        }}
      />
    </Box>
  );
}
