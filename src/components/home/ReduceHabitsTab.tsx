import { useCallback, useEffect, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Drawer from "@mui/material/Drawer";
import IconButton from "@mui/material/IconButton";
import SvgIcon from "@mui/material/SvgIcon";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { HabitCard, HabitDetailModal, HabitForm } from "@/components/habits";
import { JournalSheet } from "@/components/journal";
import { ConfirmDialog, EmptyState, SortableList } from "@/components/shared";
import { useHabits, useHabitLogs, useNotifications, useStreakClock } from "@/hooks";
import { useBackButtonClose } from "@/hooks/useBackButtonClose";
import { useOnboardingStore } from "@/store";
import { toast } from "@/store/toastStore";
import { usePendingDeepLinkStore } from "@/store/pendingDeepLinkStore";
import { getGrade, getNextGrade } from "@/utils/grades";
import {
  cancelMilestoneNotifications,
  scheduleMilestoneNotifications,
  rescheduleAllMilestoneNotifications,
} from "@/utils/milestoneNotifications";
import { logError } from "@/utils/logger";
import { maybeRequestReview } from "@/services/reviewPromptService";
import { relapseJournalTarget } from "@/utils/journal";
import type { Habit, HabitStats, JournalTarget } from "@/types";

import { SORT_PATH, CHECK_PATH } from "@/utils/svgPaths";

const REVIEW_PROMPT_DELAY_MS = 2000;

export function ReduceHabitsTab() {
  const { t } = useTranslation();
  const {
    habits,
    loading: habitsLoading,
    error: habitsError,
    loadHabits,
    addHabitWithInitialLog,
    editHabit,
    deleteHabit,
    reorderHabits,
    saveHabitsOrder,
  } = useHabits();
  const { getStatsBatch, recordRelapse, deleteRelapse } = useHabitLogs();
  const { getPermissionStatus, requestPermission, getExactAlarmStatus, openExactAlarmSettings } =
    useNotifications();
  const userName = useOnboardingStore((s) => s.userName);
  const [statsMap, setStatsMap] = useState<Partial<Record<string, HabitStats>> | null>(null);
  const [notifPermGranted, setNotifPermGranted] = useState<boolean | null>(null);
  const [detailHabit, setDetailHabit] = useState<{ habit: Habit; stats: HabitStats } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Habit | null>(null);
  const [editTarget, setEditTarget] = useState<Habit | null>(null);
  useBackButtonClose(editTarget !== null, () => {
    setEditTarget(null);
  });
  const [editLabel, setEditLabel] = useState("");
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [showNotifPrompt, setShowNotifPrompt] = useState(false);
  const [sortMode, setSortMode] = useState(false);
  const [relapseJournal, setRelapseJournal] = useState<JournalTarget | null>(null);
  const isSavingOrderRef = useRef(false);
  const statsLoadSeqRef = useRef(0);

  useEffect(() => {
    void loadHabits();
  }, [loadHabits]);
  useEffect(() => {
    if (habitsError) toast.error(t("common.error"));
  }, [habitsError, t]);
  useEffect(() => {
    void getPermissionStatus().then((status) => {
      setNotifPermGranted(status);
    });
  }, [getPermissionStatus]);

  // Recompute streaks when a 24h boundary passes or the app returns to the foreground.
  const streakClock = useStreakClock(statsMap);

  useEffect(() => {
    const seq = ++statsLoadSeqRef.current;
    void getStatsBatch(habits.map((h) => h.id))
      .then((map) => {
        if (seq !== statsLoadSeqRef.current) return;
        setStatsMap(map);
      })
      .catch((e: unknown) => {
        logError("ReduceHabitsTab.getStatsBatch", e);
      });
  }, [habits, getStatsBatch, streakClock]);

  // Offers a Play Store rating right after a newly unlocked milestone shows up (see
  // utils/reviewPrompt.ts). Delayed so the user sees the new badge first; a newer stats map
  // replaces a pending check.
  useEffect(() => {
    if (!statsMap) return;
    const timer = setTimeout(() => {
      void maybeRequestReview(statsMap);
    }, REVIEW_PROMPT_DELAY_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [statsMap]);

  // Opens the detail modal for a habit targeted by a notification tap. Reactive (subscribed to
  // the queue) rather than a one-shot lazy initializer, since ReduceHabitsTab may already be
  // mounted when the notification is tapped — there is no remount to consume it at. Gated on
  // `!habitsLoading && statsMap !== null` rather than firing as soon as the component mounts:
  // on a cold start, `habits` is still `[]` before loadHabits() resolves, and consuming (and
  // clearing) the pending entry against that empty array would drop the deep link before the
  // real data ever arrives.
  const pendingDeepLinkQueue = usePendingDeepLinkStore((s) => s.queue);
  useEffect(() => {
    if (habitsLoading || statsMap === null) return;
    if (!pendingDeepLinkQueue.some((l) => l.kind === "habit")) return;
    // Deferred to a microtask: react-hooks/set-state-in-effect forbids calling a React setState
    // synchronously in the body of an effect.
    void Promise.resolve().then(() => {
      const entityId = usePendingDeepLinkStore.getState().consumePending("habit");
      if (!entityId) return;
      const habit = habits.find((h) => h.id === entityId);
      const stats = statsMap[entityId];
      if (habit && stats) setDetailHabit({ habit, stats });
    });
  }, [habitsLoading, statsMap, habits, pendingDeepLinkQueue]);

  // After a relapse was recorded, undone or deleted: reschedule the habit's milestones from its
  // new streak start, keep an open detail modal in sync, and reload the cards.
  const refreshAfterRelapseChange = (habitId: string) => {
    void getStatsBatch([habitId])
      .then((freshStats) => {
        const fresh = freshStats[habitId];
        if (fresh) {
          setDetailHabit((d) => (d?.habit.id === habitId ? { ...d, stats: fresh } : d));
        }
        const streakStart = fresh?.currentStreakStart ?? null;
        void cancelMilestoneNotifications(habitId)
          .then(() => {
            if (streakStart) void scheduleMilestoneNotifications(habitId, streakStart);
          })
          .catch((e: unknown) => {
            logError("ReduceHabitsTab.refreshAfterRelapseChange.notifications", e);
          });
      })
      .catch((e: unknown) => {
        logError("ReduceHabitsTab.refreshAfterRelapseChange.getStats", e);
      });
    void loadHabits();
  };

  const undoRelapse = (habitId: string, relapseId: string) => {
    void deleteRelapse(habitId, relapseId)
      .then(() => {
        toast.success(t("relapse.undone"));
        refreshAfterRelapseChange(habitId);
      })
      .catch((e: unknown) => {
        logError("ReduceHabitsTab.undoRelapse", e);
        toast.error(t("common.error"));
      });
  };

  const handleRelapse = (habit: Habit, date: string) => {
    void recordRelapse(habit.id, date)
      .then((relapseId) => {
        refreshAfterRelapseChange(habit.id);
        setDetailHabit(null);
        // The confirmation and its undo live in the triggers sheet: a toast would cover it.
        if (relapseId) setRelapseJournal(relapseJournalTarget(habit.id, relapseId, date));
      })
      .catch((e: unknown) => {
        logError("ReduceHabitsTab.handleRelapse", e);
        toast.error(t("common.error"));
      });
  };

  const handleDeleteConfirmed = () => {
    if (!deleteTarget) return;
    void deleteHabit(deleteTarget.id)
      .then(() => {
        toast.success(t("common.deleted"));
        void loadHabits();
      })
      .catch((e: unknown) => {
        logError("ReduceHabitsTab.handleDelete", e);
        toast.error(t("common.error"));
      });
    setDeleteTarget(null);
  };

  const openEdit = (habit: Habit) => {
    setEditTarget(habit);
    setEditLabel(habit.label);
  };

  const handleEditSave = () => {
    if (!editTarget || !editLabel.trim() || isSavingEdit) return;
    setIsSavingEdit(true);
    void editHabit(editTarget.id, { label: editLabel.trim() })
      .then(() => {
        toast.success(t("common.saved"));
        setEditTarget(null);
      })
      .catch((e: unknown) => {
        logError("ReduceHabitsTab.handleEditSave", e);
        toast.error(t("common.error"));
      })
      .finally(() => {
        setIsSavingEdit(false);
      });
  };

  const handleActivateNotifications = useCallback(() => {
    void requestPermission().then(async (granted) => {
      if (granted) {
        setNotifPermGranted(true);
        void rescheduleAllMilestoneNotifications();
        const exactOk = await getExactAlarmStatus();
        if (!exactOk) void openExactAlarmSettings();
      }
    });
  }, [requestPermission, getExactAlarmStatus, openExactAlarmSettings]);

  const handleExitSort = useCallback(() => {
    if (isSavingOrderRef.current) return;
    isSavingOrderRef.current = true;
    setSortMode(false);
    void saveHabitsOrder()
      .catch((e: unknown) => {
        logError("ReduceHabitsTab.saveHabitsOrder", e);
        toast.error(t("common.error"));
        void loadHabits();
      })
      .finally(() => {
        isSavingOrderRef.current = false;
      });
  }, [saveHabitsOrder, t, loadHabits]);

  const sortableHabits = statsMap ? habits.filter((h) => statsMap[h.id]?.startDate) : [];

  return (
    <Box
      sx={{
        px: 2,
        pt: 2,
        pb: "calc(80px + env(safe-area-inset-bottom))",
      }}
    >
      {habits.length > 1 && (
        <Box sx={{ display: "flex", justifyContent: "flex-end", mb: 1 }}>
          {sortMode ? (
            <IconButton
              onClick={handleExitSort}
              aria-label={t("common.close")}
              sx={{ color: "primary.main", borderRadius: 2 }}
            >
              <SvgIcon aria-hidden="true">
                <path d={CHECK_PATH} />
              </SvgIcon>
            </IconButton>
          ) : (
            <Box
              component="button"
              onClick={() => {
                setSortMode(true);
              }}
              aria-label={t("habits.reorderBtn")}
              sx={{
                display: "flex",
                alignItems: "center",
                gap: 1,
                border: "none",
                background: "none",
                cursor: "pointer",
                color: "text.secondary",
                p: 1,
                borderRadius: 2,
                "&:hover": { bgcolor: "action.hover" },
              }}
            >
              <SvgIcon fontSize="small" aria-hidden="true" sx={{ flexShrink: 0 }}>
                <path d={SORT_PATH} />
              </SvgIcon>
              <Typography
                variant="caption"
                sx={{ textAlign: "left", whiteSpace: "pre-line", lineHeight: 1.3 }}
              >
                {t("habits.reorderBtn")}
              </Typography>
            </Box>
          )}
        </Box>
      )}
      {notifPermGranted === false && habits.length > 0 && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            bgcolor: "action.selected",
            borderRadius: 2,
            px: 2,
            py: 1.5,
            mb: 1.5,
            border: "1px solid",
            borderColor: "divider",
          }}
        >
          <Typography variant="body2" color="text.secondary" sx={{ flex: 1 }}>
            {t("habits.notifBanner.message")}
          </Typography>
          <Box
            component="button"
            onClick={handleActivateNotifications}
            sx={{
              border: "none",
              bgcolor: "primary.main",
              color: "primary.contrastText",
              borderRadius: 1,
              px: 1.5,
              py: 0.5,
              cursor: "pointer",
              ml: 1.5,
              fontSize: "0.8rem",
              fontWeight: 600,
              flexShrink: 0,
              "&:hover": { opacity: 0.9 },
            }}
          >
            {t("habits.notifBanner.action")}
          </Box>
        </Box>
      )}
      {habits.length === 0 && !habitsLoading && statsMap !== null && (
        <EmptyState emoji="🌱" message={t("habits.empty")} />
      )}
      <Box sx={{ display: "flex", flexDirection: "column", gap: 1.5 }}>
        <SortableList
          items={sortableHabits}
          active={sortMode}
          onReorder={(ids) => {
            reorderHabits(ids);
          }}
          renderItem={(h, handleProps) => {
            const stats = statsMap?.[h.id];
            if (!stats) return null;
            return (
              <HabitCard
                habit={h}
                stats={stats}
                grade={getGrade(stats.currentStreak)}
                nextGrade={getNextGrade(stats.currentStreak)}
                onClick={() => {
                  if (!sortMode) setDetailHabit({ habit: h, stats });
                }}
                onDelete={() => {
                  setDeleteTarget(h);
                }}
                onEdit={() => {
                  openEdit(h);
                }}
                handleProps={handleProps}
              />
            );
          }}
        />
      </Box>
      <HabitForm
        isEmpty={habits.length === 0}
        existingHabits={habits}
        onSubmit={(data) => {
          void addHabitWithInitialLog({ ...data, createdAt: new Date().toISOString() })
            .then(async () => {
              void loadHabits();
              toast.success(t("common.created"));
              const granted = await getPermissionStatus();
              if (granted === false) setShowNotifPrompt(true);
            })
            .catch((e: unknown) => {
              logError("ReduceHabitsTab.addHabit", e);
              toast.error(t("common.error"));
            });
        }}
      />

      {detailHabit && (
        <HabitDetailModal
          habit={detailHabit.habit}
          stats={detailHabit.stats}
          userName={userName}
          onClose={() => {
            setDetailHabit(null);
          }}
          onRelapse={(date) => {
            handleRelapse(detailHabit.habit, date);
          }}
          onRelapseDeleted={() => {
            refreshAfterRelapseChange(detailHabit.habit.id);
          }}
        />
      )}

      <JournalSheet
        target={relapseJournal}
        onClose={() => {
          setRelapseJournal(null);
        }}
        {...(relapseJournal?.entry
          ? {
              notice: {
                message: t("relapse.recorded"),
                action: {
                  label: t("relapse.undo"),
                  onAction: () => {
                    const { ownerId, entry } = relapseJournal;
                    setRelapseJournal(null);
                    if (entry) undoRelapse(ownerId, entry.id);
                  },
                },
              },
            }
          : {})}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("habits.deleteConfirm")}
        onConfirm={handleDeleteConfirmed}
        onCancel={() => {
          setDeleteTarget(null);
        }}
      />

      <ConfirmDialog
        open={showNotifPrompt}
        title={t("habits.notifPrompt.title")}
        body={t("habits.notifPrompt.body")}
        confirmLabel={t("habits.notifPrompt.confirm")}
        confirmColor="primary"
        cancelLabel={t("habits.notifPrompt.skip")}
        onConfirm={() => {
          setShowNotifPrompt(false);
          void requestPermission().then(async (granted) => {
            if (granted) {
              setNotifPermGranted(true);
              void rescheduleAllMilestoneNotifications();
              const exactOk = await getExactAlarmStatus();
              if (!exactOk) void openExactAlarmSettings();
            }
          });
        }}
        onCancel={() => {
          setShowNotifPrompt(false);
        }}
      />

      <Drawer
        anchor="bottom"
        open={editTarget !== null}
        onClose={() => {
          setEditTarget(null);
        }}
        slotProps={{ paper: { sx: { borderRadius: "16px 16px 0 0", maxHeight: "80dvh" } } }}
      >
        <Box sx={{ px: 2, pt: 2, pb: "calc(24px + env(safe-area-inset-bottom))" }}>
          <Typography variant="h6" sx={{ fontWeight: 700, mb: 2 }}>
            {t("habits.edit")}
          </Typography>
          <TextField
            fullWidth
            label={t("treatments.form.name")}
            value={editLabel}
            onChange={(e) => {
              setEditLabel(e.target.value);
            }}
            sx={{ mb: 2 }}
          />
          <Button
            fullWidth
            variant="contained"
            onClick={handleEditSave}
            disabled={isSavingEdit || !editLabel.trim()}
            aria-label={t("common.save")}
            sx={{ minHeight: 48, borderRadius: 2 }}
          >
            {t("common.save")}
          </Button>
        </Box>
      </Drawer>
    </Box>
  );
}
