// Export/import of timestamped habit logs (v1.3.0+), and compatibility of the produced files
// with app installs still on v1.2.0 (frozen copy of its parser).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Capacitor } from "@capacitor/core";
import {
  buildExportPayload,
  parseExportPayload,
  payloadToCSV,
  parseCSVPayload,
  serializeExportPayload,
  decryptPayload,
} from "@/utils/exportSerialization";
import * as v120 from "./fixtures/exportSerialization.v1_2_0";
import {
  exportToCSV,
  exportToJSON,
  importFromJSON,
  importFromCSV,
  saveCSVToFolder,
  saveJSONToFolder,
} from "@/services/exportService";
import { getAllHabits, getAllHabitLogs } from "@/db";
import { toEventTimestamp } from "@/utils/dates";
import type { Habit, HabitLog } from "@/types";

const { mockTransactionDb } = vi.hoisted(() => ({
  mockTransactionDb: { run: vi.fn().mockResolvedValue({ changes: { changes: 1 } }) },
}));

vi.mock("@/db", () => ({
  getAllHabits: vi.fn().mockResolvedValue([]),
  getAllHabitLogs: vi.fn().mockResolvedValue([]),
  getAllTreatments: vi.fn().mockResolvedValue([]),
  getAllTreatmentLogs: vi.fn().mockResolvedValue([]),
  getAllPositiveHabits: vi.fn().mockResolvedValue([]),
  getAllPositiveHabitLogs: vi.fn().mockResolvedValue([]),
  getAllDayNotes: vi.fn().mockResolvedValue([]),
  getAllCustomTags: vi.fn().mockResolvedValue([]),
  getAllEntryTags: vi.fn().mockResolvedValue([]),
  insertJournalData: vi.fn().mockResolvedValue(undefined),
  clearAllData: vi.fn().mockResolvedValue(undefined),
  runInTransaction: vi
    .fn()
    .mockImplementation(async (fn: (db: typeof mockTransactionDb) => Promise<unknown>) =>
      fn(mockTransactionDb),
    ),
}));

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
const relapseAt = toEventTimestamp(new Date(2024, 0, 15, 23, 0));
const logs: HabitLog[] = [
  { id: "1", habitId: "1", eventType: "start", eventDate: "2024-01-01" },
  { id: "2", habitId: "1", eventType: "relapse", eventDate: relapseAt },
  { id: "3", habitId: "1", eventType: "start", eventDate: relapseAt },
];
const payload = buildExportPayload([habit], logs, [], [], "2024-02-01T08:00:00.000Z");
const legacyPayload = buildExportPayload(
  [habit],
  [logs[0]!, { ...logs[1]!, eventDate: "2024-01-15" }, { ...logs[2]!, eventDate: "2024-01-15" }],
  [],
  [],
  "2024-02-01T08:00:00.000Z",
);

describe("JSON", () => {
  it("legacy-only payload serializes byte-identically to v1.2.0", () => {
    expect(serializeExportPayload(legacyPayload)).toBe(JSON.stringify(legacyPayload, null, 2));
  });

  it("keeps eventDate date-only on the wire and carries the time in eventAt", () => {
    const wire = JSON.parse(serializeExportPayload(payload)) as {
      version: string;
      habitLogs: Record<string, string>[];
    };
    expect(wire.version).toBe("2");
    expect(wire.habitLogs[0]).toEqual(logs[0]);
    expect(wire.habitLogs[1]).toEqual({
      id: "2",
      habitId: "1",
      eventType: "relapse",
      eventDate: "2024-01-15",
      eventAt: relapseAt,
    });
  });

  it("round-trips timestamps", () => {
    expect(parseExportPayload(serializeExportPayload(payload))).toEqual(payload);
  });

  // Since the journal (export version "2"), v1.2.0 refuses the file with its explicit
  // "unsupported version" error instead of silently dropping the journal.
  it("is refused by v1.2.0 with its unsupported version error", () => {
    expect(() => v120.parseExportPayload(serializeExportPayload(payload))).toThrow(
      v120.UnsupportedExportVersionError,
    );
  });

  it("v1.2.0 shaped files (version 1) keep importing, time dropped, same day kept", () => {
    const v1File = JSON.stringify({ ...JSON.parse(serializeExportPayload(payload)), version: "1" });
    const parsed = parseExportPayload(v1File);
    expect(parsed.habitLogs.map((l: HabitLog) => l.eventDate)).toEqual(
      payload.habitLogs.map((l) => l.eventDate),
    );
    expect(v120.parseExportPayload(v1File).habitLogs.map((l: HabitLog) => l.eventDate)).toEqual([
      "2024-01-01",
      "2024-01-15",
      "2024-01-15",
    ]);
  });

  it("rejects an invalid or inconsistent eventAt", () => {
    const wire = JSON.parse(serializeExportPayload(payload)) as {
      habitLogs: Record<string, string>[];
    };
    for (const bad of ["nope", "2024-01-16T10:00:00+01:00", "2024-01-15T10:00:00"]) {
      wire.habitLogs[1]!["eventAt"] = bad;
      expect(() => parseExportPayload(JSON.stringify(wire))).toThrow(/eventAt/);
    }
  });
});

describe("CSV", () => {
  it("legacy-only payload has no HABIT_LOG_TIMES section", () => {
    expect(payloadToCSV(legacyPayload)).not.toContain("HABIT_LOG_TIMES");
  });

  it("keeps HABIT_LOGS date-only and appends a HABIT_LOG_TIMES section", () => {
    const csv = payloadToCSV(payload);
    expect(csv).toContain("2,1,relapse,2024-01-15\n");
    expect(csv.endsWith(`HABIT_LOG_TIMES\nid,eventAt\n2,${relapseAt}\n3,${relapseAt}`)).toBe(true);
  });

  it("round-trips timestamps", () => {
    expect(parseCSVPayload(payloadToCSV(payload))).toEqual({ ...payload, exportedAt: null });
  });

  it("imports into v1.2.0 (unknown section ignored, time dropped)", () => {
    const parsed = v120.parseCSVPayload(payloadToCSV(payload));
    expect(parsed.habitLogs.map((l: HabitLog) => l.eventDate)).toEqual([
      "2024-01-01",
      "2024-01-15",
      "2024-01-15",
    ]);
  });

  it("rejects HABIT_LOG_TIMES rows that reference unknown or duplicate logs, or bad times", () => {
    const csv = payloadToCSV(payload);
    expect(() => parseCSVPayload(csv.replace(`\n2,${relapseAt}`, `\n99,${relapseAt}`))).toThrow(
      /habitLogTimes/,
    );
    expect(() => parseCSVPayload(csv.replace(`\n3,${relapseAt}`, `\n2,${relapseAt}`))).toThrow(
      /habitLogTimes/,
    );
    expect(() =>
      parseCSVPayload(csv.replace(`\n2,${relapseAt}`, "\n2,2024-01-16T10:00:00+01:00")),
    ).toThrow(/eventAt/);
  });
});

describe("export/import services", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false);
  });

  it("exportToJSON writes the wire format (eventAt)", async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    vi.mocked(getAllHabits).mockResolvedValueOnce([habit]);
    vi.mocked(getAllHabitLogs).mockResolvedValueOnce(logs);
    const { Filesystem } = await import("@capacitor/filesystem");
    await exportToJSON();
    const data = (vi.mocked(Filesystem.writeFile).mock.calls[0]![0] as { data: string }).data;
    expect(data).toContain(`"eventAt": "${relapseAt}"`);
    expect(data).toContain(`"eventDate": "2024-01-15"`);
  });

  it.each([
    ["exportToJSON", exportToJSON, "json"],
    ["exportToCSV", exportToCSV, "csv"],
    ["saveJSONToFolder", saveJSONToFolder, "json"],
    ["saveCSVToFolder", saveCSVToFolder, "csv"],
  ] as const)("%s carries the relapse time, plain and encrypted", async (_n, run, format) => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true);
    const { Filesystem } = await import("@capacitor/filesystem");
    for (const password of [undefined, "secret-pass"]) {
      vi.mocked(Filesystem.writeFile).mockClear();
      vi.mocked(getAllHabits).mockResolvedValueOnce([habit]);
      vi.mocked(getAllHabitLogs).mockResolvedValueOnce(logs);
      await run(password);
      const written = (vi.mocked(Filesystem.writeFile).mock.calls[0]![0] as { data: string }).data;
      const content = password ? (await decryptPayload(written, password)).content : written;
      if (format === "json") {
        expect(parseExportPayload(content).habitLogs).toContainEqual(
          expect.objectContaining({ id: "2", eventDate: relapseAt }),
        );
      } else {
        expect(parseCSVPayload(content).habitLogs).toContainEqual(
          expect.objectContaining({ id: "2", eventDate: relapseAt }),
        );
      }
    }
  });

  it.each([
    ["JSON", () => importFromJSON(new File([serializeExportPayload(payload)], "e.json"))],
    ["CSV", () => importFromCSV(new File([payloadToCSV(payload)], "e.csv"))],
  ])("import%s stores the full timestamp in habit_logs", async (_f, run) => {
    await run();
    expect(mockTransactionDb.run).toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO habit_logs"),
      ["2", "1", "relapse", relapseAt],
      false,
    );
  });
});
