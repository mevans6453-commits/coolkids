import { describe, expect, it } from "vitest";
import { buildIcsCalendar, eventIcsUid, foldIcsLine } from "@/lib/ics";
import type { Event, Venue } from "@/lib/types";

const venue: Venue = {
  id: "venue-1",
  name: "Sequoyah Regional Library System",
  address: "116 Brown Industrial Pkwy",
  city: "Canton",
  county: "Cherokee",
  state: "GA",
  zip: "30114",
  website: "https://example.com",
  scrape_url: null,
  scrape_method: null,
  preferred_strategy: null,
  categories: [],
  phone: null,
  description: null,
  latitude: null,
  longitude: null,
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const event: Event = {
  id: "3f2b36e8-494d-4016-ad3d-6fc3a46d2c35",
  venue_id: venue.id,
  name: "Morning Handcrafters",
  description: "Crafts for kids, with glue; and paper, too.",
  start_date: "2026-12-29",
  end_date: null,
  start_time: "10:30 AM",
  end_time: "11:30 AM",
  cost: "Free",
  cost_min: 0,
  cost_max: 0,
  is_free: true,
  age_range_min: null,
  age_range_max: null,
  categories: [],
  source_url: null,
  image_url: null,
  pricing_notes: null,
  event_type: "event",
  not_for_kids_reason: null,
  expected_attendance: null,
  is_recurring: false,
  recurrence_rule: null,
  status: "published",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  venue,
};

describe("ICS builder", () => {
  it("emits a valid calendar with VTIMEZONE, stable UID, and event URL", () => {
    const ics = buildIcsCalendar({
      events: [event],
      now: new Date("2026-12-29T15:00:00Z"),
    });

    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("VERSION:2.0");
    expect(ics).toContain("BEGIN:VTIMEZONE");
    expect(ics).toContain("TZID:America/New_York");
    expect(ics).toContain(`UID:${eventIcsUid(event.id)}`);
    expect(ics).toContain("DTSTART;TZID=America/New_York:20261229T103000");
    expect(ics).toContain("DTEND;TZID=America/New_York:20261229T113000");
    expect(ics).toContain("URL:https://cool-kids.io/events/morning-handcrafters-3f2b36e8");
    expect(ics).toContain("END:VEVENT");
    expect(ics).toContain("END:VCALENDAR");
    expect(ics.endsWith("\r\n")).toBe(true);
  });

  it("uses exclusive all-day end dates", () => {
    const ics = buildIcsCalendar({
      events: [{ ...event, start_time: null, end_time: null, end_date: "2026-12-30" }],
      now: new Date("2026-12-29T15:00:00Z"),
    });
    expect(ics).toContain("DTSTART;VALUE=DATE:20261229");
    expect(ics).toContain("DTEND;VALUE=DATE:20261231");
  });

  it("uses grown-up event URLs for adult events", () => {
    const ics = buildIcsCalendar({
      name: "Cool Kids grown-up events",
      prodId: "-//Cool Kids//Grown-up Events//EN",
      events: [{ ...event, event_type: "not_for_kids", name: "Trivia Night" }],
      now: new Date("2026-12-29T15:00:00Z"),
    });
    expect(ics).toContain("URL:https://cool-kids.io/grown-ups/trivia-night-3f2b36e8");
    expect(ics).toContain("PRODID:-//Cool Kids//Grown-up Events//EN");
  });

  it("uses Cool Parents URLs for dual-listed concerts in the grown-ups feed", () => {
    const ics = buildIcsCalendar({
      name: "Cool Kids Cool Parents events",
      prodId: "-//Cool Kids//Cool Parents Events//EN",
      audience: "grown-ups",
      events: [{ ...event, name: "Kings of Leon", categories: ["music"] }],
      now: new Date("2026-12-29T15:00:00Z"),
    });
    expect(ics).toContain("URL:https://cool-kids.io/grown-ups/kings-of-leon-3f2b36e8");
  });

  it("folds long lines at 75 characters", () => {
    const folded = foldIcsLine("DESCRIPTION:" + "a".repeat(80));
    const [first, second] = folded.split("\r\n");
    expect(first.length).toBe(75);
    expect(second.startsWith(" ")).toBe(true);
  });
});
