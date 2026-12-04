import { useEffect, useMemo, useState } from "react";
import { addDays } from "date-fns";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import type { PluginListenerHandle } from "@capacitor/core";
import { toInstant } from "@/utils/dates";
import type { HabitStats } from "@/types";

// setTimeout caps at ~24.8 days; boundaries are at most 24h away anyway.
const MAX_DELAY_MS = 24 * 60 * 60 * 1000;
// Fire slightly after the boundary so the recomputed streak has already ticked over.
const SAFETY_MS = 1000;
// If the boundary is already behind us (stats reload failed, or the repeated hour of the
// DST fall-back), retry slowly instead of reloading every second.
const RETRY_PAST_BOUNDARY_MS = 60_000;

// Next instant at which any running streak gains a day (24h after its start, wall-clock).
export function nextStreakBoundary(
  statsMap: Partial<Record<string, HabitStats>> | null,
): number | null {
  if (!statsMap) return null;
  let next: number | null = null;
  for (const stats of Object.values(statsMap)) {
    if (!stats?.currentStreakStart) continue;
    const at = addDays(toInstant(stats.currentStreakStart), stats.currentStreak + 1).getTime();
    if (next === null || at < next) next = at;
  }
  return next;
}

// Returns a counter that increments whenever streak stats should be recomputed: when the
// next streak day boundary passes while the screen is open, and when the app comes back to
// the foreground. Use it as an effect dependency next to the stats loader.
export function useStreakClock(statsMap: Partial<Record<string, HabitStats>> | null): number {
  const [tick, setTick] = useState(0);
  const next = useMemo(() => nextStreakBoundary(statsMap), [statsMap]);

  useEffect(() => {
    if (next === null) return;
    const remaining = next - Date.now();
    const delay =
      remaining > 0 ? Math.min(remaining + SAFETY_MS, MAX_DELAY_MS) : RETRY_PAST_BOUNDARY_MS;
    const timer = setTimeout(() => {
      setTick((n) => n + 1);
    }, delay);
    return () => {
      clearTimeout(timer);
    };
  }, [next, tick]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let handle: PluginListenerHandle | undefined;
    let disposed = false;
    void App.addListener("appStateChange", ({ isActive }) => {
      if (isActive) setTick((n) => n + 1);
    })
      .then((h) => {
        if (disposed) void h.remove().catch(() => {});
        else handle = h;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      void handle?.remove().catch(() => {});
    };
  }, []);

  return tick;
}
