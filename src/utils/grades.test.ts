import { describe, it, expect } from "vitest";
import { GRADES, getGrade, getNextGrade, getProgressToNext } from "./grades";
import { POSITIVE_GRADES } from "./positiveGrades";

describe("GRADES", () => {
  it("contains 27 entries", () => {
    expect(GRADES).toHaveLength(27);
  });

  it("is sorted by days ascending", () => {
    for (let i = 1; i < GRADES.length; i++) {
      expect(GRADES[i]!.threshold).toBeGreaterThan(GRADES[i - 1]!.threshold);
    }
  });

  it("starts at day 1 and ends at day 14600 (40 years)", () => {
    expect(GRADES[0].threshold).toBe(1);
    expect(GRADES[GRADES.length - 1]!.threshold).toBe(14600);
  });

  it("every entry has all required fields", () => {
    for (const grade of GRADES) {
      expect(grade.threshold).toBeGreaterThan(0);
      expect(grade.labelKey.length).toBeGreaterThan(0);
      expect(grade.emoji.length).toBeGreaterThan(0);
      expect(grade.messageKey.length).toBeGreaterThan(0);
    }
  });

  it("contains the expected milestone thresholds", () => {
    const days = GRADES.map((g) => g.threshold);
    expect(days).toContain(1);
    expect(days).toContain(3);
    expect(days).toContain(7);
    expect(days).toContain(30);
    expect(days).toContain(90);
    expect(days).toContain(180);
    expect(days).toContain(365);
    expect(days).toContain(1000);
    expect(days).toContain(1825);
    expect(days).toContain(3650);
    expect(days).toContain(7300);
    // added after v1.3.1: 3, 4, 15 and 40 years (n x 365 days)
    expect(days).toContain(1095);
    expect(days).toContain(1460);
    expect(days).toContain(5475);
    expect(days).toContain(14600);
  });

  it("uses a distinct emoji for every grade", () => {
    expect(new Set(GRADES.map((g) => g.emoji)).size).toBe(GRADES.length);
  });
});

describe("getGrade", () => {
  it("returns first grade for day 0", () => {
    expect(getGrade(0)).toBe(GRADES[0]);
  });

  it("returns firstStep at day 1", () => {
    const g = getGrade(1);
    expect(g.threshold).toBe(1);
  });

  it("returns firstStep at day 2 (below alive threshold)", () => {
    expect(getGrade(2)).toBe(getGrade(1));
  });

  it("returns alive at day 3", () => {
    expect(getGrade(3).threshold).toBe(3);
  });

  it("returns oneWeek at day 7", () => {
    expect(getGrade(7).threshold).toBe(7);
  });

  it("returns twoWeeks at day 14", () => {
    expect(getGrade(14).threshold).toBe(14);
  });

  it("returns oneMonth at day 30", () => {
    expect(getGrade(30).threshold).toBe(30);
  });

  it("returns threeMonths at day 90", () => {
    expect(getGrade(90).threshold).toBe(90);
  });

  it("returns metamorphosis at day 180", () => {
    expect(getGrade(180).threshold).toBe(180);
  });

  it("returns oneYear at day 365", () => {
    expect(getGrade(365).threshold).toBe(365);
  });

  it("returns millennium at day 1000", () => {
    expect(getGrade(1000).threshold).toBe(1000);
  });

  it("returns fiveYears at day 1825", () => {
    expect(getGrade(1825).threshold).toBe(1825);
  });

  it("returns tenYears at day 3650", () => {
    expect(getGrade(3650).threshold).toBe(3650);
  });

  it("returns twentyYears from day 7300 until 40 years", () => {
    expect(getGrade(7300).threshold).toBe(7300);
    expect(getGrade(14599).threshold).toBe(7300);
  });

  it("returns the new 3, 4, 15 and 40 years grades at their thresholds", () => {
    expect(getGrade(1095).labelKey).toBe("grades.threeYears.label");
    expect(getGrade(1460).labelKey).toBe("grades.fourYears.label");
    expect(getGrade(5475).labelKey).toBe("grades.fifteenYears.label");
    expect(getGrade(14600).labelKey).toBe("grades.fortyYears.label");
    expect(getGrade(99999)).toBe(GRADES[GRADES.length - 1]);
  });
});

describe("getNextGrade", () => {
  it("returns firstStep as next when days = 0", () => {
    const result = getNextGrade(0);
    expect(result).not.toBeNull();
    expect(result?.grade.threshold).toBe(1);
    expect(result?.daysLeft).toBe(1);
  });

  it("returns alive as next when at firstStep (day 1)", () => {
    const result = getNextGrade(1);
    expect(result?.grade.threshold).toBe(3);
    expect(result?.daysLeft).toBe(2);
  });

  it("returns correct daysLeft mid-streak", () => {
    const result = getNextGrade(4);
    expect(result?.grade.threshold).toBe(7);
    expect(result?.daysLeft).toBe(3);
  });

  it("returns threeYears as next when at millennium (day 1000)", () => {
    const result = getNextGrade(1000);
    expect(result?.grade.threshold).toBe(1095);
    expect(result?.daysLeft).toBe(95);
  });

  it("returns fortyYears as next after twentyYears", () => {
    expect(getNextGrade(7300)?.grade.threshold).toBe(14600);
  });

  it("returns null only at or beyond fortyYears (14600+)", () => {
    expect(getNextGrade(14599)).not.toBeNull();
    expect(getNextGrade(14600)).toBeNull();
    expect(getNextGrade(99999)).toBeNull();
  });
});

describe("getProgressToNext", () => {
  it("returns 0 at day 0 (0 of 1 toward firstStep)", () => {
    expect(getProgressToNext(0)).toBe(0);
  });

  it("returns 0 at day 1 (start of firstStep → alive)", () => {
    expect(getProgressToNext(1)).toBe(0);
  });

  it("returns 50 at day 2 (halfway between firstStep day 1 and alive day 3)", () => {
    expect(getProgressToNext(2)).toBe(50);
  });

  it("returns 0 at each grade threshold", () => {
    for (const grade of GRADES.slice(0, -1)) {
      expect(getProgressToNext(grade.threshold)).toBe(0);
    }
  });

  it("returns 100 only at or beyond fortyYears (14600+)", () => {
    expect(getProgressToNext(14599)).toBeLessThan(100);
    expect(getProgressToNext(14600)).toBe(100);
    expect(getProgressToNext(99999)).toBe(100);
  });

  it("returns < 100 at millennium (day 1000) since threeYears comes next", () => {
    expect(getProgressToNext(1000)).toBeLessThan(100);
  });

  it("never returns value outside 0-100", () => {
    const testDays = [
      0, 1, 2, 5, 13, 29, 59, 89, 179, 364, 729, 999, 1000, 1094, 1095, 1459, 1460, 1824, 1825,
      3649, 3650, 5474, 5475, 7299, 7300, 14599, 14600, 99999,
    ];
    for (const days of testDays) {
      const p = getProgressToNext(days);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThanOrEqual(100);
    }
  });
});

describe("getGrade/getNextGrade/getProgressToNext with an explicit grades array (POSITIVE_GRADES)", () => {
  it("getGrade computes against the passed array, not the default GRADES", () => {
    expect(getGrade(0, POSITIVE_GRADES)).toBe(POSITIVE_GRADES[0]);
    expect(getGrade(50, POSITIVE_GRADES).threshold).toBe(50);
    // Same raw value resolves to a different grade under GRADES (days) vs POSITIVE_GRADES (count).
    expect(getGrade(50, POSITIVE_GRADES).labelKey).not.toBe(getGrade(50).labelKey);
  });

  it("getNextGrade computes against the passed array", () => {
    const result = getNextGrade(50, POSITIVE_GRADES);
    expect(result?.grade.threshold).toBe(100);
    expect(result?.daysLeft).toBe(50);
  });

  it("getProgressToNext computes against the passed array", () => {
    expect(getProgressToNext(1000, POSITIVE_GRADES)).toBe(100);
    expect(getProgressToNext(0, POSITIVE_GRADES)).toBe(0);
  });
});
