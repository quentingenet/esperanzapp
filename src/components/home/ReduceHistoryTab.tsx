import { useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { EmptyState } from "@/components/shared";
import { EntryTagsText } from "@/components/journal";
import { useDateLocale, useHabits, useJournal } from "@/hooks";
import { getAllHabitLogs } from "@/db";
import { mergeRelapseRestart } from "@/utils/habitLogUtils";
import { compareEventDates } from "@/utils/dates";
import { formatEventDate } from "@/utils/formatEventDate";
import { logError } from "@/utils/logger";
import { COLORS } from "@/theme/tokens";
import type { HabitLog } from "@/types";
import type { TagSelection } from "@/utils/journal";

interface HistoryItem extends HabitLog {
  habitLabel: string;
  habitColor: string;
  displayKey?: string;
}

const EVENT_COLORS = { start: COLORS.eventStart, relapse: COLORS.eventRelapse } as const;

export function ReduceHistoryTab() {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const { habits, loadHabits, loading: habitsLoading } = useHabits();
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const { loadTagsByEntry } = useJournal();
  const [triggers, setTriggers] = useState<Record<string, TagSelection[]>>({});

  useEffect(() => {
    const guard = { cancelled: false };
    void loadTagsByEntry("trigger")
      .then((tags) => {
        if (!guard.cancelled) setTriggers(tags);
      })
      .catch((e: unknown) => {
        logError("ReduceHistoryTab.loadTriggers", e);
      });
    return () => {
      guard.cancelled = true;
    };
  }, [loadTagsByEntry]);

  useEffect(() => {
    void loadHabits();
  }, [loadHabits]);

  useEffect(() => {
    const guard = { cancelled: false };
    async function load() {
      try {
        const allLogs = await getAllHabitLogs();
        if (guard.cancelled) return;
        const habitMap = new Map(habits.map((h) => [h.id, h]));
        const all: HistoryItem[] = allLogs.flatMap((log) => {
          const habit = habitMap.get(log.habitId);
          if (!habit) return [];
          return [{ ...log, habitLabel: habit.label, habitColor: habit.color }];
        });
        all.sort((a, b) => compareEventDates(b.eventDate, a.eventDate));
        setItems(mergeRelapseRestart(all));
      } catch (e: unknown) {
        logError("ReduceHistoryTab.load", e);
      } finally {
        if (!guard.cancelled) setHistoryLoading(false);
      }
    }
    void load();
    return () => {
      guard.cancelled = true;
    };
  }, [habits]);

  return (
    <Box sx={{ pb: "calc(96px + max(env(safe-area-inset-bottom), 28px))" }}>
      <Box sx={{ px: 2, pt: 2 }}>
        {items.length === 0 && !habitsLoading && !historyLoading && (
          <EmptyState emoji="📅" message={t("history.empty")} />
        )}
        {items.map((item, idx) => (
          <Box key={item.id}>
            <Box sx={{ display: "flex", gap: 2, py: 1.5 }}>
              <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", pt: 0.5 }}>
                <Box
                  sx={{
                    width: 12,
                    height: 12,
                    borderRadius: "50%",
                    bgcolor: EVENT_COLORS[item.eventType],
                    flexShrink: 0,
                  }}
                />
                {idx < items.length - 1 && (
                  <Box sx={{ width: 2, bgcolor: "divider", flex: 1, mt: 0.5, minHeight: 16 }} />
                )}
              </Box>
              <Box sx={{ pb: 1 }}>
                <Typography variant="caption" color="text.secondary">
                  {formatEventDate(item.eventDate, dateLocale, t)}
                </Typography>
                <Typography variant="body2" sx={{ fontWeight: 500, color: item.habitColor }}>
                  {item.habitLabel}
                </Typography>
                <Typography
                  variant="body2"
                  color={item.eventType === "relapse" ? "error" : "primary"}
                >
                  {t(item.displayKey ?? `history.${item.eventType}`)}
                </Typography>
                {item.eventType === "relapse" && (
                  <EntryTagsText kind="trigger" tags={triggers[item.id]} />
                )}
              </Box>
            </Box>
            {idx < items.length - 1 && <Divider sx={{ ml: 5 }} />}
          </Box>
        ))}
      </Box>
    </Box>
  );
}
