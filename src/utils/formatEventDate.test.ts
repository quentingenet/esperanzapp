import { describe, it, expect } from "vitest";
import { fr } from "date-fns/locale/fr";
import { enUS } from "date-fns/locale/en-US";
import { formatEventDate } from "./formatEventDate";
import { toEventTimestamp } from "./dates";
import type { TFunction } from "i18next";

const tFrImpl = (key: string, o?: Record<string, unknown>) =>
  key === "history.timeFormat" ? "HH'h'mm" : `${String(o?.["date"])} à ${String(o?.["time"])}`;
const tEnImpl = (key: string, o?: Record<string, unknown>) =>
  key === "history.timeFormat" ? "h:mm a" : `${String(o?.["date"])} at ${String(o?.["time"])}`;

const tFr = tFrImpl as unknown as TFunction;
const tEn = tEnImpl as unknown as TFunction;

describe("formatEventDate", () => {
  it("shows date + hours/minutes (no seconds) for a timestamped event", () => {
    const ts = toEventTimestamp(new Date(2026, 11, 2, 20, 41, 37));
    expect(formatEventDate(ts, fr, tFr)).toBe("02/12/2026 à 20h41");
    expect(formatEventDate(ts, enUS, tEn)).toBe("12/02/2026 at 8:41 PM");
  });

  it("pads single-digit hours", () => {
    const ts = toEventTimestamp(new Date(2026, 11, 2, 7, 5));
    expect(formatEventDate(ts, fr, tFr)).toBe("02/12/2026 à 07h05");
  });

  it("shows only the date for a legacy date-only event (time unknown)", () => {
    expect(formatEventDate("2026-12-02", fr, tFr)).toBe("02/12/2026");
  });
});
