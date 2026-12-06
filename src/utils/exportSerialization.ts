import type {
  EventType,
  Frequency,
  TreatmentStatus,
  Habit,
  HabitLog,
  Treatment,
  TreatmentLog,
  PositiveHabit,
  PositiveHabitLog,
  JournalData,
} from "@/types";
import { isEventTimestamp } from "./dates";
import { isDate, isISODateTime, isPosIntStr } from "./validators";
import { POSITIVE_GRADES } from "./positiveGrades";
import { legacyThresholdFromTakenCount } from "./positiveStreak";
import {
  emptyJournal,
  journalCSVSections,
  parseJournalCSV,
  parseJournalJSON,
} from "./journalSerialization";

const EVENT_TYPES: readonly EventType[] = ["start", "relapse"];
const FREQUENCIES: readonly Frequency[] = ["daily", "weekly", "monthly"];
const TREATMENT_STATUSES: readonly TreatmentStatus[] = ["taken", "missed", "pending"];

export function isEventType(v: string): v is EventType {
  return (EVENT_TYPES as readonly string[]).includes(v);
}
export function isFrequency(v: string): v is Frequency {
  return (FREQUENCIES as readonly string[]).includes(v);
}
export function isTreatmentStatus(v: string): v is TreatmentStatus {
  return (TREATMENT_STATUSES as readonly string[]).includes(v);
}

// "2" adds the journal (day notes, custom words, relapse triggers, motivations). Version "1"
// files are still imported: their journal is simply empty.
export const EXPORT_VERSION = "2" as const;
const SUPPORTED_EXPORT_VERSIONS: readonly unknown[] = ["1", EXPORT_VERSION];

export class UnsupportedExportVersionError extends Error {
  constructor() {
    super("Unsupported export version");
    this.name = "UnsupportedExportVersionError";
  }
}

const TIME_RE = /^\d{2}:\d{2}$/;

function isStr(v: unknown): v is string {
  return typeof v === "string" && v.length > 0;
}
function isTime(v: unknown): v is string {
  if (typeof v !== "string" || !TIME_RE.test(v)) return false;
  const [h, min] = v.split(":").map(Number) as [number, number];
  return h >= 0 && h <= 23 && min >= 0 && min <= 59;
}

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
function isHexColor(v: unknown): v is string {
  return typeof v === "string" && HEX_COLOR_RE.test(v);
}

// isCustom is absent in exports made before the rename feature — those habits are treated
// as custom (renamable) so pre-existing exports don't retroactively lock anything.
function readIsCustom(v: unknown, context: string): boolean {
  if (v === undefined) return true;
  if (typeof v !== "boolean") throw new Error(`${context}: isCustom must be boolean`);
  return v;
}

function validateHabit(v: unknown): Habit {
  if (typeof v !== "object" || v === null) throw new Error("habits: not an object");
  const h = v as Record<string, unknown>;
  const id = h["id"];
  const label = h["label"];
  const icon = h["icon"];
  const color = h["color"];
  const bgColor = h["bgColor"];
  const startDate = h["startDate"];
  const createdAt = h["createdAt"];
  if (!isPosIntStr(id)) throw new Error("habits: id must be a positive integer string");
  if (!isStr(label)) throw new Error("habits: label must be a non-empty string");
  if (!isStr(icon)) throw new Error("habits: icon must be a non-empty string");
  if (!isHexColor(color)) throw new Error("habits: color must be a hex color");
  if (!isHexColor(bgColor)) throw new Error("habits: bgColor must be a hex color");
  if (!isDate(startDate)) throw new Error("habits: startDate must be YYYY-MM-DD");
  if (!isISODateTime(createdAt)) throw new Error("habits: createdAt must be a valid date-time");
  const isCustom = readIsCustom(h["isCustom"], "habits");
  return { id, label, icon, color, bgColor, startDate, createdAt, isCustom };
}

function validateHabitLog(v: unknown): HabitLog {
  if (typeof v !== "object" || v === null) throw new Error("habitLogs: not an object");
  const l = v as Record<string, unknown>;
  const id = l["id"];
  const habitId = l["habitId"];
  const eventType = l["eventType"];
  const eventDate = l["eventDate"];
  if (!isPosIntStr(id)) throw new Error("habitLogs: id must be a positive integer string");
  if (!isPosIntStr(habitId))
    throw new Error("habitLogs: habitId must be a positive integer string");
  if (!isStr(eventType) || !isEventType(eventType))
    throw new Error(`habitLogs: invalid eventType "${String(eventType)}"`);
  if (!isDate(eventDate)) throw new Error("habitLogs: eventDate must be YYYY-MM-DD");
  return { id, habitId, eventType, eventDate: withEventAt(eventDate, l["eventAt"]) };
}

// Habit logs may carry an exact time (v1.3.0+). On the wire, eventDate always stays a bare
// YYYY-MM-DD and the full timestamp travels in an extra, optional field ("eventAt" in JSON,
// a trailing HABIT_LOG_TIMES section in CSV). Older app versions ignore unknown JSON fields
// and unknown CSV sections, so files exported by this version still import there (the time
// of day is simply dropped), and legacy-only exports stay byte-identical. EXPORT_VERSION is
// therefore unchanged.
function withEventAt(eventDate: string, eventAt: unknown): string {
  if (eventAt === undefined) return eventDate;
  if (!isEventTimestamp(eventAt) || eventAt.slice(0, 10) !== eventDate)
    throw new Error("habitLogs: eventAt must be a timestamp on the same day as eventDate");
  return eventAt;
}

type WireHabitLog = HabitLog & { eventAt?: string };

function toWireHabitLog(l: HabitLog): WireHabitLog {
  const date = l.eventDate.slice(0, 10);
  return date === l.eventDate ? l : { ...l, eventDate: date, eventAt: l.eventDate };
}

function validateTreatment(v: unknown): Treatment {
  if (typeof v !== "object" || v === null) throw new Error("treatments: not an object");
  const t = v as Record<string, unknown>;
  const id = t["id"];
  const label = t["label"];
  const frequency = t["frequency"];
  const reminderTime = t["reminderTime"];
  const reminderEnabled = t["reminderEnabled"];
  const reminderDay = t["reminderDay"];
  const createdAt = t["createdAt"];
  if (!isPosIntStr(id)) throw new Error("treatments: id must be a positive integer string");
  if (!isStr(label)) throw new Error("treatments: label must be a non-empty string");
  if (!isStr(frequency) || !isFrequency(frequency))
    throw new Error(`treatments: invalid frequency "${String(frequency)}"`);
  if (!isTime(reminderTime)) throw new Error("treatments: invalid reminderTime");
  if (typeof reminderEnabled !== "boolean")
    throw new Error("treatments: reminderEnabled must be boolean");
  if (!isISODateTime(createdAt)) throw new Error("treatments: createdAt must be a valid date-time");
  let day: number | null;
  if (reminderDay === null) {
    day = null;
  } else if (typeof reminderDay === "number" && Number.isInteger(reminderDay)) {
    day = reminderDay;
  } else {
    throw new Error("treatments: reminderDay must be an integer or null");
  }
  if (frequency === "daily") {
    if (day !== null) throw new Error("treatments: daily frequency must have null reminderDay");
  } else if (frequency === "weekly") {
    if (day === null || day < 0 || day > 6)
      throw new Error("treatments: weekly frequency must have reminderDay 0-6");
  } else {
    if (day === null || (day !== 0 && (day < 1 || day > 28)))
      throw new Error("treatments: monthly frequency must have reminderDay 0 or 1-28");
  }
  return { id, label, frequency, reminderTime, reminderEnabled, reminderDay: day, createdAt };
}

function validateTreatmentLog(v: unknown): TreatmentLog {
  if (typeof v !== "object" || v === null) throw new Error("treatmentLogs: not an object");
  const l = v as Record<string, unknown>;
  const id = l["id"];
  const treatmentId = l["treatmentId"];
  const scheduledAt = l["scheduledAt"];
  const status = l["status"];
  if (!isPosIntStr(id)) throw new Error("treatmentLogs: id must be a positive integer string");
  if (!isPosIntStr(treatmentId))
    throw new Error("treatmentLogs: treatmentId must be a positive integer string");
  if (!isStr(status) || !isTreatmentStatus(status))
    throw new Error(`treatmentLogs: invalid status "${String(status)}"`);
  if (!isDate(scheduledAt)) throw new Error("treatmentLogs: scheduledAt must be YYYY-MM-DD");
  return { id, treatmentId, scheduledAt, status };
}

// Combines Habit's visual-identity validation (icon/color/bgColor) with Treatment's
// frequency/reminder validation — PositiveHabit is a hybrid of the two entities.
function validatePositiveHabit(v: unknown): PositiveHabit {
  if (typeof v !== "object" || v === null) throw new Error("positiveHabits: not an object");
  const h = v as Record<string, unknown>;
  const id = h["id"];
  const label = h["label"];
  const icon = h["icon"];
  const color = h["color"];
  const bgColor = h["bgColor"];
  const frequency = h["frequency"];
  const reminderTime = h["reminderTime"];
  const reminderEnabled = h["reminderEnabled"];
  const reminderDay = h["reminderDay"];
  const createdAt = h["createdAt"];
  if (!isPosIntStr(id)) throw new Error("positiveHabits: id must be a positive integer string");
  if (!isStr(label)) throw new Error("positiveHabits: label must be a non-empty string");
  if (!isStr(icon)) throw new Error("positiveHabits: icon must be a non-empty string");
  if (!isHexColor(color)) throw new Error("positiveHabits: color must be a hex color");
  if (!isHexColor(bgColor)) throw new Error("positiveHabits: bgColor must be a hex color");
  if (!isStr(frequency) || !isFrequency(frequency))
    throw new Error(`positiveHabits: invalid frequency "${String(frequency)}"`);
  if (!isTime(reminderTime)) throw new Error("positiveHabits: invalid reminderTime");
  if (typeof reminderEnabled !== "boolean")
    throw new Error("positiveHabits: reminderEnabled must be boolean");
  if (!isISODateTime(createdAt))
    throw new Error("positiveHabits: createdAt must be a valid date-time");
  let day: number | null;
  if (reminderDay === null) {
    day = null;
  } else if (typeof reminderDay === "number" && Number.isInteger(reminderDay)) {
    day = reminderDay;
  } else {
    throw new Error("positiveHabits: reminderDay must be an integer or null");
  }
  if (frequency === "daily") {
    if (day !== null) throw new Error("positiveHabits: daily frequency must have null reminderDay");
  } else if (frequency === "weekly") {
    if (day === null || day < 0 || day > 6)
      throw new Error("positiveHabits: weekly frequency must have reminderDay 0-6");
  } else {
    if (day === null || (day !== 0 && (day < 1 || day > 28)))
      throw new Error("positiveHabits: monthly frequency must have reminderDay 0 or 1-28");
  }
  const isCustom = readIsCustom(h["isCustom"], "positiveHabits");
  const legacy = h["legacyUnlockedThreshold"];
  return {
    id,
    label,
    icon,
    color,
    bgColor,
    frequency,
    reminderTime,
    reminderEnabled,
    reminderDay: day,
    createdAt,
    isCustom,
    ...(legacy !== undefined && {
      legacyUnlockedThreshold: readLegacyThreshold(legacy, "positiveHabits"),
    }),
  };
}

// Positive-habit milestones count consecutive successes since v1.5.3; before, they counted
// cumulative completions. legacyUnlockedThreshold freezes the level reached under the old
// rules so no badge is ever lost. Exports made before v1.5.3 lack it (JSON field / CSV
// section): they come from the cumulative era, so it is rebuilt from their taken counts.
function readLegacyThreshold(v: unknown, context: string): number {
  if (v !== 0 && !POSITIVE_GRADES.some((g) => g.threshold === v))
    throw new Error(`${context}: legacyUnlockedThreshold must be 0 or a milestone threshold`);
  return v as number;
}

function resolveLegacyThresholds(
  positiveHabits: PositiveHabit[],
  positiveHabitLogs: PositiveHabitLog[],
): PositiveHabit[] {
  if (positiveHabits.every((h) => h.legacyUnlockedThreshold !== undefined)) return positiveHabits;
  const takenCounts = new Map<string, number>();
  for (const l of positiveHabitLogs) {
    if (l.status === "taken")
      takenCounts.set(l.positiveHabitId, (takenCounts.get(l.positiveHabitId) ?? 0) + 1);
  }
  return positiveHabits.map((h) =>
    h.legacyUnlockedThreshold !== undefined
      ? h
      : {
          ...h,
          legacyUnlockedThreshold: legacyThresholdFromTakenCount(takenCounts.get(h.id) ?? 0),
        },
  );
}

function validatePositiveHabitLog(v: unknown): PositiveHabitLog {
  if (typeof v !== "object" || v === null) throw new Error("positiveHabitLogs: not an object");
  const l = v as Record<string, unknown>;
  const id = l["id"];
  const positiveHabitId = l["positiveHabitId"];
  const scheduledAt = l["scheduledAt"];
  const status = l["status"];
  if (!isPosIntStr(id)) throw new Error("positiveHabitLogs: id must be a positive integer string");
  if (!isPosIntStr(positiveHabitId))
    throw new Error("positiveHabitLogs: positiveHabitId must be a positive integer string");
  if (!isStr(status) || !isTreatmentStatus(status))
    throw new Error(`positiveHabitLogs: invalid status "${String(status)}"`);
  if (!isDate(scheduledAt)) throw new Error("positiveHabitLogs: scheduledAt must be YYYY-MM-DD");
  return { id, positiveHabitId, scheduledAt, status };
}

export type ExportPayload = JournalData & {
  version: typeof EXPORT_VERSION;
  exportedAt: string | null;
  habits: Habit[];
  habitLogs: HabitLog[];
  treatments: Treatment[];
  treatmentLogs: TreatmentLog[];
  positiveHabits: PositiveHabit[];
  positiveHabitLogs: PositiveHabitLog[];
};

// positiveHabits/positiveHabitLogs default to [] so every existing call site (tests included)
// that predates the "faire plus" feature keeps working unchanged and produces an equivalent
// payload — this field is purely additive to the export format.
export function buildExportPayload(
  habits: Habit[],
  habitLogs: HabitLog[],
  treatments: Treatment[],
  treatmentLogs: TreatmentLog[],
  exportedAt: string | null,
  positiveHabits: PositiveHabit[] = [],
  positiveHabitLogs: PositiveHabitLog[] = [],
  journal: JournalData = emptyJournal(),
): ExportPayload {
  return {
    version: EXPORT_VERSION,
    exportedAt,
    habits,
    habitLogs,
    treatments,
    treatmentLogs,
    positiveHabits,
    positiveHabitLogs,
    ...journal,
  };
}

export function serializeExportPayload(payload: ExportPayload): string {
  return JSON.stringify({ ...payload, habitLogs: payload.habitLogs.map(toWireHabitLog) }, null, 2);
}

export function parseExportPayload(raw: string): ExportPayload {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("Unsupported or invalid export format");
  }
  const p = parsed as Record<string, unknown>;
  if (!SUPPORTED_EXPORT_VERSIONS.includes(p["version"])) {
    if (typeof p["version"] === "string") throw new UnsupportedExportVersionError();
    throw new Error("Unsupported or invalid export format");
  }
  if (
    !Array.isArray(p["habits"]) ||
    !Array.isArray(p["habitLogs"]) ||
    !Array.isArray(p["treatments"]) ||
    !Array.isArray(p["treatmentLogs"])
  ) {
    throw new Error("Unsupported or invalid export format");
  }
  const rawExportedAt = p["exportedAt"];
  if (typeof rawExportedAt === "string" && rawExportedAt !== "" && !isISODateTime(rawExportedAt)) {
    throw new Error("exportedAt must be a valid ISO date-time");
  }
  // positiveHabits/positiveHabitLogs are absent in exports made before the "faire plus"
  // feature — treated as empty arrays so old export files keep importing correctly.
  const rawPositiveHabits = p["positiveHabits"];
  if (rawPositiveHabits !== undefined && !Array.isArray(rawPositiveHabits)) {
    throw new Error("Unsupported or invalid export format");
  }
  const rawPositiveHabitLogs = p["positiveHabitLogs"];
  if (rawPositiveHabitLogs !== undefined && !Array.isArray(rawPositiveHabitLogs)) {
    throw new Error("Unsupported or invalid export format");
  }
  const positiveHabitLogs = Array.isArray(rawPositiveHabitLogs)
    ? rawPositiveHabitLogs.map((v) => validatePositiveHabitLog(v))
    : [];
  return {
    version: EXPORT_VERSION,
    exportedAt: typeof rawExportedAt === "string" && rawExportedAt !== "" ? rawExportedAt : null,
    habits: (p["habits"] as unknown[]).map((v) => validateHabit(v)),
    habitLogs: (p["habitLogs"] as unknown[]).map((v) => validateHabitLog(v)),
    treatments: (p["treatments"] as unknown[]).map((v) => validateTreatment(v)),
    treatmentLogs: (p["treatmentLogs"] as unknown[]).map((v) => validateTreatmentLog(v)),
    positiveHabits: resolveLegacyThresholds(
      Array.isArray(rawPositiveHabits)
        ? rawPositiveHabits.map((v) => validatePositiveHabit(v))
        : [],
      positiveHabitLogs,
    ),
    positiveHabitLogs,
    ...parseJournalJSON(p),
  };
}

export function payloadToCSV(payload: ExportPayload): string {
  const escape = (v: string): string =>
    v.includes(",") || v.includes('"') || v.includes("\n") || v.includes("\r")
      ? `"${v.replace(/"/g, '""')}"`
      : v;

  const row = (values: string[]): string => values.map(escape).join(",");

  const sections: string[] = [];

  sections.push(
    "HABITS",
    row(["id", "label", "icon", "color", "bgColor", "startDate", "createdAt", "isCustom"]),
    ...payload.habits.map((h) =>
      row([
        h.id,
        h.label,
        h.icon,
        h.color,
        h.bgColor,
        h.startDate,
        h.createdAt,
        h.isCustom === false ? "0" : "1",
      ]),
    ),
  );

  sections.push(
    "",
    "HABIT_LOGS",
    row(["id", "habitId", "eventType", "eventDate"]),
    ...payload.habitLogs.map((l) => row([l.id, l.habitId, l.eventType, l.eventDate.slice(0, 10)])),
  );

  sections.push(
    "",
    "TREATMENTS",
    row([
      "id",
      "label",
      "frequency",
      "reminderTime",
      "reminderEnabled",
      "reminderDay",
      "createdAt",
    ]),
    ...payload.treatments.map((t) =>
      row([
        t.id,
        t.label,
        t.frequency,
        t.reminderTime,
        t.reminderEnabled ? "1" : "0",
        t.reminderDay !== null ? String(t.reminderDay) : "",
        t.createdAt,
      ]),
    ),
  );

  sections.push(
    "",
    "TREATMENT_LOGS",
    row(["id", "treatmentId", "scheduledAt", "status"]),
    ...payload.treatmentLogs.map((l) => row([l.id, l.treatmentId, l.scheduledAt, l.status])),
  );

  sections.push(
    "",
    "POSITIVE_HABITS",
    row([
      "id",
      "label",
      "icon",
      "color",
      "bgColor",
      "frequency",
      "reminderTime",
      "reminderEnabled",
      "reminderDay",
      "createdAt",
      "isCustom",
    ]),
    ...payload.positiveHabits.map((h) =>
      row([
        h.id,
        h.label,
        h.icon,
        h.color,
        h.bgColor,
        h.frequency,
        h.reminderTime,
        h.reminderEnabled ? "1" : "0",
        h.reminderDay !== null ? String(h.reminderDay) : "",
        h.createdAt,
        h.isCustom === false ? "0" : "1",
      ]),
    ),
  );

  sections.push(
    "",
    "POSITIVE_HABIT_LOGS",
    row(["id", "positiveHabitId", "scheduledAt", "status"]),
    ...payload.positiveHabitLogs.map((l) =>
      row([l.id, l.positiveHabitId, l.scheduledAt, l.status]),
    ),
  );

  // Separate section (not a POSITIVE_HABITS column) so older app versions, which ignore
  // unknown sections, still import this file. Always written when there are positive habits:
  // its absence is how an import recognizes a pre-v1.5.3 file (see readLegacyThreshold).
  if (payload.positiveHabits.length > 0) {
    sections.push(
      "",
      "POSITIVE_HABIT_LEGACY_GRADES",
      row([...POSITIVE_HABIT_LEGACY_GRADE_COLS]),
      ...payload.positiveHabits.map((h) => row([h.id, String(h.legacyUnlockedThreshold ?? 0)])),
    );
  }

  // Last section on purpose, and only when needed: see withEventAt.
  const timed = payload.habitLogs.filter((l) => l.eventDate.length > 10);
  if (timed.length > 0) {
    sections.push(
      "",
      "HABIT_LOG_TIMES",
      row([...HABIT_LOG_TIME_COLS]),
      ...timed.map((l) => row([l.id, l.eventDate])),
    );
  }

  sections.push(...journalCSVSections(payload, row));

  return sections.join("\n");
}

const HABIT_COLS_LEGACY = [
  "id",
  "label",
  "icon",
  "color",
  "bgColor",
  "startDate",
  "createdAt",
] as const;
const HABIT_COLS = [...HABIT_COLS_LEGACY, "isCustom"] as const;
const HABIT_LOG_COLS = ["id", "habitId", "eventType", "eventDate"] as const;
const HABIT_LOG_TIME_COLS = ["id", "eventAt"] as const;
const TREATMENT_COLS = [
  "id",
  "label",
  "frequency",
  "reminderTime",
  "reminderEnabled",
  "reminderDay",
  "createdAt",
] as const;
const TREATMENT_LOG_COLS = ["id", "treatmentId", "scheduledAt", "status"] as const;
const POSITIVE_HABIT_COLS_LEGACY = [
  "id",
  "label",
  "icon",
  "color",
  "bgColor",
  "frequency",
  "reminderTime",
  "reminderEnabled",
  "reminderDay",
  "createdAt",
] as const;
const POSITIVE_HABIT_COLS = [...POSITIVE_HABIT_COLS_LEGACY, "isCustom"] as const;
const POSITIVE_HABIT_LOG_COLS = ["id", "positiveHabitId", "scheduledAt", "status"] as const;
const POSITIVE_HABIT_LEGACY_GRADE_COLS = ["positiveHabitId", "legacyUnlockedThreshold"] as const;

// Character-by-character CSV tokenizer that correctly handles quoted fields containing
// embedded newlines, double-quote escapes (""), and carriage-return/newline line endings.
// Each element of the returned array is one logical row (itself an array of field strings).
function tokenizeCSV(raw: string): string[][] {
  const result: string[][] = [];
  let row: string[] = [];
  let field = "";
  let i = 0;

  while (i < raw.length) {
    const ch = raw[i] ?? "";
    if (ch === '"') {
      i++;
      let closed = false;
      while (i < raw.length) {
        if (raw[i] === '"') {
          if (raw[i + 1] === '"') {
            field += '"';
            i += 2;
          } else {
            i++;
            closed = true;
            break;
          }
        } else {
          field += raw[i++] ?? "";
        }
      }
      if (!closed) throw new Error("Unterminated quoted field in CSV");
    } else if (ch === ",") {
      row.push(field);
      field = "";
      i++;
    } else if (ch === "\r") {
      row.push(field);
      field = "";
      result.push(row);
      row = [];
      i++;
      if (raw[i] === "\n") i++;
    } else if (ch === "\n") {
      row.push(field);
      field = "";
      result.push(row);
      row = [];
      i++;
    } else {
      field += ch;
      i++;
    }
  }

  if (field || row.length > 0) {
    row.push(field);
    result.push(row);
  }

  return result;
}

export function parseCSVPayload(raw: string): ExportPayload {
  const rows = tokenizeCSV(raw);

  const hasContent = rows.some((r) => r.some((f) => f.length > 0));
  if (!hasContent) throw new Error("Empty CSV file");

  const ALL_SECTIONS = ["HABITS", "HABIT_LOGS", "TREATMENTS", "TREATMENT_LOGS"] as const;

  function isSectionHeader(r: string[]): r is [string] {
    return r.length === 1 && r[0] !== "";
  }

  const sectionNames = new Set(rows.filter(isSectionHeader).map((r) => r[0]));
  const missingSections = ALL_SECTIONS.filter((h) => !sectionNames.has(h));
  if (missingSections.length === ALL_SECTIONS.length) {
    throw new Error("Unsupported or invalid CSV format");
  }
  if (missingSections.length > 0) {
    throw new Error(`CSV missing required section(s): ${missingSections.join(", ")}`);
  }

  // legacyCols supports CSV files exported before the isCustom column existed: a match
  // against legacyCols is accepted and each row is padded with "1" (custom/true) so the
  // downstream row destructuring always sees the current column shape.
  function parseSection(
    header: string,
    expectedCols: readonly string[],
    legacyCols?: readonly string[],
  ): string[][] {
    const start = rows.findIndex((r) => r.length === 1 && r[0] === header);
    if (start === -1) return [];
    const colRow = rows[start + 1];
    if (!colRow) throw new Error(`CSV section ${header}: missing column header row`);
    const isLegacy = legacyCols !== undefined && colRow.join(",") === legacyCols.join(",");
    if (colRow.join(",") !== expectedCols.join(",") && !isLegacy) {
      const expectedDesc = legacyCols
        ? `"${expectedCols.join(",")}" or "${legacyCols.join(",")}"`
        : `"${expectedCols.join(",")}"`;
      throw new Error(
        `CSV section ${header}: expected columns ${expectedDesc}, got "${colRow.join(",")}"`,
      );
    }
    const data: string[][] = [];
    for (let i = start + 2; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length <= 1) break; // empty row or next section header
      if (r.length !== colRow.length)
        throw new Error(`CSV malformed row in ${header}: column count mismatch`);
      data.push(isLegacy ? [...r, "1"] : r);
    }
    return data;
  }

  const habitRows = parseSection("HABITS", HABIT_COLS, HABIT_COLS_LEGACY);
  const logRows = parseSection("HABIT_LOGS", HABIT_LOG_COLS);
  const treatmentRows = parseSection("TREATMENTS", TREATMENT_COLS);
  const treatmentLogRows = parseSection("TREATMENT_LOGS", TREATMENT_LOG_COLS);
  // Absent in CSVs exported before the "faire plus" feature — parseSection returns []
  // when the section header itself is missing, so old CSV files keep importing correctly.
  const positiveHabitRows = parseSection(
    "POSITIVE_HABITS",
    POSITIVE_HABIT_COLS,
    POSITIVE_HABIT_COLS_LEGACY,
  );
  const positiveHabitLogRows = parseSection("POSITIVE_HABIT_LOGS", POSITIVE_HABIT_LOG_COLS);
  // Absent in CSVs exported before v1.5.3 (or without positive habits).
  const hasLegacyGradeSection = rows.some(
    (r) => r.length === 1 && r[0] === "POSITIVE_HABIT_LEGACY_GRADES",
  );
  const legacyGradeRows = parseSection(
    "POSITIVE_HABIT_LEGACY_GRADES",
    POSITIVE_HABIT_LEGACY_GRADE_COLS,
  );
  // Absent in CSVs exported before v1.3.0 or without any timestamped habit log.
  const habitLogTimeRows = parseSection("HABIT_LOG_TIMES", HABIT_LOG_TIME_COLS);

  function readIsCustomCSV(v: string, context: string): boolean {
    if (v !== "0" && v !== "1")
      throw new Error(`${context}: isCustom must be "0" or "1", got "${v}"`);
    return v === "1";
  }

  const habits: Habit[] = habitRows.map(
    ([id, label, icon, color, bgColor, startDate, createdAt, isCustomStr]) => {
      if (!isPosIntStr(id)) throw new Error("habits: id must be a positive integer string");
      if (!isStr(label)) throw new Error("habits: label must be a non-empty string");
      if (!isStr(icon)) throw new Error("habits: icon must be a non-empty string");
      if (!isHexColor(color)) throw new Error("habits: color must be a hex color");
      if (!isHexColor(bgColor)) throw new Error("habits: bgColor must be a hex color");
      if (!isDate(startDate)) throw new Error("habits: startDate must be YYYY-MM-DD");
      if (!isISODateTime(createdAt)) throw new Error("habits: createdAt must be a valid date-time");
      const isCustom = readIsCustomCSV(isCustomStr ?? "", "habits");
      return { id, label, icon, color, bgColor, startDate, createdAt, isCustom };
    },
  );

  const habitLogs: HabitLog[] = logRows.map(([id, habitId, eventType, eventDate]) => {
    if (!isPosIntStr(id)) throw new Error("habitLogs: id must be a positive integer string");
    if (!isPosIntStr(habitId))
      throw new Error("habitLogs: habitId must be a positive integer string");
    if (!isStr(eventType)) throw new Error("habitLogs: eventType must be a string");
    if (!isEventType(eventType)) throw new Error(`habitLogs: invalid eventType "${eventType}"`);
    if (!isDate(eventDate)) throw new Error("habitLogs: eventDate must be YYYY-MM-DD");
    return { id, habitId, eventType, eventDate };
  });

  const habitLogById = new Map(habitLogs.map((l) => [l.id, l]));
  const timedIds = new Set<string>();
  for (const [id, eventAt] of habitLogTimeRows) {
    const target = id !== undefined ? habitLogById.get(id) : undefined;
    if (!target || timedIds.has(target.id))
      throw new Error("habitLogTimes: id must reference a habit log exactly once");
    timedIds.add(target.id);
    target.eventDate = withEventAt(target.eventDate, eventAt);
  }

  const treatments: Treatment[] = treatmentRows.map(
    ([id, label, frequency, reminderTime, reminderEnabledStr, reminderDayStr, createdAt]) => {
      if (!isPosIntStr(id)) throw new Error("treatments: id must be a positive integer string");
      if (!isStr(label)) throw new Error("treatments: label must be a non-empty string");
      if (!isStr(frequency)) throw new Error("treatments: frequency must be a string");
      if (!isFrequency(frequency)) throw new Error(`treatments: invalid frequency "${frequency}"`);
      if (!isTime(reminderTime)) throw new Error("treatments: invalid reminderTime");
      if (!isISODateTime(createdAt))
        throw new Error("treatments: createdAt must be a valid date-time");
      const reminderDay = reminderDayStr !== "" ? Number(reminderDayStr) : null;
      if (
        reminderDay !== null &&
        (!Number.isInteger(reminderDay) || reminderDay < 0 || reminderDay > 28)
      )
        throw new Error("treatments: invalid reminderDay");
      if (frequency === "daily") {
        if (reminderDay !== null)
          throw new Error("treatments: daily frequency must have null reminderDay");
      } else if (frequency === "weekly") {
        if (reminderDay === null || reminderDay < 0 || reminderDay > 6)
          throw new Error("treatments: weekly frequency must have reminderDay 0-6");
      } else {
        if (reminderDay === null || (reminderDay !== 0 && (reminderDay < 1 || reminderDay > 28)))
          throw new Error("treatments: monthly frequency must have reminderDay 0 or 1-28");
      }
      if (reminderEnabledStr !== "0" && reminderEnabledStr !== "1")
        throw new Error(
          `treatments: reminderEnabled must be "0" or "1", got "${reminderEnabledStr ?? ""}"`,
        );
      return {
        id,
        label,
        frequency,
        reminderTime,
        reminderEnabled: reminderEnabledStr === "1",
        reminderDay,
        createdAt,
      };
    },
  );

  const treatmentLogs: TreatmentLog[] = treatmentLogRows.map(
    ([id, treatmentId, scheduledAt, status]) => {
      if (!isPosIntStr(id)) throw new Error("treatmentLogs: id must be a positive integer string");
      if (!isPosIntStr(treatmentId))
        throw new Error("treatmentLogs: treatmentId must be a positive integer string");
      if (!isStr(status)) throw new Error("treatmentLogs: status must be a string");
      if (!isTreatmentStatus(status)) throw new Error(`treatmentLogs: invalid status "${status}"`);
      if (!isDate(scheduledAt)) throw new Error("treatmentLogs: scheduledAt must be YYYY-MM-DD");
      return { id, treatmentId, scheduledAt, status };
    },
  );

  const positiveHabits: PositiveHabit[] = positiveHabitRows.map(
    ([
      id,
      label,
      icon,
      color,
      bgColor,
      frequency,
      reminderTime,
      reminderEnabledStr,
      reminderDayStr,
      createdAt,
      isCustomStr,
    ]) => {
      if (!isPosIntStr(id)) throw new Error("positiveHabits: id must be a positive integer string");
      if (!isStr(label)) throw new Error("positiveHabits: label must be a non-empty string");
      if (!isStr(icon)) throw new Error("positiveHabits: icon must be a non-empty string");
      if (!isHexColor(color)) throw new Error("positiveHabits: color must be a hex color");
      if (!isHexColor(bgColor)) throw new Error("positiveHabits: bgColor must be a hex color");
      if (!isStr(frequency)) throw new Error("positiveHabits: frequency must be a string");
      if (!isFrequency(frequency))
        throw new Error(`positiveHabits: invalid frequency "${frequency}"`);
      if (!isTime(reminderTime)) throw new Error("positiveHabits: invalid reminderTime");
      if (!isISODateTime(createdAt))
        throw new Error("positiveHabits: createdAt must be a valid date-time");
      const reminderDay = reminderDayStr !== "" ? Number(reminderDayStr) : null;
      if (
        reminderDay !== null &&
        (!Number.isInteger(reminderDay) || reminderDay < 0 || reminderDay > 28)
      )
        throw new Error("positiveHabits: invalid reminderDay");
      if (frequency === "daily") {
        if (reminderDay !== null)
          throw new Error("positiveHabits: daily frequency must have null reminderDay");
      } else if (frequency === "weekly") {
        if (reminderDay === null || reminderDay < 0 || reminderDay > 6)
          throw new Error("positiveHabits: weekly frequency must have reminderDay 0-6");
      } else {
        if (reminderDay === null || (reminderDay !== 0 && (reminderDay < 1 || reminderDay > 28)))
          throw new Error("positiveHabits: monthly frequency must have reminderDay 0 or 1-28");
      }
      if (reminderEnabledStr !== "0" && reminderEnabledStr !== "1")
        throw new Error(
          `positiveHabits: reminderEnabled must be "0" or "1", got "${reminderEnabledStr ?? ""}"`,
        );
      const isCustom = readIsCustomCSV(isCustomStr ?? "", "positiveHabits");
      return {
        id,
        label,
        icon,
        color,
        bgColor,
        frequency,
        reminderTime,
        reminderEnabled: reminderEnabledStr === "1",
        reminderDay,
        createdAt,
        isCustom,
      };
    },
  );

  const positiveHabitLogs: PositiveHabitLog[] = positiveHabitLogRows.map(
    ([id, positiveHabitId, scheduledAt, status]) => {
      if (!isPosIntStr(id))
        throw new Error("positiveHabitLogs: id must be a positive integer string");
      if (!isPosIntStr(positiveHabitId))
        throw new Error("positiveHabitLogs: positiveHabitId must be a positive integer string");
      if (!isStr(status)) throw new Error("positiveHabitLogs: status must be a string");
      if (!isTreatmentStatus(status))
        throw new Error(`positiveHabitLogs: invalid status "${status}"`);
      if (!isDate(scheduledAt))
        throw new Error("positiveHabitLogs: scheduledAt must be YYYY-MM-DD");
      return { id, positiveHabitId, scheduledAt, status };
    },
  );

  const legacyById = new Map<string, number>();
  for (const [positiveHabitId, thresholdStr] of legacyGradeRows) {
    if (!positiveHabitId || !positiveHabits.some((h) => h.id === positiveHabitId))
      throw new Error("positiveHabitLegacyGrades: positiveHabitId must reference a positive habit");
    if (legacyById.has(positiveHabitId))
      throw new Error("positiveHabitLegacyGrades: duplicate positiveHabitId");
    legacyById.set(
      positiveHabitId,
      readLegacyThreshold(Number(thresholdStr), "positiveHabitLegacyGrades"),
    );
  }

  return {
    version: EXPORT_VERSION,
    exportedAt: null,
    habits,
    habitLogs,
    treatments,
    treatmentLogs,
    positiveHabits: resolveLegacyThresholds(
      hasLegacyGradeSection
        ? positiveHabits.map((h) => ({ ...h, legacyUnlockedThreshold: legacyById.get(h.id) ?? 0 }))
        : positiveHabits,
      positiveHabitLogs,
    ),
    positiveHabitLogs,
    ...parseJournalCSV(parseSection),
  };
}

// OWASP recommendation for PBKDF2-HMAC-SHA256 as of 2023.
// This constant is intentionally named and stored in exported files so it can be raised
// in future versions without breaking backward compatibility of existing encrypted exports.
export const PBKDF2_ITERATIONS = 600_000;

export class WrongPasswordError extends Error {
  constructor() {
    super("Wrong password");
    this.name = "WrongPasswordError";
  }
}

export class CorruptFileError extends Error {
  constructor() {
    super("Corrupt file");
    this.name = "CorruptFileError";
  }
}

export type EncryptedEnvelope = {
  encrypted: true;
  format: "json" | "csv";
  salt: string;
  iv: string;
  iterations: number;
  data: string;
  // withAad is true in envelopes created after the AAD fix (July 2026).
  // Old envelopes without this field are decrypted without AAD for backward compatibility.
  withAad?: true;
};

export function isEncryptedEnvelope(v: unknown): v is EncryptedEnvelope {
  if (typeof v !== "object" || v === null) return false;
  const e = v as Record<string, unknown>;
  return (
    e["encrypted"] === true &&
    (e["format"] === "json" || e["format"] === "csv") &&
    typeof e["salt"] === "string" &&
    typeof e["iv"] === "string" &&
    Number.isInteger(e["iterations"]) &&
    (e["iterations"] as number) >= 600_000 &&
    (e["iterations"] as number) <= 10_000_000 &&
    typeof e["data"] === "string"
  );
}

function toBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const binary = atob(s);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveKey(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptPayload(
  serialized: string,
  password: string,
  format: "json" | "csv",
): Promise<string> {
  const salt = new Uint8Array(new ArrayBuffer(16));
  const iv = new Uint8Array(new ArrayBuffer(12));
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);
  const key = await deriveKey(password, salt, PBKDF2_ITERATIONS);
  const saltB64 = toBase64(salt);
  const ivB64 = toBase64(iv);
  const aad = new TextEncoder().encode(
    `${format}|${saltB64}|${ivB64}|${String(PBKDF2_ITERATIONS)}`,
  );
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad },
    key,
    new TextEncoder().encode(serialized),
  );
  const envelope: EncryptedEnvelope = {
    encrypted: true,
    format,
    salt: saltB64,
    iv: ivB64,
    iterations: PBKDF2_ITERATIONS,
    data: toBase64(encrypted),
    withAad: true,
  };
  return JSON.stringify(envelope);
}

export async function decryptPayload(
  envelopeJson: string,
  password: string,
): Promise<{ content: string; format: "json" | "csv" }> {
  const parsed: unknown = JSON.parse(envelopeJson);
  if (!isEncryptedEnvelope(parsed)) throw new CorruptFileError();
  let salt: Uint8Array<ArrayBuffer>, iv: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>;
  try {
    salt = fromBase64(parsed.salt);
    iv = fromBase64(parsed.iv);
    data = fromBase64(parsed.data);
  } catch {
    throw new CorruptFileError();
  }
  const key = await deriveKey(password, salt, parsed.iterations);
  try {
    const algorithm: AesGcmParams =
      parsed.withAad === true
        ? {
            name: "AES-GCM",
            iv,
            additionalData: new TextEncoder().encode(
              `${parsed.format}|${parsed.salt}|${parsed.iv}|${String(parsed.iterations)}`,
            ),
          }
        : { name: "AES-GCM", iv };
    const decrypted = await crypto.subtle.decrypt(algorithm, key, data);
    return { content: new TextDecoder().decode(decrypted), format: parsed.format };
  } catch {
    throw new WrongPasswordError();
  }
}

export async function peekIsEncrypted(file: File): Promise<boolean> {
  try {
    const text = await file.text();
    const parsed: unknown = JSON.parse(text);
    return isEncryptedEnvelope(parsed);
  } catch {
    return false;
  }
}

export function exportTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const padMilliseconds = (n: number) => String(n).padStart(3, "0");
  const y = String(now.getFullYear());
  const m = pad(now.getMonth() + 1);
  const d = pad(now.getDate());
  const h = pad(now.getHours());
  const min = pad(now.getMinutes());
  const sec = pad(now.getSeconds());
  const ms = padMilliseconds(now.getMilliseconds());
  return `${y}-${m}-${d}_${h}-${min}-${sec}-${ms}`;
}
