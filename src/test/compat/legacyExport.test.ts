// Characterization tests: an export containing only legacy date-only habit logs must keep
// exactly the same habit log shape and CSV text (older app versions still import the CSV; the
// JSON format version is "2" since the journal) and must round-trip unchanged.
import { describe, it, expect } from "vitest";
import {
  buildExportPayload,
  parseExportPayload,
  payloadToCSV,
  parseCSVPayload,
} from "@/utils/exportSerialization";
import type { Habit, HabitLog } from "@/types";

const habit: Habit = {
  id: "1",
  label: "Alcool",
  icon: "M1 1",
  color: "#3a8fd1",
  bgColor: "#e8f4ff",
  startDate: "2024-01-01",
  createdAt: "2024-01-01T10:00:00.000Z",
  isCustom: false,
};
const logs: HabitLog[] = [
  { id: "1", habitId: "1", eventType: "start", eventDate: "2024-01-01" },
  { id: "2", habitId: "1", eventType: "relapse", eventDate: "2024-01-05" },
  { id: "3", habitId: "1", eventType: "start", eventDate: "2024-01-05" },
];
const payload = buildExportPayload([habit], logs, [], [], "2024-02-01T08:00:00.000Z");

describe("legacy export wire format is frozen", () => {
  it("JSON habitLogs keep the exact v1 shape (format version 2 since the journal)", () => {
    const wire = JSON.parse(JSON.stringify(payload)) as { version: string; habitLogs: unknown };
    expect(wire.version).toBe("2");
    expect(wire.habitLogs).toEqual([
      { id: "1", habitId: "1", eventType: "start", eventDate: "2024-01-01" },
      { id: "2", habitId: "1", eventType: "relapse", eventDate: "2024-01-05" },
      { id: "3", habitId: "1", eventType: "start", eventDate: "2024-01-05" },
    ]);
  });

  it("JSON round-trips unchanged", () => {
    expect(parseExportPayload(JSON.stringify(payload, null, 2))).toEqual(payload);
  });

  it("CSV keeps the exact v1 text", () => {
    expect(payloadToCSV(payload)).toBe(
      [
        "HABITS",
        "id,label,icon,color,bgColor,startDate,createdAt,isCustom",
        "1,Alcool,M1 1,#3a8fd1,#e8f4ff,2024-01-01,2024-01-01T10:00:00.000Z,0",
        "",
        "HABIT_LOGS",
        "id,habitId,eventType,eventDate",
        "1,1,start,2024-01-01",
        "2,1,relapse,2024-01-05",
        "3,1,start,2024-01-05",
        "",
        "TREATMENTS",
        "id,label,frequency,reminderTime,reminderEnabled,reminderDay,createdAt",
        "",
        "TREATMENT_LOGS",
        "id,treatmentId,scheduledAt,status",
        "",
        "POSITIVE_HABITS",
        "id,label,icon,color,bgColor,frequency,reminderTime,reminderEnabled,reminderDay,createdAt,isCustom",
        "",
        "POSITIVE_HABIT_LOGS",
        "id,positiveHabitId,scheduledAt,status",
      ].join("\n"),
    );
  });

  it("CSV round-trips unchanged (exportedAt is not carried by CSV)", () => {
    expect(parseCSVPayload(payloadToCSV(payload))).toEqual({ ...payload, exportedAt: null });
  });
});
