import { describe, expect, it } from "vitest";
import {
  collapseNearDuplicateEvents,
  isSeniorOrCivicEvent,
  seniorOrCivicReason,
} from "@/lib/audience";
import { isGrownUpEvent, isPublicEvent } from "@/lib/event-visibility";
import { notForKidsReason } from "@/lib/event-quality";

describe("senior and civic classification", () => {
  it("hides 50+ and 55+ programs from kids and Cool Parents", () => {
    const brainercize = {
      status: "published" as const,
      event_type: "event" as const,
      name: "AAAC Event Brainercize at North Park (Jan)",
      description: "Ages 55+. Alpharetta Adult Activity Center.",
      age_range_min: 55,
      age_range_max: null,
      not_for_kids_reason: null,
    };
    expect(seniorOrCivicReason(brainercize)).toBeTruthy();
    expect(isPublicEvent(brainercize)).toBe(false);
    expect(isGrownUpEvent({ ...brainercize, event_type: "not_for_kids" })).toBe(false);
  });

  it("hides senior, AARP, Medicare, support groups, and city council meetings", () => {
    expect(isSeniorOrCivicEvent({ name: "Slow Flow Chair Yoga for Seniors" })).toBe(true);
    expect(isSeniorOrCivicEvent({ name: "AARP Driving Course" })).toBe(true);
    expect(isSeniorOrCivicEvent({ name: "Medicare 101 Seminar" })).toBe(true);
    expect(isSeniorOrCivicEvent({ name: "Parkinson's Support Group" })).toBe(true);
    expect(isSeniorOrCivicEvent({ name: "Canton City Council Meeting" })).toBe(true);
    expect(isSeniorOrCivicEvent({ name: "Seniors Enriched Learning Winter Session" })).toBe(true);
  });

  it("keeps parent nights out and teen events visible in the right sections", () => {
    expect(isSeniorOrCivicEvent({ name: "Atrium Holiday Pop-Up Bar" })).toBe(false);
    expect(isSeniorOrCivicEvent({ name: "Teen Holiday Trivia", age_range_min: 13 })).toBe(false);
    expect(isSeniorOrCivicEvent({ name: "High School Senior Night", description: "Celebrate senior year" })).toBe(false);
    expect(
      isGrownUpEvent({
        status: "published",
        event_type: "not_for_kids",
        name: "The Upper Room Cocktail-Making Class",
        not_for_kids_reason: "cocktail event",
      })
    ).toBe(true);
  });

  it("tags senior events as not-for-kids at scrape time", () => {
    expect(notForKidsReason("AAAC Event Brainercize at North Park", "Ages 55+.", 55)).toBeTruthy();
    expect(notForKidsReason("Saturday Storytime")).toBeNull();
  });
});

describe("near-duplicate collapse", () => {
  it("keeps one card when trivia listings differ only by punctuation or AAAC wording", () => {
    const kept = collapseNearDuplicateEvents([
      {
        id: "1",
        name: "AAAC EVENT - TRIVIA NORTH PARK (JAN)",
        venue_id: "venue-1",
        start_date: "2027-01-15",
      },
      {
        id: "2",
        name: "AAAC Event Trivia at North Park (Jan)",
        venue_id: "venue-1",
        start_date: "2027-01-15",
      },
    ]);
    expect(kept).toHaveLength(1);
    expect(kept[0].id).toBe("1");
  });
});
