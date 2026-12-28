import { describe, expect, it } from "vitest";
import { mapTribeEvent, parseTribePayload, tribeEndpointCandidates } from "@/scrapers/strategies/tribe-strategy";

describe("Tribe Events Calendar parser", () => {
  it("maps a Tribe REST event into ScrapedEvent fields", () => {
    const event = mapTribeEvent(
      {
        title: "Toddler Storytime",
        description: "<p>Songs and stories for ages 2-4. Free admission.</p>",
        start_date: "2026-04-10 10:30:00",
        end_date: "2026-04-10 11:15:00",
        cost: "Free",
        url: "/event/toddler-storytime/",
        image: { url: "/images/storytime.jpg" },
        venue: { venue: "Hickory Flat Library" },
      },
      ["library"],
      "https://example.org/events/"
    );

    expect(event).toMatchObject({
      name: "Toddler Storytime",
      start_date: "2026-04-10",
      start_time: "10:30 AM",
      end_time: "11:15 AM",
      is_free: true,
      source_url: "https://example.org/event/toddler-storytime/",
      image_url: "https://example.org/images/storytime.jpg",
      categories: ["library"],
    });
    expect(event?.description).toContain("Songs and stories");
  });

  it("reads pagination metadata from a Tribe payload", () => {
    const parsed = parseTribePayload(
      {
        events: [
          {
            title: "Spring Festival",
            start_date: "2026-05-02 12:00:00",
            end_date: "2026-05-02 16:00:00",
            cost: "$10",
            url: "https://museum.example/event/spring-festival",
          },
        ],
        next_rest_url: "https://museum.example/wp-json/tribe/events/v1/events?page=2",
      },
      ["museum"]
    );

    expect(parsed.events).toHaveLength(1);
    expect(parsed.events[0].cost_min).toBe(10);
    expect(parsed.nextRestUrl).toContain("page=2");
  });

  it("builds Tribe API URLs from the venue origin", () => {
    expect(
      tribeEndpointCandidates({
        venue_id: "1",
        venue_name: "Booth",
        scrape_url: "https://www.boothmuseum.org/events",
        scrape_method: "manual",
        default_categories: [],
        website: "https://www.boothmuseum.org",
      })
    ).toContain("https://www.boothmuseum.org/wp-json/tribe/events/v1/events");
  });
});
