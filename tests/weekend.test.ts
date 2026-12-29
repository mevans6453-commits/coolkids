import { describe, expect, it } from "vitest";
import { eventOverlapsRange, getWeekendRange } from "@/lib/weekend";

describe("This Weekend date range", () => {
  it("rolls Sunday into January when Saturday is January 2", () => {
    // Tuesday, December 29, 2026 in America/New_York
    const range = getWeekendRange(new Date("2026-12-29T17:00:00Z"));
    expect(range.todayStr).toBe("2026-12-29");
    expect(range.saturdayStr).toBe("2027-01-02");
    expect(range.sundayStr).toBe("2027-01-03");
    expect(range.comingUpEndStr).toBe("2027-01-31");
  });

  it("rolls Sunday into February at a month boundary", () => {
    // Saturday, January 31, 2026
    const range = getWeekendRange(new Date("2026-01-31T17:00:00Z"));
    expect(range.saturdayStr).toBe("2026-01-31");
    expect(range.sundayStr).toBe("2026-02-01");
  });

  it("rolls Sunday into the next year on New Year's Eve weekend", () => {
    // Saturday, December 31, 2022
    const range = getWeekendRange(new Date("2022-12-31T17:00:00Z"));
    expect(range.saturdayStr).toBe("2022-12-31");
    expect(range.sundayStr).toBe("2023-01-01");
  });

  it("keeps Sunday on the current weekend", () => {
    const range = getWeekendRange(new Date("2027-01-03T17:00:00Z"));
    expect(range.saturdayStr).toBe("2027-01-02");
    expect(range.sundayStr).toBe("2027-01-03");
    expect(range.isWeekend).toBe(true);
  });

  it("includes ongoing and multi-day events that overlap the weekend", () => {
    expect(eventOverlapsRange("2026-12-20", "2027-01-04", "2027-01-02", "2027-01-03")).toBe(true);
    expect(eventOverlapsRange("2027-01-02", null, "2027-01-02", "2027-01-03")).toBe(true);
    expect(eventOverlapsRange("2027-01-03", "2027-01-03", "2027-01-02", "2027-01-03")).toBe(true);
    expect(eventOverlapsRange("2027-01-04", null, "2027-01-02", "2027-01-03")).toBe(false);
    expect(eventOverlapsRange("2026-12-30", "2026-12-31", "2027-01-02", "2027-01-03")).toBe(false);
  });
});
