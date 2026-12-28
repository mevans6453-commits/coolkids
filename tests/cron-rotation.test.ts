import { describe, expect, it } from "vitest";
import { latestScrapeByVenue, pickLeastRecentlyScrapedVenues } from "@/lib/cron-rotation";

describe("pickLeastRecentlyScrapedVenues", () => {
  it("prefers never-scraped venues, then the oldest last scrape", () => {
    const venues = [
      { id: "recent", name: "Recent Venue" },
      { id: "never", name: "Never Scraped" },
      { id: "old", name: "Old Venue" },
      { id: "mid", name: "Mid Venue" },
    ];
    const lastScraped = new Map<string, string>([
      ["recent", "2026-12-27T06:00:00Z"],
      ["old", "2026-12-01T06:00:00Z"],
      ["mid", "2026-12-15T06:00:00Z"],
    ]);

    const batch = pickLeastRecentlyScrapedVenues(venues, lastScraped, 3);
    expect(batch.map((v) => v.id)).toEqual(["never", "old", "mid"]);
  });
});

describe("latestScrapeByVenue", () => {
  it("keeps the first (newest) run per venue", () => {
    const latest = latestScrapeByVenue([
      { venue_id: "a", run_date: "2026-12-27T06:00:00Z" },
      { venue_id: "b", run_date: "2026-12-26T06:00:00Z" },
      { venue_id: "a", run_date: "2026-12-20T06:00:00Z" },
    ]);
    expect(latest.get("a")).toBe("2026-12-27T06:00:00Z");
    expect(latest.get("b")).toBe("2026-12-26T06:00:00Z");
  });
});
