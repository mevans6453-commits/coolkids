import { describe, expect, it } from "vitest";
import {
  EventDedupeIndex,
  formatSampleEvent,
  normalizeEventTitle,
} from "@/scrapers/event-dedupe";

describe("cross-venue event dedupe", () => {
  it("normalizes titles by lowercasing, trimming, collapsing space, and stripping punctuation", () => {
    expect(normalizeEventTitle("  Storytime:  Toddlers! ")).toBe("storytime toddlers");
  });

  it("keeps the same title and date when it belongs to a different venue", () => {
    const index = new EventDedupeIndex();
    index.add({
      name: "Family Storytime",
      start_date: "2026-07-08",
      start_time: "10:00",
      venue_id: "sequoyah",
    });

    const duplicate = index.findDuplicate(
      {
        name: "family storytime!",
        start_date: "2026-07-08",
        start_time: "10:00:00",
        venue_id: "hickory-flat",
      },
      "hickory-flat"
    );
    expect(duplicate.duplicate).toBe(false);
  });

  it("does not skip the same title and date when both times exist and differ", () => {
    const index = new EventDedupeIndex();
    index.add({
      name: "Open Gym",
      start_date: "2026-07-08",
      start_time: "09:00",
      venue_id: "parks",
    });

    const decision = index.findDuplicate(
      {
        name: "Open Gym",
        start_date: "2026-07-08",
        start_time: "15:00",
        venue_id: "aquatic",
      },
      "aquatic"
    );
    expect(decision.duplicate).toBe(false);
  });

  it("keeps a matching source URL when it belongs to a different venue", () => {
    const index = new EventDedupeIndex();
    index.add({
      name: "First Friday Concert",
      start_date: "2026-08-07",
      source_url: "https://explorecantonga.com/events/first-friday/",
      venue_id: "explore-canton",
    });

    const decision = index.findDuplicate(
      {
        name: "Different listing title",
        start_date: "2026-08-08",
        source_url: "https://explorecantonga.com/events/first-friday#tickets",
        venue_id: "canton-first-friday",
      },
      "canton-first-friday"
    );
    expect(decision.duplicate).toBe(false);
  });

  it("does not treat the same venue's existing row as a cross-venue duplicate", () => {
    const index = new EventDedupeIndex();
    index.add({
      name: "Farm Day",
      start_date: "2026-09-01",
      venue_id: "farm-1",
    });

    const decision = index.findDuplicate(
      {
        name: "Farm Day",
        start_date: "2026-09-01",
        venue_id: "farm-1",
      },
      "farm-1"
    );
    expect(decision.duplicate).toBe(false);
  });

  it("does not skip near-duplicate titles from another venue", () => {
    const index = new EventDedupeIndex();
    index.add({
      name: "Festival of Trees",
      start_date: "2026-12-01",
      end_date: "2026-12-31",
      venue_id: "garden",
    });

    const trees = index.findDuplicate(
      {
        name: "Festival of 100 Trees",
        start_date: "2026-12-10",
        end_date: "2026-12-12",
        venue_id: "museum",
      },
      "museum"
    );
    expect(trees.duplicate).toBe(false);
  });

  it("skips near-duplicate titles on the same venue", () => {
    const index = new EventDedupeIndex();
    index.add({
      name: "Teen Puppet Guild",
      start_date: "2027-01-09",
      venue_id: "library",
    });
    const session = index.findDuplicate(
      {
        name: "Teen Puppet Guild: Session 1",
        start_date: "2027-01-09",
        venue_id: "library",
      },
      "library"
    );
    expect(session.duplicate).toBe(true);
  });

  it("does not skip similar titles when the dates do not overlap", () => {
    const index = new EventDedupeIndex();
    index.add({
      name: "Festival of Trees",
      start_date: "2026-12-01",
      end_date: "2026-12-05",
      venue_id: "garden",
    });
    const decision = index.findDuplicate(
      {
        name: "Festival of 100 Trees",
        start_date: "2026-12-20",
        venue_id: "museum",
      },
      "museum"
    );
    expect(decision.duplicate).toBe(false);
  });

  it("formats dry-run sample events with title and start date/time", () => {
    expect(formatSampleEvent({ name: "Night Hike", start_date: "2026-06-12", start_time: "19:30" })).toBe(
      "Night Hike (2026-06-12 19:30)"
    );
  });
});
