import { describe, expect, it } from "vitest";
import { formatDateStr } from "@/scrapers/parse-utils";
import {
  addDaysYmd,
  formatYmd,
  inclusiveAllDayEnd,
  parseIcalEventDateTime,
  parseIsoEventDateTime,
  todayInNewYork,
} from "@/scrapers/timezone";

describe("America/New_York timezone helpers", () => {
  it("keeps date-only ISO values on the published calendar day", () => {
    expect(parseIsoEventDateTime("2026-03-21")).toEqual({ date: "2026-03-21", time: null });
  });

  it("converts UTC evening instants back to the Georgia calendar day", () => {
    // 11:00 PM Eastern on March 21 is 03:00 UTC on March 22 during EDT.
    expect(parseIsoEventDateTime("2026-03-22T03:00:00Z")).toEqual({
      date: "2026-03-21",
      time: "11 PM",
    });
  });

  it("treats naive datetimes as New York local wall time", () => {
    expect(parseIsoEventDateTime("2026-03-21T10:30:00")).toEqual({
      date: "2026-03-21",
      time: "10:30 AM",
    });
  });

  it("converts iCal UTC timestamps into America/New_York", () => {
    expect(parseIcalEventDateTime("20261130T180000Z")).toEqual({
      date: "2026-11-30",
      time: "1 PM",
    });
    expect(parseIcalEventDateTime("20261201T030000Z")).toEqual({
      date: "2026-11-30",
      time: "10 PM",
    });
  });

  it("keeps all-day iCal dates as calendar dates", () => {
    expect(parseIcalEventDateTime("20261128")).toEqual({ date: "2026-11-28", time: null });
    expect(inclusiveAllDayEnd("2026-11-28", "2026-11-29")).toBeNull();
    expect(inclusiveAllDayEnd("2026-11-28", "2026-11-30")).toBe("2026-11-29");
  });

  it("formats calendar dates without UTC conversion", () => {
    expect(formatYmd(2026, 2, 21)).toBe("2026-03-21");
    expect(formatDateStr("March", 21, 2026)).toBe("2026-03-21");
    expect(addDaysYmd("2026-03-21", 60)).toBe("2026-05-20");
  });

  it("reports today in America/New_York as YYYY-MM-DD", () => {
    expect(todayInNewYork(new Date("2026-03-22T03:30:00Z"))).toBe("2026-03-21");
  });
});
