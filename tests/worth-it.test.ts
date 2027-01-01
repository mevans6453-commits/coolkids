import { describe, expect, it } from "vitest";
import { pickWorthItShows, scoreWorthItEvent } from "@/lib/worth-it";
import type { Event, Venue } from "@/lib/types";

const venue = (name: string, city = "Atlanta", zip: string | null = "30308"): Venue => ({
  id: name,
  name,
  address: null,
  city,
  county: "Fulton",
  state: "GA",
  zip,
  website: null,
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
});

function show(overrides: Partial<Event> & { venueName: string }): Event {
  const { venueName, ...rest } = overrides;
  return {
    id: rest.id ?? "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
    venue_id: venueName,
    name: rest.name ?? "Live Show",
    description: rest.description ?? null,
    start_date: rest.start_date ?? "2027-01-10",
    end_date: null,
    start_time: "8:00 PM",
    end_time: null,
    cost: null,
    cost_min: null,
    cost_max: null,
    is_free: false,
    age_range_min: null,
    age_range_max: null,
    categories: rest.categories ?? ["music"],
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
    venue: venue(venueName, rest.venue?.city, rest.venue?.zip ?? "30308"),
    ...rest,
  };
}

describe("worth-it scoring", () => {
  it("ranks a featured act at a small room above a generic arena show", () => {
    const smallRoomHeadliner = scoreWorthItEvent(
      show({
        id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
        name: "Corey Smith - 21 After 21 Tour",
        venueName: "The Buckhead Theatre",
        description: "Country rock tour",
      }),
      "2026-12-31"
    );
    const arenaShow = scoreWorthItEvent(
      show({
        id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
        name: "Matchbox Twenty - 30",
        venueName: "Ameris Bank Amphitheatre",
        description: "Arena concert",
      }),
      "2026-12-31"
    );
    expect(smallRoomHeadliner).not.toBeNull();
    expect(arenaShow).not.toBeNull();
    expect(smallRoomHeadliner!.score).toBeGreaterThan(arenaShow!.score);
    expect(smallRoomHeadliner!.reason).toBeTruthy();
    const tribute = scoreWorthItEvent(
      show({
        id: "abababab-abab-abab-abab-abababababab",
        name: "Bad Medicine Bon Jovi Tribute",
        venueName: "MadLife Stage & Studios",
      }),
      "2026-12-31"
    );
    expect(tribute?.reason).toBe("Cover / tribute");
  });

  it("keeps karaoke, trivia, and kids music off the strip", () => {
    expect(scoreWorthItEvent(show({ name: "Karaoke Night", venueName: "MadLife Stage & Studios" }))).toBeNull();
    expect(scoreWorthItEvent(show({ name: "Trivia Night", venueName: "Reformation Brewery" }))).toBeNull();
    expect(
      scoreWorthItEvent(
        show({
          name: "Toddler Music Class",
          venueName: "Eddie's Attic",
          categories: ["music"],
        })
      )
    ).toBeNull();
  });

  it("collapses duplicate listings and returns a short strip", () => {
    const picks = pickWorthItShows(
      [
        show({
          id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
          name: "80s Rock Tribute",
          venueName: "MadLife Stage & Studios",
        }),
        show({
          id: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
          name: "80s Rock Tribute",
          venueName: "MadLife Stage & Studios",
        }),
      ],
      "2026-12-31",
      10
    );
    expect(picks).toHaveLength(1);
    expect(picks[0].reason).toMatch(/80s|tribute|Small room/i);
  });

  it("drops shows that already ended and reserves slots for big-name arena shows", () => {
    const picks = pickWorthItShows(
      [
        show({
          id: "11111111-1111-1111-1111-111111111111",
          name: "Last Night Tribute",
          venueName: "MadLife Stage & Studios",
          start_date: "2026-12-31",
        }),
        show({
          id: "22222222-2222-2222-2222-222222222222",
          name: "Soon 80s Rock Night",
          venueName: "MadLife Stage & Studios",
          start_date: "2027-01-07",
        }),
        show({
          id: "33333333-3333-3333-3333-333333333333",
          name: "Bon Jovi",
          venueName: "Truist Park",
          start_date: "2027-07-24",
          pricing_notes: "General sale begins Friday, January 29, 2027.",
          description: "Arena concert",
        }),
        show({
          id: "44444444-4444-4444-4444-444444444444",
          name: "Matchbox Twenty - 30",
          venueName: "Ameris Bank Amphitheatre",
          start_date: "2027-06-25",
        }),
        show({
          id: "55555555-5555-5555-5555-555555555555",
          name: "Kings of Leon",
          venueName: "Ameris Bank Amphitheatre",
          start_date: "2027-09-30",
        }),
      ],
      "2027-01-01",
      10
    );

    expect(picks.map((pick) => pick.event.name)).not.toContain("Last Night Tribute");
    expect(picks.map((pick) => pick.event.name)).toEqual(
      expect.arrayContaining(["Bon Jovi", "Matchbox Twenty - 30", "Kings of Leon"])
    );
    expect(picks.filter((pick) => ["Bon Jovi", "Matchbox Twenty - 30", "Kings of Leon"].includes(pick.event.name))).toHaveLength(3);
    expect(picks.find((pick) => pick.event.name === "Bon Jovi")?.reason).toBe("On sale");
  });
});
