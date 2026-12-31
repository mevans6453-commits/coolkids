import { describe, expect, it } from "vitest";
import {
  eventIdSuffix,
  eventPath,
  listingEventPath,
  eventSlug,
  parseEventSlugSuffix,
  slugifyEventName,
  uuidPrefixRange,
} from "@/lib/event-slug";

describe("event slugs", () => {
  it("slugifies names and appends a short id suffix", () => {
    const slug = eventSlug({
      id: "3f2b36e8-494d-4016-ad3d-6fc3a46d2c35",
      name: "Morning Handcrafters",
    });
    expect(slug).toBe("morning-handcrafters-3f2b36e8");
    expect(eventPath({
      id: "3f2b36e8-494d-4016-ad3d-6fc3a46d2c35",
      name: "Morning Handcrafters",
    })).toBe("/events/morning-handcrafters-3f2b36e8");
    expect(eventPath({
      id: "3f2b36e8-494d-4016-ad3d-6fc3a46d2c35",
      name: "Morning Handcrafters",
      event_type: "not_for_kids",
    })).toBe("/grown-ups/morning-handcrafters-3f2b36e8");
    expect(listingEventPath({
      id: "3f2b36e8-494d-4016-ad3d-6fc3a46d2c35",
      name: "Matchbox Twenty - 30",
      event_type: "event",
    }, "grown-ups")).toBe("/grown-ups/matchbox-twenty-30-3f2b36e8");
  });

  it("strips punctuation and keeps the slug unique with the id suffix", () => {
    expect(slugifyEventName("Stay & Play!")).toBe("stay-and-play");
    expect(eventIdSuffix("3f2b36e8-494d-4016-ad3d-6fc3a46d2c35")).toBe("3f2b36e8");
  });

  it("parses the id suffix from a public slug", () => {
    expect(parseEventSlugSuffix("morning-handcrafters-3f2b36e8")).toBe("3f2b36e8");
    expect(parseEventSlugSuffix("not-a-slug")).toBeNull();
  });

  it("trims long names on a hyphen so slugs stay readable", () => {
    const slug = slugifyEventName(
      "Cherokee County Public Library Board of Trustees Constitution and Bylaws Committee meeting extra words here"
    );
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug.endsWith("-")).toBe(false);
    expect(slug.includes("committ")).toBe(false);
  });

  it("builds a UUID lookup range from the suffix", () => {
    expect(uuidPrefixRange("3f2b36e8")).toEqual({
      min: "3f2b36e8-0000-0000-0000-000000000000",
      max: "3f2b36e8-ffff-ffff-ffff-ffffffffffff",
    });
  });
});
