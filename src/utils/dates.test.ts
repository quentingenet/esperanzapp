import { describe, it, expect } from "vitest";
import {
  compareEventDates,
  diffInDays,
  elapsedDays,
  isEventTimestamp,
  toEventTimestamp,
  toInstant,
} from "./dates";

describe("diffInDays", () => {
  it("returns 0 for the same date", () => {
    expect(diffInDays("2024-01-01", "2024-01-01")).toBe(0);
  });

  it("returns positive value when to is after from", () => {
    expect(diffInDays("2024-01-01", "2024-01-08")).toBe(7);
  });

  it("returns negative value when to is before from", () => {
    expect(diffInDays("2024-01-10", "2024-01-05")).toBe(-5);
  });

  it("handles month boundaries", () => {
    expect(diffInDays("2024-01-31", "2024-02-01")).toBe(1);
  });

  it("handles year boundaries", () => {
    expect(diffInDays("2023-12-31", "2024-01-01")).toBe(1);
  });

  it("handles leap year", () => {
    expect(diffInDays("2024-02-28", "2024-03-01")).toBe(2);
  });

  it("handles non-leap year February", () => {
    expect(diffInDays("2023-02-28", "2023-03-01")).toBe(1);
  });

  it("counts full calendar days", () => {
    expect(diffInDays("2024-01-01", "2024-12-31")).toBe(365);
  });

  it("ignores time and timezone component in ISO datetime strings", () => {
    expect(diffInDays("2024-01-01T00:00:00.000Z", "2024-01-08T23:59:59.000Z")).toBe(7);
  });

  it("produces the same result for date-only and datetime inputs on the same day", () => {
    expect(diffInDays("2024-06-01", "2024-06-15")).toBe(
      diffInDays("2024-06-01T10:30:00.000Z", "2024-06-15T22:45:00.000Z"),
    );
  });
});

describe("event timestamps", () => {
  it("toEventTimestamp keeps the local calendar date in the first 10 characters", () => {
    const ts = toEventTimestamp(new Date(2024, 0, 15, 23, 30, 5));
    expect(ts.slice(0, 10)).toBe("2024-01-15");
    expect(ts).toMatch(/^2024-01-15T23:30:05(Z|[+-]\d{2}:\d{2})$/);
    expect(isEventTimestamp(ts)).toBe(true);
  });

  it("toInstant reads legacy dates as local midnight and timestamps as exact instants", () => {
    expect(toInstant("2024-01-15").getTime()).toBe(new Date(2024, 0, 15).getTime());
    const d = new Date(2024, 0, 15, 23, 30, 5);
    expect(toInstant(toEventTimestamp(d)).getTime()).toBe(d.getTime());
  });

  it("isEventTimestamp rejects date-only, missing offset and invalid values", () => {
    expect(isEventTimestamp("2024-01-15")).toBe(false);
    expect(isEventTimestamp("2024-01-15T10:00:00")).toBe(false);
    expect(isEventTimestamp("2024-13-15T10:00:00+01:00")).toBe(false);
    expect(isEventTimestamp("2024-01-15T10:00:00.000Z")).toBe(false);
    expect(isEventTimestamp(42)).toBe(false);
    expect(isEventTimestamp("2024-01-15T10:00:00Z")).toBe(true);
    expect(isEventTimestamp("2024-01-15T10:00:00-05:00")).toBe(true);
  });

  it("isEventTimestamp rejects out-of-range time and offset fields", () => {
    expect(isEventTimestamp("2024-01-15T24:00:00+01:00")).toBe(false);
    expect(isEventTimestamp("2024-01-15T10:60:00+01:00")).toBe(false);
    expect(isEventTimestamp("2024-01-15T10:00:60+01:00")).toBe(false);
    expect(isEventTimestamp("2024-01-15T10:00:00+25:00")).toBe(false);
    expect(isEventTimestamp("2024-01-15T10:00:00+01:60")).toBe(false);
    expect(isEventTimestamp("2024-01-15T23:59:59+14:00")).toBe(true);
    expect(isEventTimestamp("2024-01-15T00:00:00-12:00")).toBe(true);
  });

  it("compareEventDates orders mixed legacy and timestamped values by instant", () => {
    const relapse = toEventTimestamp(new Date(2024, 0, 15, 10));
    expect(compareEventDates("2024-01-15", relapse)).toBeLessThan(0);
    expect(compareEventDates(relapse, "2024-01-16")).toBeLessThan(0);
    expect(compareEventDates("2024-01-15", "2024-01-15")).toBe(0);
  });
});

describe("elapsedDays", () => {
  it("counts a day only once 24h have passed since a timestamped event", () => {
    const relapse = toEventTimestamp(new Date(2024, 0, 15, 23, 0));
    expect(elapsedDays(relapse, new Date(2024, 0, 15, 23, 30))).toBe(0);
    expect(elapsedDays(relapse, new Date(2024, 0, 16, 0, 30))).toBe(0);
    expect(elapsedDays(relapse, new Date(2024, 0, 16, 22, 59, 59))).toBe(0);
    expect(elapsedDays(relapse, new Date(2024, 0, 16, 23, 0))).toBe(1);
    expect(elapsedDays(relapse, new Date(2024, 0, 17, 22, 59))).toBe(1);
    expect(elapsedDays(relapse, new Date(2024, 0, 17, 23, 0))).toBe(2);
  });

  it("equals the calendar difference for legacy dates at any hour", () => {
    expect(elapsedDays("2024-01-15", new Date(2024, 0, 16, 0, 0))).toBe(1);
    expect(elapsedDays("2024-01-15", new Date(2024, 0, 16, 23, 59))).toBe(1);
    expect(elapsedDays("2024-01-01", "2024-01-05")).toBe(4);
  });

  it("works between two event strings of mixed shapes", () => {
    const relapse = toEventTimestamp(new Date(2024, 0, 20, 8, 0));
    expect(elapsedDays("2024-01-01", relapse)).toBe(19);
    expect(elapsedDays(toEventTimestamp(new Date(2024, 0, 1, 9, 0)), relapse)).toBe(18);
  });

  it("is never negative", () => {
    expect(elapsedDays("2024-01-15", new Date(2024, 0, 10))).toBe(0);
  });

  it("is DST-stable: a day ends at the same wall-clock time across the switch", () => {
    // Europe/Paris switches on 2024-03-31 and 2024-10-27; in zones without DST this still holds.
    const spring = toEventTimestamp(new Date(2024, 2, 30, 23, 0));
    expect(elapsedDays(spring, new Date(2024, 2, 31, 22, 59))).toBe(0);
    expect(elapsedDays(spring, new Date(2024, 2, 31, 23, 0))).toBe(1);
    const fall = toEventTimestamp(new Date(2024, 9, 26, 23, 0));
    expect(elapsedDays(fall, new Date(2024, 9, 27, 22, 59))).toBe(0);
    expect(elapsedDays(fall, new Date(2024, 9, 27, 23, 0))).toBe(1);
  });
});
