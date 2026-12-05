import { useCallback } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { DateCalendar } from "@mui/x-date-pickers/DateCalendar";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { PickerDay } from "@mui/x-date-pickers/PickerDay";
import type { PickerDayProps } from "@mui/x-date-pickers/PickerDay";
import { format, parseISO } from "date-fns";
import { useTranslation } from "react-i18next";
import { useDateLocale } from "@/hooks/useDateLocale";
import { COLORS } from "@/theme/tokens";
import { NoteDot } from "./NoteDot";

const RELAPSE_DAY_SX = { fontWeight: 700, color: COLORS.relapseOrange } as const;

interface NotesCalendarProps {
  notedDates: ReadonlySet<string>;
  // Days with a relapse, shown in bold so the calendar matches the events listed below it.
  relapseDates: ReadonlySet<string>;
  // First selectable day ("YYYY-MM-DD").
  minDate: string;
  onSelectDay: (date: string) => void;
}

// Month calendar of a habit's days: days with a note are marked, tapping a day opens its note.
export function NotesCalendar({
  notedDates,
  relapseDates,
  minDate,
  onSelectDay,
}: NotesCalendarProps) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();

  const NoteDay = useCallback(
    (props: PickerDayProps) => {
      const date = format(props.day, "yyyy-MM-dd");
      const hasNote = notedDates.has(date);
      const isRelapse = relapseDates.has(date);
      const ariaLabel = [
        format(props.day, "PP", { locale: dateLocale }),
        ...(isRelapse ? [t("history.relapse")] : []),
        ...(hasNote ? [t("journal.noteMarker")] : []),
      ].join(", ");
      return (
        <Box sx={{ position: "relative" }}>
          <PickerDay
            {...props}
            aria-label={ariaLabel}
            {...(isRelapse ? { sx: RELAPSE_DAY_SX } : {})}
          />
          {hasNote && <NoteDot />}
        </Box>
      );
    },
    [notedDates, relapseDates, dateLocale, t],
  );

  return (
    <Box>
      <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={dateLocale}>
        <DateCalendar
          value={null}
          disableFuture
          minDate={parseISO(minDate)}
          onChange={(d: Date | null) => {
            if (d) onSelectDay(format(d, "yyyy-MM-dd"));
          }}
          slots={{ day: NoteDay as React.ComponentType<PickerDayProps> }}
          sx={{ width: "100%" }}
        />
      </LocalizationProvider>
      <Box
        sx={{ display: "flex", justifyContent: "center", gap: 2, mt: -1, color: "text.secondary" }}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          <Box
            aria-hidden="true"
            sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: COLORS.successGreen }}
          />
          <Typography variant="caption">{t("journal.noteMarker")}</Typography>
        </Box>
        <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
          <Typography variant="caption" aria-hidden="true" sx={RELAPSE_DAY_SX}>
            12
          </Typography>
          <Typography variant="caption">{t("history.relapse")}</Typography>
        </Box>
      </Box>
      <Typography
        variant="caption"
        color="text.secondary"
        sx={{ display: "block", textAlign: "center", mt: 0.5, mb: 1 }}
      >
        {t("journal.calendarHintRelapse")}
      </Typography>
    </Box>
  );
}
