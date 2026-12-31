import { describe, expect, it } from "vitest";
import { parseDateTitleList, parseSeasonDateLists, inferPageYear } from "@/scrapers/parse-utils";
import { parseNpsCalendarPayload, parseEventCalendarAppPayload, discoverEventCalendarApp } from "@/scrapers/calendar-feeds";
import { tribeEventBelongsToVenue } from "@/scrapers/tribe-venue-filter";
import { isJunkSaveTitle } from "@/lib/event-quality";

describe("yearless date-title lists", () => {
  it("reads Ball Ground style lines with the page year", () => {
    const text = `
      City Events – 2026
      November 11 – Veterans Day Ceremony 11am-12pm
      December 12 – Second Saturday 12pm-6pm
    `;
    expect(inferPageYear(text, 2025)).toBe(2026);
    const collapsed = text.replace(/\s+/g, " ");
    const events = parseDateTitleList(collapsed, ["community"], 2026);
    expect(events.map((event) => event.name)).toEqual([
      "Veterans Day Ceremony",
      "Second Saturday",
    ]);
    expect(events[0].start_date).toBe("2026-11-11");
  });
});

describe("season date lists", () => {
  it("expands Cherokee Theatre style season lines", () => {
    const text = `
      Black Comedy
      March 5, 6, 7 | 12, 13, 14 2027
    `;
    const events = parseSeasonDateLists(text, ["theater"], 2026);
    expect(events).toHaveLength(6);
    expect(events[0]).toMatchObject({ name: "Black Comedy", start_date: "2027-03-05" });
  });
});

describe("calendar widgets", () => {
  it("parses NPS calendar rows", () => {
    const events = parseNpsCalendarPayload(
      { data: [{ title: "Museum Tour", dateStart: "2026-12-31", timeStart: "10:00 AM" }] },
      ["park"]
    );
    expect(events[0]).toMatchObject({ name: "Museum Tour", start_date: "2026-12-31" });
  });

  it("discovers EventCalendarApp ids and maps unix timestamps", () => {
    expect(
      discoverEventCalendarApp('window.eventCalId=7870; data-widgetuuid="e843e6e0-c927-47f5-93df-88d33aa9dbc2"')
    ).toEqual({ calendarId: "7870", widgetUuid: "e843e6e0-c927-47f5-93df-88d33aa9dbc2" });

    const parsed = parseEventCalendarAppPayload(
      {
        pages: { nextPage: "https://api.eventcalendarapp.com/events?page=2" },
        events: [{ summary: "Noon Year's Eve", utcStartTime: 1798693200, utcEndTime: 1798696800, isAllDayEvent: false }],
      },
      ["community"]
    );
    expect(parsed.events[0].name).toBe("Noon Year's Eve");
    expect(parsed.nextPage).toContain("page=2");
  });
});

describe("tribe sister-venue filter", () => {
  it("keeps Gainesville events for the Gainesville garden and drops them for Atlanta", () => {
    const item = { venue: { venue: "Atlanta Botanical Garden, Gainesville" } };
    expect(
      tribeEventBelongsToVenue(item, {
        venue_name: "Atlanta Botanical Garden Gainesville",
        scrape_url: "https://atlantabg.org/gainesville-garden/",
      })
    ).toBe(true);
    expect(
      tribeEventBelongsToVenue(item, {
        venue_name: "Atlanta Botanical Garden",
        scrape_url: "https://atlantabg.org/events/",
      })
    ).toBe(false);
  });
});

describe("junk titles", () => {
  it("flags Upcoming Dates and Keyboard controls", () => {
    expect(isJunkSaveTitle("Upcoming Dates")).toBe(true);
    expect(isJunkSaveTitle("Keyboard controls")).toBe(true);
  });
});
