import { describe, expect, it } from "vitest";
import { mergeVenueConfigs, slugifyVenueName, venueMatchesQuery } from "@/scrapers/venue-configs";

describe("database venue configs", () => {
  it("uses public.venues as the source of truth and overlays optional hints", () => {
    const configs = mergeVenueConfigs(
      [
        {
          id: "db-1",
          name: "Tellus Science Museum",
          scrape_url: "https://www.tellusmuseum.org/events",
          scrape_method: "manual",
          preferred_strategy: "html",
          categories: ["science-stem"],
          county: "Bartow",
          website: "https://www.tellusmuseum.org",
        },
        {
          id: "db-2",
          name: "New Library",
          scrape_url: "https://library.example/events",
          scrape_method: null,
          preferred_strategy: null,
          categories: [],
          county: "Cherokee",
        },
      ],
      [
        {
          venue_id: "db-1",
          venue_name: "Old Tellus Name",
          scrape_url: "https://old.example/events",
          scrape_method: "apify",
          default_categories: ["museum"],
        },
        {
          venue_id: "hardcoded-only",
          venue_name: "Should Not Scrape",
          scrape_url: "https://ignored.example",
          scrape_method: "manual",
          default_categories: [],
        },
      ]
    );

    expect(configs).toHaveLength(2);
    expect(configs[0]).toMatchObject({
      venue_id: "db-1",
      venue_name: "Tellus Science Museum",
      scrape_url: "https://www.tellusmuseum.org/events",
      default_categories: ["science-stem"],
      county: "Bartow",
    });
    expect(configs[1].venue_name).toBe("New Library");
  });

  it("matches CLI venue filters by id, name, or slug", () => {
    const venue = { id: "a357cce5-acfb-4765-a78b-2eb121998fdb", name: "Sequoyah Regional Library System" };
    expect(slugifyVenueName(venue.name)).toBe("sequoyah-regional-library-system");
    expect(venueMatchesQuery(venue, venue.id)).toBe(true);
    expect(venueMatchesQuery(venue, "Sequoyah Regional Library System")).toBe(true);
    expect(venueMatchesQuery(venue, "sequoyah-regional-library-system")).toBe(true);
  });
});
