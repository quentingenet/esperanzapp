import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Typography from "@mui/material/Typography";
import { DateCalendar } from "@mui/x-date-pickers/DateCalendar";
import { TimePicker } from "@mui/x-date-pickers/TimePicker";
import { LocalizationProvider } from "@mui/x-date-pickers/LocalizationProvider";
import { AdapterDateFns } from "@mui/x-date-pickers/AdapterDateFns";
import { isSameDay, isValid, parse, startOfDay } from "date-fns";
import { useTranslation } from "react-i18next";
import { useDateLocale } from "@/hooks";
import { useBackButtonClose } from "@/hooks/useBackButtonClose";
import { toEventTimestamp, toInstant } from "@/utils/dates";
import type { RelapseDialogProps } from "@/types";

function getMessageKey(days: number): string {
  if (days === 0) return "relapse.messages.day0";
  if (days < 7) return "relapse.messages.before7days";
  if (days <= 30) return "relapse.messages.between7and30days";
  return "relapse.messages.after30days";
}

export function RelapseDialog({
  open,
  habit,
  stats,
  userName,
  firstStartAt,
  onConfirm,
  onCancel,
}: RelapseDialogProps) {
  const { t } = useTranslation();
  const dateLocale = useDateLocale();
  const [today, setToday] = useState<Date>(() => startOfDay(new Date()));
  const [selectedDate, setSelectedDate] = useState<Date>(() => startOfDay(new Date()));
  // null = not touched by the user: "now" (today's relapse then keeps its exact seconds).
  const [time, setTime] = useState<Date | null>(null);
  // Current instant for rendering (default time, future check), refreshed while open.
  const [now, setNow] = useState<Date>(() => new Date());
  const messageKey = getMessageKey(stats.currentStreak);

  useEffect(() => {
    const now = new Date();
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const ms = tomorrow.getTime() - now.getTime() + 500;
    const timer = setTimeout(() => {
      const newToday = startOfDay(new Date());
      setSelectedDate((d) => (startOfDay(d).getTime() === today.getTime() ? newToday : d));
      setToday(newToday);
    }, ms);
    return () => clearTimeout(timer);
  }, [today]);

  useEffect(() => {
    if (!open) return;
    const tick = () => {
      setNow(new Date());
    };
    const first = setTimeout(tick, 0);
    const interval = setInterval(tick, 15_000);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [open]);

  // The dialog stays mounted while closed: each opening starts again from "now".
  const close = (then: () => void) => {
    setTime(null);
    then();
  };
  useBackButtonClose(open, () => {
    close(onCancel);
  });
  const habitStart = startOfDay(parse(habit.startDate, "yyyy-MM-dd", new Date()));
  const rawMessage = t(messageKey, { name: userName, days: stats.currentStreak });
  const displayMessage = userName.trim()
    ? rawMessage
    : rawMessage.replace(/^,\s*/, "").replace(/^(.)/, (c) => c.toUpperCase());

  const isToday = selectedDate.getTime() === today.getTime();
  // A relapse can be placed anywhere in the past, including before more recent relapses (the
  // stats re-order events by instant), but never before the habit's very first start (it would
  // sort before it and be ignored) nor in the future.
  const firstStart = toInstant(firstStartAt ?? habit.startDate);
  const minTime = isSameDay(firstStart, selectedDate) ? firstStart : undefined;

  const chosenInstant = (at: Date): Date | null => {
    if (time === null && isToday) return at;
    const hm = time ?? at;
    if (!isValid(hm)) return null;
    const d = new Date(selectedDate);
    d.setHours(hm.getHours(), hm.getMinutes(), 0, 0);
    return d;
  };
  // Strictly after the first start: at the same instant EVENT_ORDER sorts the relapse before
  // the start, so it would be ignored by the stats.
  const isAllowed = (d: Date | null, at: Date): d is Date =>
    d !== null && d <= at && d.getTime() > firstStart.getTime();
  const canConfirm = isAllowed(chosenInstant(now), now);

  const handleConfirm = () => {
    const at = new Date();
    const d = chosenInstant(at);
    if (isAllowed(d, at)) {
      close(() => {
        onConfirm(toEventTimestamp(d));
      });
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        close(onCancel);
      }}
      fullWidth
      maxWidth="xs"
      slotProps={{ backdrop: { sx: { backdropFilter: "blur(4px)" } } }}
    >
      <DialogTitle sx={{ fontWeight: 700 }}>{t("relapse.confirmTitle")}</DialogTitle>
      <DialogContent sx={{ pb: 0 }}>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          {t("relapse.confirmBody")}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.5 }}>
          {t("relapse.dateLabel")}
        </Typography>

        <LocalizationProvider dateAdapter={AdapterDateFns} adapterLocale={dateLocale}>
          <DateCalendar
            value={selectedDate}
            onChange={(d) => {
              if (d) setSelectedDate(startOfDay(d));
            }}
            maxDate={today}
            shouldDisableDate={(day) => {
              const d = startOfDay(day);
              return d > today || d < habitStart;
            }}
            sx={{ width: "100%", mx: "auto" }}
          />
          <TimePicker
            value={time ?? now}
            onChange={(v) => {
              // A cleared field must block confirmation, not silently fall back to "now".
              setTime(v ?? new Date(NaN));
              // refresh "now" so picking the current minute is not refused by a stale clock
              setNow(new Date());
            }}
            {...(minTime ? { minTime } : {})}
            {...(isToday ? { maxTime: now } : {})}
            label={t("relapse.timeLabel")}
            sx={{ width: "100%", mt: 1 }}
          />
        </LocalizationProvider>
        <Typography variant="body2" sx={{ fontStyle: "italic", mt: 0.5 }}>
          {displayMessage}
        </Typography>
      </DialogContent>
      <DialogActions sx={{ flexDirection: "column", gap: 1, px: 3, pb: 3, pt: 2 }}>
        <Button
          fullWidth
          variant="contained"
          autoFocus
          onClick={() => {
            close(onCancel);
          }}
          aria-label={t("relapse.cancelButton")}
          sx={{ minHeight: 48, borderRadius: 2 }}
        >
          {t("relapse.cancelButton")}
        </Button>
        <Button
          fullWidth
          variant="outlined"
          color="warning"
          onClick={handleConfirm}
          disabled={!canConfirm}
          aria-label={t("relapse.confirmButton")}
          sx={{ minHeight: 44 }}
        >
          {t("relapse.confirmButton")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
