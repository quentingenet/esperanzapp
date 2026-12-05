import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import SvgIcon from "@mui/material/SvgIcon";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { useDateLocale } from "@/hooks";
import { EntryTagsText, NotesCalendar } from "@/components/journal";
import { COLORS } from "@/theme/tokens";
import { formatEventDate } from "@/utils/formatEventDate";
import type { TagSelection } from "@/utils/journal";
import { NOTE_PATH } from "@/utils/svgPaths";
import type { HistoryEntry } from "./HabitDetailModal";

const EVENT_COLORS = { start: COLORS.streakBlue, relapse: COLORS.relapseOrange } as const;

interface HabitHistoryTabProps {
  logs: HistoryEntry[];
  // When set, each relapse recorded with its restart gets a delete button.
  onDeleteRelapse?: (entry: HistoryEntry) => void;
  // When set, a notes calendar is shown above the events and each relapse can get triggers.
  journal?: {
    startDate: string;
    notedDates: ReadonlySet<string>;
    relapseTags: Record<string, TagSelection[]>;
    onOpenDay: (date: string) => void;
    onEditRelapse: (entry: HistoryEntry) => void;
  };
}

const TRASH_PATH = "M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z";

export function HabitHistoryTab({ logs, onDeleteRelapse, journal }: HabitHistoryTabProps) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const relapses = logs.filter((l) => l.eventType === "relapse");

  // A relapse day opens its triggers with the day note, like right after recording it; the
  // logs are newest first, so the day's latest relapse wins.
  const openDay = (date: string) => {
    if (!journal) return;
    const relapse = relapses.find((l) => l.eventDate.slice(0, 10) === date);
    if (relapse) journal.onEditRelapse(relapse);
    else journal.onOpenDay(date);
  };

  return (
    <Box>
      {journal && (
        <>
          <NotesCalendar
            notedDates={journal.notedDates}
            relapseDates={new Set(relapses.map((l) => l.eventDate.slice(0, 10)))}
            minDate={journal.startDate}
            onSelectDay={openDay}
          />
          <Divider sx={{ mb: 1 }} />
        </>
      )}
      {logs.length === 0 && (
        <Typography color="text.secondary" sx={{ py: 3, textAlign: "center" }}>
          {t("history.empty")}
        </Typography>
      )}
      {logs.map((log, idx) => (
        <Box key={log.id}>
          <Box sx={{ display: "flex", gap: 2, py: 1.5 }}>
            <Box sx={{ display: "flex", flexDirection: "column", alignItems: "center", pt: 0.5 }}>
              <Box
                sx={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  bgcolor: EVENT_COLORS[log.eventType],
                  flexShrink: 0,
                }}
              />
              {idx < logs.length - 1 && (
                <Box sx={{ width: 2, bgcolor: "divider", flex: 1, mt: 0.5, minHeight: 14 }} />
              )}
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="caption" color="text.secondary">
                {formatEventDate(log.eventDate, dateLocale, t)}
              </Typography>
              <Typography variant="body2" color={log.eventType === "relapse" ? "error" : "primary"}>
                {t(log.displayKey ?? `history.${log.eventType}`)}
              </Typography>
              {journal && log.eventType === "relapse" && (
                <EntryTagsText kind="trigger" tags={journal.relapseTags[log.id]} />
              )}
            </Box>
            {journal && log.eventType === "relapse" && (
              <IconButton
                size="small"
                aria-label={t("journal.editTriggers")}
                onClick={() => {
                  journal.onEditRelapse(log);
                }}
                sx={{ alignSelf: "center", color: "text.secondary" }}
              >
                <SvgIcon fontSize="small">
                  <path d={NOTE_PATH} />
                </SvgIcon>
              </IconButton>
            )}
            {onDeleteRelapse && log.eventType === "relapse" && log.displayKey && (
              <IconButton
                size="small"
                aria-label={t("history.deleteRelapse")}
                onClick={() => {
                  onDeleteRelapse(log);
                }}
                sx={{ alignSelf: "center", color: "text.secondary" }}
              >
                <SvgIcon fontSize="small">
                  <path d={TRASH_PATH} />
                </SvgIcon>
              </IconButton>
            )}
          </Box>
          {idx < logs.length - 1 && <Divider sx={{ ml: 4.5 }} />}
        </Box>
      ))}
    </Box>
  );
}
