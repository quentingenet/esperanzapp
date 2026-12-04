import { describe, it, expect } from "vitest";
import de from "@/i18n/locales/de.json";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import frJson from "@/i18n/locales/fr.json";
import itJson from "@/i18n/locales/it.json";
import nl from "@/i18n/locales/nl.json";
import ptBR from "@/i18n/locales/pt-BR.json";
import { format } from "date-fns";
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

  it("falls back to HH:mm when the translated time pattern is broken or missing", () => {
    const ts = toEventTimestamp(new Date(2026, 11, 2, 20, 41));
    const withPattern = (pattern: string) =>
      ((key: string, o?: Record<string, unknown>) =>
        key === "history.timeFormat"
          ? pattern
          : `${String(o?.["date"])} à ${String(o?.["time"])}`) as unknown as TFunction;
    // unescaped letters make date-fns throw
    expect(formatEventDate(ts, fr, withPattern("HH h mm"))).toBe("02/12/2026 à 20:41");
    // missing key: i18next returns the key itself
    expect(formatEventDate(ts, fr, withPattern("history.timeFormat"))).toBe("02/12/2026 à 20:41");
  });

  it("every locale's history.timeFormat renders a time with hours and minutes", () => {
    const locales = { de, en, es, fr: frJson, it: itJson, nl, "pt-BR": ptBR };
    const ts = toEventTimestamp(new Date(2026, 11, 2, 20, 41));
    for (const [file, json] of Object.entries(locales)) {
      const pattern = json.history.timeFormat;
      // the pattern itself must be valid (not rescued by the HH:mm fallback)
      expect(format(new Date(2026, 11, 2, 20, 41), pattern), file).toMatch(/^(20|8)\D+41/);
      const t = ((key: string, o?: Record<string, unknown>) =>
        key === "history.timeFormat" ? pattern : String(o?.["time"])) as unknown as TFunction;
      expect(formatEventDate(ts, fr, t), file).toMatch(/^(20|8)\D+41/);
    }
  });
});
