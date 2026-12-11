import { lazy, Suspense, useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogContent from "@mui/material/DialogContent";
import IconButton from "@mui/material/IconButton";
import SvgIcon from "@mui/material/SvgIcon";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { RelapseDialog } from "./RelapseDialog";
import { HabitMilestoneTab } from "./HabitMilestoneTab";
import { HabitHistoryTab } from "./HabitHistoryTab";
import { ConfirmDialog } from "@/components/shared/ConfirmDialog";
import { JournalSheet } from "@/components/journal";
const HabitStatsTab = lazy(() =>
  import("./HabitStatsTab").then((m) => ({ default: m.HabitStatsTab })),
);
import { useHabitLogs, useJournal } from "@/hooks";
import { useBackButtonClose } from "@/hooks/useBackButtonClose";
import { logError } from "@/utils/logger";
import { toast } from "@/store/toastStore";
import { journalOwnerKey, useJournalStore } from "@/store/journalStore";
import { mergeRelapseRestart } from "@/utils/habitLogUtils";
import { compareEventDates } from "@/utils/dates";
import { relapseJournalTarget } from "@/utils/journal";
import type { Habit, HabitLog, HabitStats, JournalTarget } from "@/types";

export interface HistoryEntry extends HabitLog {
  displayKey?: string;
}

interface HabitDetailModalProps {
  habit: Habit;
  stats: HabitStats;
  userName: string;
  onClose: () => void;
  onRelapse: (date: string) => void;
  // Called after a relapse was deleted from the history, so the parent refreshes the stats.
  onRelapseDeleted?: () => void;
}

export function HabitDetailModal({
  habit,
  stats,
  userName,
  onClose,
  onRelapse,
  onRelapseDeleted,
}: HabitDetailModalProps) {
  const { t } = useTranslation();
  useBackButtonClose(true, onClose);
  const [tab, setTab] = useState(0);
  const [relapseOpen, setRelapseOpen] = useState(false);
  const { getLogsByHabit, deleteRelapse } = useHabitLogs();
  const [rawLogs, setRawLogs] = useState<HabitLog[]>([]);
  // The relapse dialog needs the habit's first start (firstStartAt) to validate the chosen
  // instant: until the logs are loaded it would fall back to habit.startDate at midnight.
  const [logsLoaded, setLogsLoaded] = useState(false);
  const [logsVersion, setLogsVersion] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<HistoryEntry | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const { loadOwnerJournal, loadCustomTags } = useJournal();
  const journal = useJournalStore((s) => s.owners[journalOwnerKey("habit", habit.id)]);
  const [journalTarget, setJournalTarget] = useState<JournalTarget | null>(null);

  // logsVersion: a deleted relapse takes its triggers with it.
  useEffect(() => {
    void Promise.all([loadOwnerJournal("habit", habit.id), loadCustomTags("trigger")]).catch(
      (e: unknown) => {
        logError("HabitDetailModal.loadJournal", e);
      },
    );
  }, [habit.id, loadOwnerJournal, loadCustomTags, logsVersion]);

  // logsVersion: reload after a deletion.
  useEffect(() => {
    const guard = { cancelled: false };
    void getLogsByHabit(habit.id)
      .then((logs) => {
        if (guard.cancelled) return;
        setRawLogs(logs);
        setLogsLoaded(true);
      })
      .catch((e: unknown) => {
        logError("HabitDetailModal.getLogsByHabit", e);
      });
    return () => {
      guard.cancelled = true;
    };
  }, [habit.id, getLogsByHabit, logsVersion]);

  const handleDeleteConfirmed = () => {
    if (!deleteTarget || isDeleting) return;
    const target = deleteTarget;
    setIsDeleting(true);
    void deleteRelapse(habit.id, target.id)
      .then(() => {
        toast.success(t("history.relapseDeleted"));
        setLogsVersion((v) => v + 1);
        onRelapseDeleted?.();
      })
      .catch((e: unknown) => {
        logError("HabitDetailModal.deleteRelapse", e);
        toast.error(t("common.error"));
      })
      .finally(() => {
        setIsDeleting(false);
        setDeleteTarget(null);
      });
  };

  const sorted = [...rawLogs].sort((a, b) => compareEventDates(b.eventDate, a.eventDate));
  const mergedLogs: HistoryEntry[] = mergeRelapseRestart(sorted);
  // `sorted` is newest first: the earliest start is the last one.
  const starts = sorted.filter((l) => l.eventType === "start");
  const firstStartAt = starts[starts.length - 1]?.eventDate;

  return (
    <>
      <Dialog
        open
        fullWidth
        maxWidth="sm"
        onClose={onClose}
        slotProps={{
          paper: {
            sx: {
              borderRadius: 3,
              m: 2,
              height: "80dvh",
              maxHeight: "80dvh",
              display: "flex",
              flexDirection: "column",
            },
          },
        }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, px: 2, pt: 2, pb: 1 }}>
          <Box
            sx={{ width: 12, height: 12, borderRadius: "50%", bgcolor: habit.color, flexShrink: 0 }}
          />
          <Typography variant="h6" sx={{ fontWeight: 700, flex: 1 }}>
            {habit.label}
          </Typography>
          <IconButton onClick={onClose} size="small" aria-label={t("common.close")}>
            <SvgIcon fontSize="small">
              <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
            </SvgIcon>
          </IconButton>
        </Box>

        <Box sx={{ px: 2, pb: 1.5 }}>
          <Button
            variant="outlined"
            color="error"
            size="small"
            fullWidth
            disabled={!logsLoaded}
            onClick={() => {
              setRelapseOpen(true);
            }}
            sx={{ borderRadius: 2, minHeight: 40 }}
          >
            {t("habitDetail.relapse")}
          </Button>
        </Box>

        <Tabs
          value={tab}
          onChange={(_, v: number) => {
            setTab(v);
          }}
          variant="fullWidth"
          sx={{ borderBottom: 1, borderColor: "divider" }}
        >
          <Tab label={t("habitDetail.milestones")} sx={{ fontSize: "0.82rem" }} />
          <Tab label={t("habitDetail.history")} sx={{ fontSize: "0.82rem" }} />
          <Tab label={t("habitDetail.stats")} sx={{ fontSize: "0.82rem" }} />
        </Tabs>

        <DialogContent sx={{ px: 2, py: 1.5, flex: 1, overflowY: "auto" }}>
          {tab === 0 && <HabitMilestoneTab stats={stats} userName={userName} />}
          {tab === 1 && (
            <HabitHistoryTab
              logs={mergedLogs}
              onDeleteRelapse={setDeleteTarget}
              journal={{
                startDate: habit.startDate,
                notedDates: new Set(Object.keys(journal?.notes ?? {})),
                relapseTags: journal?.entryTags ?? {},
                onOpenDay: (date) => {
                  setJournalTarget({ owner: "habit", ownerId: habit.id, date, entry: null });
                },
                onEditRelapse: (entry) => {
                  setJournalTarget(relapseJournalTarget(habit.id, entry.id, entry.eventDate));
                },
              }}
            />
          )}
          {tab === 2 && (
            <Suspense fallback={null}>
              <HabitStatsTab stats={stats} habit={habit} relapseTags={journal?.entryTags ?? {}} />
            </Suspense>
          )}
        </DialogContent>
      </Dialog>

      <RelapseDialog
        open={relapseOpen}
        habit={habit}
        stats={stats}
        userName={userName}
        firstStartAt={firstStartAt}
        onConfirm={(date) => {
          setRelapseOpen(false);
          onRelapse(date);
        }}
        onCancel={() => {
          setRelapseOpen(false);
        }}
      />

      <JournalSheet
        target={journalTarget}
        onClose={() => {
          setJournalTarget(null);
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("history.deleteRelapseConfirmTitle")}
        body={t("history.deleteRelapseConfirmBody")}
        onConfirm={handleDeleteConfirmed}
        onCancel={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
      />
    </>
  );
}
